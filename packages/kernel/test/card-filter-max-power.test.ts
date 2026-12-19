import { describe, expect, it } from 'vitest';
import type { Card, CardFilter, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { objectFilter, scenario, lookupObject, withObjects } from '@mtg/kernel';
import { ANY_CARD, selectPrinted, selectPrintedByCardFilter } from '../src/zone-filter';
import { artifact, creature, enchantment, instant, lands, planeswalker, sorcery, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';
import { pendingDecision } from '@mtg/kernel';
import { pump, withContinuous } from './continuous-helpers';

const NOTHING = [{ kind: 'shuffleLibrary' } as const];

function cda(name: string, definition: 'creaturesYouControl' | 'controllerLifeTotal'): Card {
  return parseCard({
    kind: 'creature',
    id: `tst-max-power-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 3 },
    manaCost: { generic: 2 },
    colors: [],
    power: 0,
    toughness: 0,
    characteristicPowerToughness: { kind: definition },
  } satisfies CardInput);
}

function libraryOf(state: GameState, seat: 0 | 1): readonly ObjectId[] {
  return state.players[seat].library;
}

function nameOf(state: GameState, oid: ObjectId): string {
  return lookupObject(state.objects, oid)?.card.name ?? '?';
}

function names(state: GameState, oids: readonly ObjectId[]): readonly string[] {
  return oids.map((oid) => nameOf(state, oid));
}

function ceiling(maxPower: number, extra: Partial<CardFilter> = {}): CardFilter {
  return { ...extra, maxPower };
}

function board(library: readonly Card[], rest: Parameters<typeof scenario>[0] = {}): GameState {
  return scenario({ libraries: [library, [creature('Their Deck', 1, 1)]], ...rest }).state;
}

function find(state: GameState, name: string): ObjectId {
  const oid = libraryOf(state, 0).find((entry) => nameOf(state, entry) === name);
  if (oid === undefined) throw new Error(`no ${name} in the library`);
  return oid;
}

const FIXED: readonly (readonly [string, number])[] = [
  ['Debt Creature', -1],
  ['Zero Creature', 0],
  ['Two Creature', 2],
  ['Three Creature', 3],
];

const FIXED_CARDS = FIXED.map(([name, power]) => creature(name, Math.max(power, 0), 1));

function withPower(state: GameState, name: string, power: number): GameState {
  const oid = state.players[0].library.find(
    (entry) => lookupObject(state.objects, entry)?.card.name === name,
  );
  const object = oid === undefined ? undefined : lookupObject(state.objects, oid);
  if (oid === undefined || object === undefined) throw new Error(`no ${name} in the library`);
  return {
    ...state,
    objects: withObjects(state.objects, {
      [oid]: { ...object, card: { ...object.card, power } } as typeof object,
    }),
  };
}

const STATLESS: readonly Card[] = [
  artifact('Plain Artifact'),
  sorcery('Plain Sorcery', NOTHING),
  instant('Plain Instant', NOTHING),
  enchantment('Plain Enchantment'),
  planeswalker('Plain Walker', 4, []),
  ...lands(SWAMP, 1),
];

describe('a fixed printed power against the ceiling', () => {
  it.each([
    [0, ['Debt Creature', 'Zero Creature']],
    [1, ['Debt Creature', 'Zero Creature']],
    [2, ['Debt Creature', 'Zero Creature', 'Two Creature']],
    [3, ['Debt Creature', 'Zero Creature', 'Two Creature', 'Three Creature']],
  ] as const)('ceiling %i keeps exactly the creatures at or under it, in library order', (max, expected) => {
    const state = withPower(board([...STATLESS, ...FIXED_CARDS].reverse()), 'Debt Creature', -1);
    const found = selectPrintedByCardFilter(state, libraryOf(state, 0), ceiling(max));
    expect(names(state, found)).toEqual([...expected].reverse());
  });

  it('is inclusive at the boundary and exclusive one above it', () => {
    const state = board(FIXED_CARDS);
    const two = find(state, 'Two Creature');
    const three = find(state, 'Three Creature');
    expect(selectPrintedByCardFilter(state, [two, three], ceiling(2))).toEqual([two]);
    expect(selectPrintedByCardFilter(state, [two, three], ceiling(3))).toEqual([two, three]);
  });

  it('never passes a statless noncreature, however generous the ceiling', () => {
    const state = board([...STATLESS, creature('Big', 16, 16)]);
    for (const max of [0, 2, 16]) {
      const found = selectPrintedByCardFilter(state, libraryOf(state, 0), ceiling(max));
      expect(names(state, found)).toEqual(max === 16 ? ['Big'] : []);
    }
  });

  it('passes an artifact creature, which is a creature card', () => {
    const state = board([creature('Gear Bear', 2, 2, { artifact: true }), artifact('Gear')]);
    expect(names(state, selectPrintedByCardFilter(state, libraryOf(state, 0), ceiling(2)))).toEqual([
      'Gear Bear',
    ]);
  });

  it('leaves every other filter untouched when the ceiling is absent', () => {
    const state = board([...STATLESS, ...FIXED_CARDS]);
    const all = libraryOf(state, 0);
    expect(selectPrintedByCardFilter(state, all, { cardTypes: ['creature'] })).toEqual(
      all.filter((oid) => FIXED.some(([name]) => name === nameOf(state, oid))),
    );
    expect(selectPrinted(state, all, ANY_CARD)).toEqual(all);
  });
});

describe('a characteristic-defining power', () => {
  const LIFE = cda('Life Counter', 'controllerLifeTotal');
  const COUNTER = cda('Crowd Counter', 'creaturesYouControl');

  function withLife(state: GameState, mine: number, theirs: number): GameState {
    return {
      ...state,
      players: [
        { ...state.players[0], life: mine },
        { ...state.players[1], life: theirs },
      ],
    };
  }

  function movedTo(state: GameState, oid: ObjectId, change: Record<string, unknown>): GameState {
    const object = lookupObject(state.objects, oid);
    if (object === undefined) throw new Error('missing object');
    return {
      ...state,
      objects: withObjects(state.objects, { [oid]: { ...object, ...change } as typeof object }),
    };
  }

  it.each([
    [2, 3, true],
    [3, 2, false],
    [1, 20, true],
    [20, 1, false],
  ] as const)(
    'reads the owner life total away from the stack: owner %i, other seat %i',
    (mine, theirs, passes) => {
      const state = withLife(board([LIFE]), mine, theirs);
      const oid = find(state, LIFE.name);
      expect(selectPrintedByCardFilter(state, [oid], ceiling(2))).toEqual(passes ? [oid] : []);
    },
  );

  it('ignores a controller field that differs from the owner outside the stack', () => {
    const base = withLife(board([LIFE]), 2, 3);
    const oid = find(base, LIFE.name);
    const state = movedTo(base, oid, { controller: 1 });
    expect(selectPrintedByCardFilter(state, [oid], ceiling(2))).toEqual([oid]);
  });

  it('reads the controller on the stack', () => {
    const base = withLife(board([LIFE]), 2, 3);
    const oid = find(base, LIFE.name);
    expect(
      selectPrintedByCardFilter(movedTo(base, oid, { zone: 'stack', controller: 1 }), [oid], ceiling(2)),
    ).toEqual([]);
    expect(
      selectPrintedByCardFilter(movedTo(base, oid, { zone: 'stack', controller: 0 }), [oid], ceiling(2)),
    ).toEqual([oid]);
  });

  it('reads a hand card the same way, for its owner', () => {
    const state = withLife(scenario({ hands: [[LIFE], []] }).state, 3, 2);
    const oid = state.players[0].hand[0];
    expect(oid).toBeDefined();
    expect(selectPrintedByCardFilter(state, [oid as ObjectId], ceiling(2))).toEqual([]);
    expect(selectPrintedByCardFilter(withLife(state, 2, 3), [oid as ObjectId], ceiling(2))).toEqual([oid]);
  });

  it.each([
    [2, 3, true],
    [3, 2, false],
  ] as const)('counts the owner creatures on the battlefield: mine %i, theirs %i', (mine, theirs, passes) => {
    const battlefield = [
      ...Array.from({ length: mine }, (_, index) => ({
        card: creature(`Mine ${String(index)}`, 1, 1),
        controller: 0 as const,
      })),
      ...Array.from({ length: theirs }, (_, index) => ({
        card: creature(`Theirs ${String(index)}`, 1, 1),
        controller: 1 as const,
      })),
    ];
    const state = board([COUNTER], { battlefield });
    const oid = find(state, COUNTER.name);
    expect(selectPrintedByCardFilter(state, [oid], ceiling(2))).toEqual(passes ? [oid] : []);
  });

  it('is not moved by a battlefield pump, anthem-like or aimed at the card', () => {
    const base = withLife(
      board([LIFE, creature('Plain Two', 2, 2)], {
        battlefield: [{ card: creature('Elk', 2, 2), controller: 0 }],
      }),
      2,
      20,
    );
    const lib = libraryOf(base, 0);
    const pumped = withContinuous(base, [
      pump(objectFilter({ cardTypes: ['creature'] }), 5, 5),
      pump(objectFilter({ oids: [...lib] }), 7, 7),
    ]);
    expect(names(pumped, selectPrintedByCardFilter(pumped, lib, ceiling(2)))).toEqual([
      'Life Counter',
      'Plain Two',
    ]);
    expect(oidOf(pumped, 'Elk')).toBeDefined();
  });
});

describe('the ceiling inside a larger filter', () => {
  const ELF_TWO = creature('Elf Two', 2, 2, { subtypes: ['Elf'] });
  const ELF_FIVE = creature('Elf Five', 5, 5, { subtypes: ['Elf'] });
  const ORC_ONE = creature('Orc One', 1, 1, { subtypes: ['Orc'] });
  const GEAR = artifact('Moon Gear');

  function pool(): GameState {
    return board([ELF_TWO, ELF_FIVE, ORC_ONE, GEAR]);
  }

  it('is one condition of a conjunction', () => {
    const state = pool();
    const found = selectPrintedByCardFilter(state, libraryOf(state, 0), {
      cardTypes: ['creature'],
      subtypes: ['Elf'],
      maxPower: 2,
    });
    expect(names(state, found)).toEqual(['Elf Two']);
  });

  it('is one alternative of anyOf and a noncreature alternative keeps its own meaning', () => {
    const state = pool();
    const found = selectPrintedByCardFilter(state, libraryOf(state, 0), {
      anyOf: [{ subtypes: ['Elf'], maxPower: 2 }, { names: ['Moon Gear'] }],
    });
    expect(names(state, found)).toEqual(['Elf Two', 'Moon Gear']);
  });

  it('does not duplicate a card that matches several alternatives', () => {
    const state = pool();
    const found = selectPrintedByCardFilter(state, libraryOf(state, 0), {
      anyOf: [{ maxPower: 2 }, { subtypes: ['Elf'] }, { names: ['Elf Two'] }, { maxPower: 5 }],
    });
    expect(names(state, found)).toEqual(['Elf Two', 'Elf Five', 'Orc One']);
  });

  it('is not leaked to a sibling alternative that carries no ceiling', () => {
    const state = pool();
    const found = selectPrintedByCardFilter(state, libraryOf(state, 0), {
      anyOf: [{ maxPower: 0 }, { names: ['Elf Five'] }],
    });
    expect(names(state, found)).toEqual(['Elf Five']);
  });
});

describe('bounded exhaustive: every subset, order and ceiling agrees with an independent oracle', () => {
  const POOL: readonly (readonly [Card, number | null])[] = [
    [creature('P-1', 0, 1), -1],
    [creature('P0', 0, 1), 0],
    [creature('P2', 2, 1, { subtypes: ['Elf'] }), 2],
    [creature('P3', 3, 1, { subtypes: ['Elf'] }), 3],
    [artifact('A0'), null],
    [sorcery('S0', NOTHING), null],
  ];

  it('keeps order and uniqueness for all 2^6 subsets in both directions, ceilings 0..4, with and without anyOf', () => {
    const state = withPower(board(POOL.map(([card]) => card)), 'P-1', -1);
    const oids = libraryOf(state, 0);
    const powerOf = new Map(oids.map((oid, index) => [oid, POOL[index]?.[1] ?? null] as const));
    const elf = new Set(oids.filter((_, index) => index === 2 || index === 3));
    let checked = 0;
    for (let mask = 0; mask < 1 << POOL.length; mask += 1) {
      const subset = oids.filter((_, index) => (mask & (1 << index)) !== 0);
      for (const members of [subset, [...subset].reverse()]) {
        for (let max = 0; max <= 4; max += 1) {
          const plain = members.filter((oid) => {
            const power = powerOf.get(oid);
            return power !== null && power !== undefined && power <= max;
          });
          expect(selectPrintedByCardFilter(state, members, ceiling(max))).toEqual(plain);
          const either = members.filter((oid) => plain.includes(oid) || elf.has(oid));
          expect(
            selectPrintedByCardFilter(state, members, { anyOf: [{ maxPower: max }, { subtypes: ['Elf'] }] }),
          ).toEqual(either);
          checked += 2;
        }
      }
    }
    expect(checked).toBe(64 * 2 * 5 * 2);
  });
});

describe('through the real search effect', () => {
  it('offers only creature cards at or under the ceiling, for a CDA card by its owner life', () => {
    const life = cda('Search Life', 'controllerLifeTotal');
    const spell = sorcery(
      'Seek Small',
      [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['creature'], maxPower: 2 },
          count: 1,
          reveal: true,
          destination: 'hand',
        } as never,
      ],
      { B: 1 },
    );
    const start = scenario({
      battlefield: lands(SWAMP, 1).map((land) => ({ card: land, controller: 0 as const })),
      hands: [[spell], []],
      libraries: [
        [creature('Tiny', 1, 1), creature('Huge', 5, 5), artifact('Rock'), creature('Even', 2, 2), life],
        [creature('Their Deck', 1, 1)],
      ],
    });
    const lowLife: GameState = {
      ...start.state,
      players: [
        { ...start.state.players[0], life: 2 },
        { ...start.state.players[1], life: 30 },
      ],
    };
    let current = apply(
      { state: lowLife, events: [] },
      { type: 'castSpell', player: 0, oid: handOidOf(lowLife, 0, spell.name), targets: [null] },
    );
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'searchLibrary') throw new Error('a search was not pending');
    expect(names(current.state, decision.cards)).toEqual(['Tiny', 'Even', 'Search Life']);
  });
});
