import { describe, expect, it } from 'vitest';
import type { Card, Effect } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { characteristicsOf, lookupObject, reduce, scenario } from '@mtg/kernel';
import { creature, instant, sorcery } from './cards';
import { handOidOf, oidOf } from './helpers';

const KNIGHT_ERRANT_EMBLEM: Effect = {
  kind: 'createEmblem',
  emblem: {
    name: 'Elspeth, Knight-Errant Emblem',
    abilities: [
      {
        kind: 'static',
        scope: 'permanentsYouControl',
        subtype: null,
        filter: { cardTypes: ['artifact', 'creature', 'enchantment', 'land'] },
        modifications: [{ kind: 'grantKeyword', keyword: 'indestructible' }],
      },
    ],
  },
};

const SUNS_CHAMPION_EMBLEM: Effect = {
  kind: 'createEmblem',
  emblem: {
    name: "Elspeth, Sun's Champion Emblem",
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          { kind: 'grantKeyword', keyword: 'flying' },
        ],
      },
    ],
  },
};

const ALLY_EMBLEM: Effect = {
  kind: 'createEmblem',
  emblem: {
    name: 'Gideon, Ally of Zendikar Emblem',
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
      },
    ],
  },
};

function permanent(kind: 'artifact' | 'enchantment' | 'land', name: string): Card {
  return parseCard({
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    kind,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: name.length },
    ...(kind === 'land' ? { producesMana: ['C'] } : { manaCost: { generic: 1 }, colors: [] }),
  });
}

function passBoth(from: GameState): ReduceResult {
  const first = reduce(from, { type: 'passPriority', player: 0 });
  const second = reduce(first.state, { type: 'passPriority', player: 1 });
  return { state: second.state, events: [...first.events, ...second.events] };
}

function cast(state: GameState, name: string, target: ObjectId | null = null): GameState {
  const spell = handOidOf(state, 0, name);
  const targets =
    target !== null
      ? [{ kind: 'permanent' as const, oid: target }]
      : lookupObject(state.objects, spell)?.card.kind === 'creature'
        ? []
        : [null];
  return passBoth(reduce(state, { type: 'castSpell', player: 0, oid: spell, targets }).state).state;
}

function indestructible(state: GameState, oid: ObjectId): boolean {
  return characteristicsOf(state, oid).keywordAbilities.some((ability) => ability.kind === 'indestructible');
}

describe('emblem static abilities (CR 114.4, 613)', () => {
  it('gives its creator a live anthem: +2/+2 and flying to creatures they control, never the opponent’s', () => {
    const start = scenario({
      battlefield: [
        { card: creature('Mine', 1, 1, { cost: {} }), controller: 0 },
        { card: creature('Theirs', 1, 1, { cost: {} }), controller: 1 },
      ],
      hands: [
        [
          sorcery('Champion Legacy', [SUNS_CHAMPION_EMBLEM], {}),
          creature('Late Arrival', 1, 1, { cost: {} }),
        ],
        [],
      ],
    }).state;
    const emblem = cast(start, 'Champion Legacy');
    expect(emblem.emblems).toHaveLength(1);

    const own = characteristicsOf(emblem, oidOf(emblem, 'Mine'));
    expect([own.power, own.toughness, own.keywords]).toEqual([3, 3, ['flying']]);
    const foe = characteristicsOf(emblem, oidOf(emblem, 'Theirs'));
    expect([foe.power, foe.toughness, foe.keywords]).toEqual([1, 1, []]);

    const entered = cast(emblem, 'Late Arrival');
    const arrival = characteristicsOf(entered, oidOf(entered, 'Late Arrival'));
    expect([arrival.power, arrival.toughness, arrival.keywords]).toEqual([3, 3, ['flying']]);
  });

  it('stacks: each emblem is its own object (CR 114.1), so two +1/+1 emblems give +2/+2', () => {
    const start = scenario({
      battlefield: [{ card: creature('Mine', 1, 1, { cost: {} }), controller: 0 }],
      hands: [[sorcery('First Legacy', [ALLY_EMBLEM], {}), sorcery('Second Legacy', [ALLY_EMBLEM], {})], []],
    }).state;
    const one = cast(start, 'First Legacy');
    expect(characteristicsOf(one, oidOf(one, 'Mine')).power).toBe(2);
    const two = cast(one, 'Second Legacy');
    expect(two.emblems).toHaveLength(2);
    const stacked = characteristicsOf(two, oidOf(two, 'Mine'));
    expect([stacked.power, stacked.toughness]).toEqual([3, 3]);
  });

  it('gives indestructible to exactly the listed types you control', () => {
    const start = scenario({
      battlefield: [
        { card: creature('Mine', 2, 2, { cost: {} }), controller: 0 },
        { card: permanent('artifact', 'Mine Relic'), controller: 0 },
        { card: permanent('enchantment', 'Mine Charm'), controller: 0 },
        { card: permanent('land', 'Mine Land'), controller: 0 },
        { card: creature('Theirs', 2, 2, { cost: {} }), controller: 1 },
        { card: permanent('land', 'Their Land'), controller: 1 },
      ],
      hands: [[sorcery('Errant Legacy', [KNIGHT_ERRANT_EMBLEM], {})], []],
    }).state;
    const after = cast(start, 'Errant Legacy');
    const covered = ['Mine', 'Mine Relic', 'Mine Charm', 'Mine Land'].map((name) =>
      indestructible(after, oidOf(after, name)),
    );
    const uncovered = ['Theirs', 'Their Land'].map((name) => indestructible(after, oidOf(after, name)));
    expect([covered, uncovered]).toEqual([
      [true, true, true, true],
      [false, false],
    ]);
  });

  it('keeps a creature alive through lethal damage with the emblem and kills it without (CR 702.12b, 704.5g)', () => {
    const bolt = (): Card =>
      instant('Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }], {});
    const board = (legacy: Card): GameState =>
      scenario({
        battlefield: [{ card: creature('Mine', 2, 2, { cost: {} }), controller: 0 }],
        hands: [[legacy, bolt()], []],
      }).state;

    const withEmblem = cast(board(sorcery('Errant Legacy', [KNIGHT_ERRANT_EMBLEM], {})), 'Errant Legacy');
    const protectedState = cast(withEmblem, 'Bolt', oidOf(withEmblem, 'Mine'));
    expect(lookupObject(protectedState.objects, oidOf(protectedState, 'Mine'))?.damage).toBe(3);

    const bare = board(creature('Idle', 1, 1, { cost: {} }));
    const bolted = cast(bare, 'Bolt', oidOf(bare, 'Mine'));
    expect(bolted.battlefield.some((oid) => lookupObject(bolted.objects, oid)?.card.name === 'Mine')).toBe(
      false,
    );
  });
});
