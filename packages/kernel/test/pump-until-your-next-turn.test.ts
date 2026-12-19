import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { characteristicsOf, legalActions, pendingDecision, scenario } from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const SLOWER = planeswalker('Test Slower', 5, [
  {
    kind: 'activated',
    loyaltyCost: 1,
    cost: { mana: {} },
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: -2,
        toughness: 0,
        duration: 'untilYourNextTurn',
        target: { kind: 'targetCreature', count: 1 },
      },
    ],
  },
]);

function activate(chosen: readonly string[]): ReduceResult {
  const start = scenario({
    battlefield: [
      { card: SLOWER, controller: 0 },
      { card: creature('Their Ogre', 4, 4), controller: 1 },
      { card: creature('Their Bear', 2, 2), controller: 1 },
    ],
  });
  let walked = apply(start, {
    type: 'activateAbility',
    player: 0,
    oid: oidOf(start.state, 'Test Slower'),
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

function walkTo(from: ReduceResult, turn: number, step: GameState['turn']['step']): ReduceResult {
  let walked = from;
  for (let guard = 0; guard < 200; guard += 1) {
    if (walked.state.turn.number === turn && walked.state.turn.step === step) return walked;
    const decision = pendingDecision(walked.state);
    if (decision === null) throw new Error(`no decision before turn ${String(turn)} ${step}`);
    if (decision.kind === 'priority') {
      walked = apply(walked, { type: 'passPriority', player: decision.player });
    } else {
      const quiet = legalActions(walked.state).find(
        (option) =>
          (option.type === 'declareAttackers' && option.attackers.length === 0) ||
          (option.type === 'declareBlockers' && option.blocks.length === 0),
      );
      if (quiet === undefined) throw new Error(`walkTo: unexpected ${decision.kind}`);
      walked = apply(walked, quiet);
    }
  }
  throw new Error('walkTo: budget exceeded');
}

function power(state: GameState, oid: ObjectId): number | null {
  return characteristicsOf(state, oid).power;
}

describe('"Up to one target creature gets -2/-0 until your next turn."', () => {
  it('shrinks only the chosen creature', () => {
    const { state } = activate(['Their Ogre']);
    expect(power(state, oidOf(state, 'Their Ogre'))).toBe(2);
    expect(power(state, oidOf(state, 'Their Bear'))).toBe(2);
    expect(characteristicsOf(state, oidOf(state, 'Their Ogre')).toughness).toBe(4);
  });

  it('chooses no creature and changes nothing', () => {
    const { state } = activate([]);
    expect(power(state, oidOf(state, 'Their Ogre'))).toBe(4);
  });

  it('outlasts the turn it resolved in and ends as its controller’s next turn begins', () => {
    const resolved = activate(['Their Ogre']);
    const ogre = oidOf(resolved.state, 'Their Ogre');
    const opponentTurn = walkTo(resolved, resolved.state.turn.number + 1, 'end');
    expect(power(opponentTurn.state, ogre)).toBe(2);
    const ownNext = walkTo(opponentTurn, resolved.state.turn.number + 2, 'upkeep');
    expect(power(ownNext.state, ogre)).toBe(4);
  });
});
