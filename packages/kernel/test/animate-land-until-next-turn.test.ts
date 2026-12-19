import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { characteristicsOf, legalActions, lookupObject, pendingDecision, scenario } from '@mtg/kernel';
import { FOREST, MOUNTAIN, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const VITAL = planeswalker('Test Vital', 5, [
  {
    kind: 'activated',
    loyaltyCost: 1,
    cost: { mana: {} },
    effects: [
      {
        kind: 'animateTargetLands',
        untap: true,
        duration: 'untilYourNextTurn',
        power: 5,
        toughness: 5,
        subtypes: ['Elemental'],
        keywords: ['haste'],
        target: { kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } },
      },
    ],
  },
]);

function activate(): ReduceResult {
  const start = scenario({
    battlefield: [
      { card: VITAL, controller: 0 },
      { card: FOREST, controller: 0, tapped: true },
      { card: MOUNTAIN, controller: 1, tapped: true },
    ],
  });
  const forest = oidOf(start.state, 'Forest');
  const offered = legalActions(start.state).filter(
    (option) => option.type === 'activateAbility' && option.oid === oidOf(start.state, 'Test Vital'),
  );
  const aimed = (oid: ObjectId) =>
    offered.find(
      (option) =>
        option.type === 'activateAbility' &&
        option.targets[0]?.kind === 'permanent' &&
        option.targets[0].oid === oid,
    );
  expect(aimed(oidOf(start.state, 'Mountain'))).toBeUndefined();
  const action = aimed(forest);
  if (action === undefined) throw new Error('the Forest was not offered');
  let walked = apply(start, action);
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

describe('"Untap target land you control. Until your next turn, it becomes a 5/5 Elemental creature with haste. It\'s still a land."', () => {
  it('untaps the land and makes it a hasty 5/5 Elemental that is still a land', () => {
    const { state } = activate();
    const forest = oidOf(state, 'Forest');
    const face = characteristicsOf(state, forest);
    expect(face.cardTypes).toEqual(expect.arrayContaining(['land', 'creature']));
    expect(face.subtypes).toEqual(expect.arrayContaining(['Forest', 'Elemental']));
    expect([face.power, face.toughness]).toEqual([5, 5]);
    expect(face.keywords).toContain('haste');
    expect(lookupObject(state.objects, forest)?.tapped).toBe(false);
  });

  it('outlasts its own turn and ends as its controller’s next turn begins', () => {
    const resolved = activate();
    const forest = oidOf(resolved.state, 'Forest');
    const opponentEnd = walkTo(resolved, resolved.state.turn.number + 1, 'end');
    expect(characteristicsOf(opponentEnd.state, forest).cardTypes).toContain('creature');
    const ownNext = walkTo(opponentEnd, resolved.state.turn.number + 2, 'upkeep');
    expect(characteristicsOf(ownNext.state, forest).cardTypes).toEqual(['land']);
  });
});
