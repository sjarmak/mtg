import { describe, expect, it } from 'vitest';
import type { CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  eventsOfType,
  lookupObject,
  moveObject,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { damageOn, inGraveyard, oidOf } from './helpers';

const HUNT_THE_WEAK = parseCard({
  kind: 'sorcery',
  id: 'm14-hunt-the-weak',
  name: 'Hunt the Weak',
  rarity: 'common',
  set: { code: 'M14', collectorNumber: 179 },
  colors: ['G'],
  manaCost: { generic: 3, G: 1 },
  effects: [
    {
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      target: { kind: 'targetCreatureYouControl' },
    },
    {
      kind: 'fight',
      fighter: { kind: 'thatCreature' },
      target: { kind: 'targetCreatureYouDontControl' },
    },
  ],
} as unknown as CardInput);

function setup() {
  return scenario({
    battlefield: [
      ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
      { card: creature('Stalwart Hunter', 2, 4), controller: 0 },
      { card: creature('Bystander', 1, 1), controller: 0 },
      { card: creature('Marked Quarry', 3, 3), controller: 1 },
      { card: creature('Other Enemy', 1, 1), controller: 1 },
    ],
    hands: [[HUNT_THE_WEAK], []],
  });
}

type TestState = ReturnType<typeof setup>['state'];

function action(state: TestState, fighter: string, quarry: string) {
  const spell = state.players[0].hand.find(
    (oid) => lookupObject(state.objects, oid)?.card.name === HUNT_THE_WEAK.name,
  );
  if (spell === undefined) throw new Error('Hunt the Weak is not in hand');
  return {
    type: 'castSpell' as const,
    player: 0 as const,
    oid: spell,
    targets: [
      { kind: 'permanent' as const, oid: oidOf(state, fighter) },
      { kind: 'permanent' as const, oid: oidOf(state, quarry) },
    ],
  };
}

function resolveTop(state: TestState) {
  return reduceAll(state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]);
}

describe('Hunt the Weak', () => {
  it('grows the fighter first, so the counter decides the fight', () => {
    const start = setup();
    const hunter = oidOf(start.state, 'Stalwart Hunter');
    const quarry = oidOf(start.state, 'Marked Quarry');
    const cast = reduce(start.state, action(start.state, 'Stalwart Hunter', 'Marked Quarry'));
    const done = resolveTop(cast.state);

    expect(powerOf(done.state, hunter)).toBe(3);
    expect(eventsOfType(done.events, 'damageDealt').map((event) => event.amount)).toEqual([3, 3]);
    expect(inGraveyard(done.state, quarry)).toBe(true);
    expect(inGraveyard(done.state, hunter)).toBe(false);
    expect(damageOn(done.state, hunter)).toBe(3);
  });

  it('makes the first target the fighter and the second the fought creature, nothing else', () => {
    const start = setup();
    const done = resolveTop(
      reduce(start.state, action(start.state, 'Stalwart Hunter', 'Marked Quarry')).state,
    );

    expect(damageOn(done.state, oidOf(start.state, 'Bystander'))).toBe(0);
    expect(damageOn(done.state, oidOf(start.state, 'Other Enemy'))).toBe(0);
  });

  it("refuses a fought creature the caster controls and a fighter the caster doesn't", () => {
    const start = setup();
    expect(validateAction(start.state, action(start.state, 'Stalwart Hunter', 'Bystander'))).not.toBeNull();
    expect(validateAction(start.state, action(start.state, 'Marked Quarry', 'Other Enemy'))).not.toBeNull();
    expect(validateAction(start.state, action(start.state, 'Stalwart Hunter', 'Marked Quarry'))).toBeNull();
  });

  it('puts the counter but fights nothing when the fought creature leaves first', () => {
    const start = setup();
    const cast = reduce(start.state, action(start.state, 'Stalwart Hunter', 'Marked Quarry'));
    const gone = moveObject(beginTrace(cast.state), oidOf(cast.state, 'Marked Quarry'), 'graveyard');
    const done = resolveTop(gone.state);

    expect(powerOf(done.state, oidOf(done.state, 'Stalwart Hunter'))).toBe(3);
    expect(eventsOfType(done.events, 'damageDealt')).toEqual([]);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });

  it('does nothing to the quarry when the fighter leaves first, and still does not fizzle', () => {
    const start = setup();
    const cast = reduce(start.state, action(start.state, 'Stalwart Hunter', 'Marked Quarry'));
    const gone = moveObject(beginTrace(cast.state), oidOf(cast.state, 'Stalwart Hunter'), 'graveyard');
    const done = resolveTop(gone.state);

    expect(eventsOfType(done.events, 'damageDealt')).toEqual([]);
    expect(damageOn(done.state, oidOf(done.state, 'Marked Quarry'))).toBe(0);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });
});
