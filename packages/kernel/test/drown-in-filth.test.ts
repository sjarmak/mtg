import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { characteristicsOf, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { creature, FOREST, MOUNTAIN, SWAMP } from './cards';
import { oidOf } from './helpers';

const DROWN = parseCard({
  kind: 'sorcery',
  id: 'drown-in-filth-kernel',
  name: 'Drown in Filth',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  effects: [
    { kind: 'millCards', count: 4, target: { kind: 'noTarget' } },
    {
      kind: 'pumpUntilEndOfTurn',
      target: { kind: 'targetCreature' },
      power: {
        kind: 'ratePer',
        rate: -1,
        each: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: { cardTypes: ['land'] } },
      },
      toughness: {
        kind: 'ratePer',
        rate: -1,
        each: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: { cardTypes: ['land'] } },
      },
    },
  ],
} as unknown as CardInput);

describe('Drown in Filth: mill four, then -1/-1 for each land card in your graveyard', () => {
  it('counts the lands milled this way as well as those already in the graveyard', () => {
    const victim = creature('Big Victim', 6, 6);
    const start = scenario({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: victim, controller: 1 },
      ],
      hands: [[DROWN], []],
      graveyards: [[FOREST], []],
      libraries: [[MOUNTAIN, creature('Filler A', 1, 1), MOUNTAIN, creature('Filler B', 1, 1), MOUNTAIN], []],
    }).state;
    const target = oidOf(start, 'Big Victim');
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: playerOf(start, 0).hand[0] ?? '',
      targets: [null, { kind: 'permanent', oid: target }],
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    const after = characteristicsOf(done, target);

    expect(playerOf(done, 0).library).toHaveLength(1);
    expect([after.power, after.toughness]).toEqual([3, 3]);
  });
});
