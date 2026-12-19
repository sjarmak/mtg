import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { characteristicsOf, getObject, legalActions, pendingDecision, scenario } from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const SHIELD = planeswalker('Test Shield', 4, [
  {
    kind: 'activated',
    loyaltyCost: 1,
    cost: { mana: {} },
    effects: [
      {
        kind: 'grantKeywordUntilEndOfTurn',
        keyword: 'indestructible',
        duration: 'untilYourNextTurn',
        target: { kind: 'targetCreature' },
      },
      { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
    ],
  },
]);

function activate(): ReduceResult {
  const start = scenario({
    battlefield: [
      { card: SHIELD, controller: 0 },
      { card: creature('Tired Wolf', 2, 2), controller: 0, tapped: true },
      { card: creature('Their Bear', 2, 2), controller: 1 },
    ],
  });
  let walked = apply(start, {
    type: 'activateAbility',
    player: 0,
    oid: oidOf(start.state, 'Test Shield'),
    abilityIndex: 0,
    targets: [{ kind: 'permanent', oid: oidOf(start.state, 'Tired Wolf') }, null],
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
  for (let guard = 0; guard < 160; guard += 1) {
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

function indestructible(state: GameState, oid: ObjectId): boolean {
  return characteristicsOf(state, oid).keywordAbilities.some((ability) => ability.kind === 'indestructible');
}

describe('"Until your next turn, target creature gains indestructible. Untap that creature."', () => {
  it('untaps the creature and makes it indestructible on resolution', () => {
    const { state } = activate();
    const wolf = oidOf(state, 'Tired Wolf');
    expect([getObject(state, wolf).tapped, indestructible(state, wolf)]).toEqual([false, true]);
    expect(indestructible(state, oidOf(state, 'Their Bear'))).toBe(false);
  });

  it('lasts through the opponent’s whole turn and ends as its controller’s next turn begins', () => {
    const resolved = activate();
    const wolf = oidOf(resolved.state, 'Tired Wolf');
    const opponentTurn = walkTo(resolved, resolved.state.turn.number + 1, 'end');
    expect(indestructible(opponentTurn.state, wolf)).toBe(true);
    const ownNextTurn = walkTo(opponentTurn, resolved.state.turn.number + 2, 'upkeep');
    expect(indestructible(ownNextTurn.state, wolf)).toBe(false);
  });

  it('is not cut short by the end of the turn it resolved in', () => {
    const resolved = activate();
    const wolf = oidOf(resolved.state, 'Tired Wolf');
    const afterCleanup = walkTo(resolved, resolved.state.turn.number + 1, 'upkeep');
    expect(indestructible(afterCleanup.state, wolf)).toBe(true);
  });
});
