import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  characteristicsOf,
  lookupObject,
  scenario,
  setCounterCount,
  withObjects,
  type GameState,
} from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const WITCH = parseCard({
  kind: 'creature',
  id: 'tst-counter-haste-witch',
  name: 'Counter Witch',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 37 },
  manaCost: { generic: 2, B: 1, R: 1 },
  colors: ['B', 'R'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: null,
      filter: { plusOneCounter: true },
      modification: { kind: 'grantKeyword', keyword: 'haste' },
    },
  ],
} as unknown as CardInput);

const GROWN = creature('Haste Grown', 2, 2);
const PLAIN = creature('Haste Plain', 2, 2);
const FOES = creature('Haste Foe', 2, 2);

function withCounter(state: GameState, name: string): GameState {
  const oid = oidOf(state, name);
  const object = lookupObject(state.objects, oid)!;
  return {
    ...state,
    objects: withObjects(state.objects, {
      [oid]: { ...object, counters: setCounterCount(object.counters, 'plusOnePlusOne', 1) },
    }),
  };
}

describe('a static haste grant to creatures with a +1/+1 counter', () => {
  const placed = scenario({
    battlefield: [
      { card: WITCH, controller: 0 },
      { card: GROWN, controller: 0 },
      { card: PLAIN, controller: 0 },
      { card: FOES, controller: 1 },
    ],
  }).state;
  const state = ['Counter Witch', 'Haste Grown', 'Haste Foe'].reduce(withCounter, placed);
  const hasHaste = (name: string) => characteristicsOf(state, oidOf(state, name)).keywords.includes('haste');

  it('gives haste to another creature of its controller that carries the counter', () => {
    expect(hasHaste('Haste Grown')).toBe(true);
  });

  it('gives none to a creature without the counter, an opposing creature, or itself', () => {
    expect(hasHaste('Haste Plain')).toBe(false);
    expect(hasHaste('Haste Foe')).toBe(false);
    expect(hasHaste('Counter Witch')).toBe(false);
  });
});
