import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  counterCount,
  getObject,
  legalActions,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, creature, lands, MOUNTAIN } from './cards';

const tusker = (): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-ridgescale-tusker',
    name: 'Ridgescale Tusker',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 25 },
    manaCost: { generic: 2 },
    colors: [],
    subtypes: ['Beast'],
    power: 5,
    toughness: 5,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            excludeSource: true,
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  }) as unknown as CardInput;

const enter = (): GameState => {
  const start = scenario({
    active: 0,
    battlefield: [
      ...lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
      { card: creature('Ally One', 2, 2), controller: 0 },
      { card: creature('Ally Two', 1, 1), controller: 0 },
      { card: creature('Enemy', 3, 3), controller: 1 },
      { card: artifact('Rock'), controller: 0 },
    ],
    hands: [[parseCard(tusker())], []],
  }).state;
  const cast = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell')!,
  ).state;
  return reduceAll(cast, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
};

const counters = (state: GameState, name: string) => {
  const oid = state.battlefield.find((id) => getObject(state, id).card.name === name)!;
  return counterCount(getObject(state, oid).counters, 'plusOnePlusOne');
};

describe('"put a +1/+1 counter on each other creature you control" (Ridgescale Tusker)', () => {
  it('prints the Oracle sentence', () => {
    expect(renderOracleText(parseCard(tusker()))).toContain(
      'When this creature enters, put a +1/+1 counter on each other creature you control.',
    );
  });

  it('counters every other creature you control and not itself, a rival creature or an artifact', () => {
    const done = enter();
    expect(counters(done, 'Ally One')).toBe(1);
    expect(counters(done, 'Ally Two')).toBe(1);
    expect(counters(done, 'Ridgescale Tusker')).toBe(0);
    expect(counters(done, 'Enemy')).toBe(0);
    expect(counters(done, 'Rock')).toBe(0);
  });

  it('refuses excludeSource on a targeted or non-creature putCounters', () => {
    const bad = tusker() as unknown as { abilities: { effects: { target: object }[] }[] };
    bad.abilities[0]!.effects[0]!.target = { kind: 'targetCreature' };
    expect(safeParseCard(bad).ok).toBe(false);
  });
});
