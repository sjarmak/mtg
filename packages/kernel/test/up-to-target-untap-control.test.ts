import { describe, expect, it } from 'vitest';
import type { ReduceResult } from '@mtg/kernel';
import { controllerOf, legalActions, lookupObject, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { artifact, creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const TIMEBENDER = planeswalker('Test Timebender', 5, [
  {
    kind: 'activated',
    loyaltyCost: 2,
    cost: { mana: {} },
    effects: [
      {
        kind: 'untapPermanent',
        target: { kind: 'targetPermanent', count: 1, filter: { cardTypes: ['artifact', 'creature'] } },
      },
    ],
  },
]);

const MIND_MAGE = planeswalker('Test Mind-Mage', 9, [
  {
    kind: 'activated',
    loyaltyCost: -9,
    cost: { mana: {} },
    effects: [{ kind: 'gainControl', target: { kind: 'targetCreature', count: 3 } }],
  },
]);

function activate(start: ReduceResult, name: string, chosen: readonly string[]): ReduceResult {
  let current = reduce(
    start.state,
    legalActions(start.state).find(
      (option) => option.type === 'activateAbility' && option.oid === oidOf(start.state, name),
    )!,
  );
  for (const target of chosen) {
    const pick = pendingDecision(current.state)?.options.find(
      (option) =>
        option.type === 'choosePluralTarget' &&
        option.target?.kind === 'permanent' &&
        option.target.oid === oidOf(start.state, target),
    );
    if (pick === undefined) throw new Error(`${target} was not offered`);
    current = reduce(current.state, pick);
  }
  const done = pendingDecision(current.state)?.options.find(
    (option) => option.type === 'choosePluralTarget' && option.target === null,
  );
  if (done !== undefined) current = reduce(current.state, done);
  return apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

describe('"Untap up to one target artifact or creature."', () => {
  const start = scenario({
    battlefield: [
      { card: TIMEBENDER, controller: 0 },
      { card: artifact('Probe Rock'), controller: 0, tapped: true },
      { card: creature('Probe Bear', 2, 2), controller: 0, tapped: true },
    ],
  });
  const tapped = (state: ReduceResult['state'], name: string) =>
    lookupObject(state.objects, oidOf(state, name))!.tapped;

  it('untaps only the one chosen permanent', () => {
    const { state } = activate(start, 'Test Timebender', ['Probe Rock']);
    expect(tapped(state, 'Probe Rock')).toBe(false);
    expect(tapped(state, 'Probe Bear')).toBe(true);
  });

  it('chooses nothing and untaps nothing', () => {
    const { state } = activate(start, 'Test Timebender', []);
    expect(tapped(state, 'Probe Rock')).toBe(true);
    expect(tapped(state, 'Probe Bear')).toBe(true);
  });
});

describe('"Gain control of up to three target creatures."', () => {
  const start = scenario({
    battlefield: [
      { card: MIND_MAGE, controller: 0 },
      ...['A', 'B', 'C', 'D'].map((n) => ({ card: creature(`Their ${n}`, 2, 2), controller: 1 as const })),
    ],
  });

  it('takes the chosen creatures and leaves the rest with their controller', () => {
    const { state } = activate(start, 'Test Mind-Mage', ['Their A', 'Their C']);
    const owner = (name: string) => controllerOf(state, oidOf(state, name));
    expect([owner('Their A'), owner('Their B'), owner('Their C'), owner('Their D')]).toEqual([0, 1, 0, 1]);
  });

  it('takes three when three are chosen', () => {
    const { state } = activate(start, 'Test Mind-Mage', ['Their A', 'Their B', 'Their D']);
    const taken = ['A', 'B', 'C', 'D'].filter((n) => controllerOf(state, oidOf(state, `Their ${n}`)) === 0);
    expect(taken).toEqual(['A', 'B', 'D']);
  });
});
