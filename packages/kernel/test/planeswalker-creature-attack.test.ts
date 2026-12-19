import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { beginTrace, legalActions, moveObject, pendingDecision, scenario, validateAction } from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const LURE = planeswalker('Test Lure', 3, [
  {
    kind: 'activated',
    loyaltyCost: 2,
    cost: { mana: {} },
    effects: [
      {
        kind: 'creatureAttacksSourceNextTurnIfAble',
        target: { kind: 'targetCreatureOpponentControls', count: 1 },
      },
    ],
  },
]);

function board() {
  return scenario({
    battlefield: [
      { card: LURE, controller: 0 },
      { card: creature('Their Bear', 2, 2), controller: 1 },
      { card: creature('Their Ogre', 3, 3), controller: 1 },
    ],
  });
}

function plusTwo(start: ReduceResult, chosen: readonly string[]): ReduceResult {
  let walked = apply(start, {
    type: 'activateAbility',
    player: 0,
    oid: oidOf(start.state, 'Test Lure'),
    abilityIndex: 0,
    targets: [null],
    multiTargets: {
      0: chosen.map((name) => ({ kind: 'permanent' as const, oid: oidOf(start.state, name) })),
    },
    sacrifices: [],
  });
  for (let guard = 0; guard < 8 && walked.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(walked.state);
    if (decision === null || decision.kind !== 'priority') throw new Error('the activation stalled');
    walked = apply(walked, { type: 'passPriority', player: decision.player });
  }
  return walked;
}

function walkTo(current: ReduceResult, turn: number, step: GameState['turn']['step']): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 200; guard += 1) {
    if (walked.state.turn.number === turn && walked.state.turn.step === step) return walked;
    const decision = pendingDecision(walked.state);
    if (decision === null) throw new Error(`no decision before turn ${String(turn)} ${step}`);
    if (decision.kind === 'priority') {
      walked = apply(walked, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      const declaration = legalActions(walked.state).find((option) => option.type === 'declareAttackers');
      if (declaration === undefined) throw new Error('walkTo: no attack declaration is offered');
      walked = apply(walked, declaration);
    } else {
      throw new Error(`walkTo: unexpected ${decision.kind}`);
    }
  }
  throw new Error('walkTo: budget exceeded');
}

function free(state: GameState): readonly string[] {
  const walker = oidOf(state, 'Test Lure');
  return ['0', 'home', JSON.stringify({ kind: 'planeswalker', oid: walker })].sort();
}

function answers(state: GameState, oid: ObjectId): readonly string[] {
  const seen = new Set<string>();
  for (const option of legalActions(state)) {
    if (option.type !== 'declareAttackers') continue;
    const declaration = option.attackers.find((entry) => entry.oid === oid);
    seen.add(declaration === undefined ? 'home' : JSON.stringify(declaration.defender));
  }
  return [...seen].sort();
}

describe('one creature must attack the planeswalker during its controller’s next turn (CR 508.1d)', () => {
  it('binds the chosen creature to the planeswalker and leaves its neighbor free', () => {
    const lure = plusTwo(board(), ['Their Bear']);
    const walker = oidOf(lure.state, 'Test Lure');
    const theirs = walkTo(lure, lure.state.turn.number + 1, 'declareAttackers');
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual([
      JSON.stringify({ kind: 'planeswalker', oid: walker }),
    ]);
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Ogre'))).toEqual(free(theirs.state));
    expect(validateAction(theirs.state, { type: 'declareAttackers', player: 1, attackers: [] })).toMatch(
      /must attack/,
    );
  });

  it('chooses no creature when none is named, and records no requirement', () => {
    const lure = plusTwo(board(), []);
    expect(lure.state.nextTurnCombatRules).toBeUndefined();
    const theirs = walkTo(lure, lure.state.turn.number + 1, 'declareAttackers');
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual(free(theirs.state));
  });

  it('ends when that controller’s turn does, so the turn after is free again (CR 514.2)', () => {
    const lure = plusTwo(board(), ['Their Bear']);
    expect(lure.state.nextTurnCombatRules).toHaveLength(1);
    const later = walkTo(lure, lure.state.turn.number + 2, 'upkeep');
    expect(later.state.nextTurnCombatRules).toBeUndefined();
  });

  it('binds nothing once the planeswalker is gone (CR 508.1a)', () => {
    const lure = plusTwo(board(), ['Their Bear']);
    const walker = oidOf(lure.state, 'Test Lure');
    const gone = {
      state: moveObject(beginTrace(lure.state), walker, 'graveyard').state,
      events: lure.events,
    };
    const theirs = walkTo(gone, gone.state.turn.number + 1, 'declareAttackers');
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual(['0', 'home']);
    expect(validateAction(theirs.state, { type: 'declareAttackers', player: 1, attackers: [] })).toBeNull();
  });

  it('does not follow a creature that left the battlefield and returned (CR 400.7)', () => {
    const lure = plusTwo(board(), ['Their Bear']);
    const bear = oidOf(lure.state, 'Their Bear');
    const left = moveObject(beginTrace(lure.state), bear, 'hand');
    const returned = moveObject(left, bear, 'battlefield', { controller: 1 });
    const theirs = walkTo(
      { state: returned.state, events: lure.events },
      lure.state.turn.number + 1,
      'declareAttackers',
    );
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual(free(theirs.state));
  });
});
