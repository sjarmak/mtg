import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { beginTrace, legalActions, moveObject, pendingDecision, scenario, validateAction } from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const JURA = planeswalker('Test Jura', 6, [
  {
    kind: 'activated',
    loyaltyCost: 2,
    cost: { mana: {} },
    effects: [{ kind: 'creaturesAttackSourceNextTurnIfAble', target: { kind: 'targetOpponent' } }],
  },
]);

function board(extra: 'none' | 'ownCreature' = 'none') {
  return scenario({
    battlefield: [
      { card: JURA, controller: 0 },
      { card: creature('Their Bear', 2, 2), controller: 1 },
      { card: creature('Their Ogre', 3, 3), controller: 1 },
      ...(extra === 'ownCreature' ? [{ card: creature('My Wolf', 2, 2), controller: 0 as const }] : []),
    ],
  });
}

function plusTwo(start: ReduceResult): ReduceResult {
  let walked = apply(start, {
    type: 'activateAbility',
    player: 0,
    oid: oidOf(start.state, 'Test Jura'),
    abilityIndex: 0,
    targets: [{ kind: 'player', player: 1 }],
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
  for (let guard = 0; guard < 120; guard += 1) {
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

function answers(state: GameState, oid: ObjectId): readonly string[] {
  const seen = new Set<string>();
  for (const option of legalActions(state)) {
    if (option.type !== 'declareAttackers') continue;
    const declaration = option.attackers.find((entry) => entry.oid === oid);
    seen.add(declaration === undefined ? 'home' : JSON.stringify(declaration.defender));
  }
  return [...seen].sort();
}

describe('a requirement to attack the planeswalker during the opponent’s next turn (CR 508.1d)', () => {
  it('leaves each creature that player controls exactly one answer: attack the planeswalker', () => {
    const jura = plusTwo(board());
    const walker = oidOf(jura.state, 'Test Jura');
    const theirs = walkTo(jura, jura.state.turn.number + 1, 'declareAttackers');
    const only = [JSON.stringify({ kind: 'planeswalker', oid: walker })];
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual(only);
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Ogre'))).toEqual(only);
    expect(validateAction(theirs.state, { type: 'declareAttackers', player: 1, attackers: [] })).toMatch(
      /must attack/,
    );
    const bear = oidOf(theirs.state, 'Their Bear');
    expect(
      validateAction(theirs.state, {
        type: 'declareAttackers',
        player: 1,
        attackers: [{ oid: bear, defender: 0 }],
      }),
    ).not.toBeNull();
  });

  it('does not bind the controller’s own creatures, nor the turn it was activated', () => {
    const jura = plusTwo(board('ownCreature'));
    const mine = walkTo(jura, jura.state.turn.number, 'declareAttackers');
    expect(answers(mine.state, oidOf(mine.state, 'My Wolf'))).toEqual(['1', 'home']);
  });

  it('ends with that turn (CR 514.2)', () => {
    const jura = plusTwo(board());
    expect(jura.state.nextTurnCombatRules).toHaveLength(1);
    const later = walkTo(jura, jura.state.turn.number + 2, 'upkeep');
    expect(later.state.nextTurnCombatRules).toBeUndefined();
  });

  it('binds nothing once the planeswalker is gone: the requirement is unobeyable (CR 508.1a)', () => {
    const jura = plusTwo(board());
    const walker = oidOf(jura.state, 'Test Jura');
    const gone = {
      state: moveObject(beginTrace(jura.state), walker, 'graveyard').state,
      events: jura.events,
    };
    const theirs = walkTo(gone, gone.state.turn.number + 1, 'declareAttackers');
    expect(answers(theirs.state, oidOf(theirs.state, 'Their Bear'))).toEqual(['0', 'home']);
    expect(validateAction(theirs.state, { type: 'declareAttackers', player: 1, attackers: [] })).toBeNull();
  });
});
