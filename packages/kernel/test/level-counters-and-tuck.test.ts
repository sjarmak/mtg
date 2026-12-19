import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  lookupObject,
  pendingDecision,
  placeCounters,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, lands, PLAINS, sorcery } from './cards';
import { apply, oidOf } from './helpers';

const LEVELER = parseCard({
  kind: 'creature',
  id: 'lv-apprentice',
  name: 'Level Apprentice',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Human'],
  power: 1,
  toughness: 1,
  levelUp: {
    mana: { W: 1 },
    tiers: [
      { minimum: 2, power: 2, toughness: 2, keywords: [], abilities: [] },
      { minimum: 4, power: 3, toughness: 3, keywords: [], abilities: [] },
    ],
  },
} as unknown as CardInput);

const TEACH = sorcery(
  'Teaching Probe',
  [
    {
      kind: 'putCounters',
      counter: 'level',
      count: 2,
      target: { kind: 'noTarget' },
      scope: 'permanentsYouControl',
      scopeFilter: { cardTypes: ['creature'], levelUp: true },
    } as never,
  ],
  { W: 1 },
);

const OUST = sorcery(
  'Tuck Probe',
  [
    { kind: 'putOnLibrary', position: 'secondFromTop', target: { kind: 'targetCreature' } },
    { kind: 'gainLife', amount: 3, target: { kind: 'thatCreaturesController' } },
  ],
  { W: 1 },
);

const DRAKE = parseCard({
  kind: 'creature',
  id: 'lv-drake',
  name: 'Level Drake',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Drake'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      enabledWhile: { kind: 'controlsCreatureWithCounters', counter: 'level', atLeast: 3 },
      modification: { kind: 'statBonus', power: 3, toughness: 3 },
    },
  ],
} as unknown as CardInput);

function settle(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function setup(hand: readonly Card[], battlefield: readonly { card: Card; controller: 0 | 1 }[]) {
  return scenario({
    battlefield: [...battlefield, ...lands(PLAINS, 4).map((card) => ({ card, controller: 0 as const }))],
    hands: [[...hand], []],
    libraries: [
      [creature('Mine A', 1, 1), creature('Mine B', 1, 1)],
      [creature('Top Card', 1, 1), creature('Middle Card', 1, 1), creature('Bottom Card', 1, 1)],
    ],
  });
}

function castSpell(start: ReduceResult, card: Card, slots: readonly (ObjectId | null)[]): ReduceResult {
  const oid = start.state.players[0].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.id === card.id,
  );
  if (oid === undefined) throw new Error(`no ${card.name} in hand`);
  return settle(
    apply(start, {
      type: 'castSpell',
      player: 0,
      oid,
      targets: slots.map((slot) => (slot === null ? null : { kind: 'permanent' as const, oid: slot })),
    }),
  );
}

function levels(state: GameState, oid: ObjectId): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, 'level');
}

describe('each creature you control with level up (Venerated Teacher)', () => {
  it('puts two level counters on every level up creature you control and on nothing else', () => {
    const start = setup(
      [TEACH],
      [
        { card: LEVELER, controller: 0 },
        { card: creature('Plain Bear', 2, 2), controller: 0 },
        { card: LEVELER, controller: 1 },
      ],
    );
    const mine = start.state.battlefield.filter(
      (oid) =>
        lookupObject(start.state.objects, oid)?.card.name === 'Level Apprentice' &&
        lookupObject(start.state.objects, oid)?.controller === 0,
    );
    const theirs = start.state.battlefield.filter(
      (oid) =>
        lookupObject(start.state.objects, oid)?.card.name === 'Level Apprentice' &&
        lookupObject(start.state.objects, oid)?.controller === 1,
    );
    const done = castSpell(start, TEACH, [null]);
    expect(mine.map((oid) => levels(done.state, oid))).toEqual([2]);
    expect(theirs.map((oid) => levels(done.state, oid))).toEqual([0]);
    expect(levels(done.state, oidOf(done.state, 'Plain Bear'))).toBe(0);
    expect([powerOf(done.state, mine[0]!), toughnessOf(done.state, mine[0]!)]).toEqual([2, 2]);
  });
});

describe('as long as you control a creature with three or more level counters (Champion’s Drake)', () => {
  const board = [
    { card: DRAKE, controller: 0 as const },
    { card: creature('Counter Holder', 1, 1), controller: 0 as const },
    { card: creature('Rival Holder', 1, 1), controller: 1 as const },
  ];

  function withCounters(holder: string, count: number, base = setup([], board)): GameState {
    const oid = oidOf(base.state, holder);
    return placeCounters(beginTrace(base.state), oid, 'level', count).state;
  }

  it('is 2/2 with no level counters, and 5/5 once one creature of yours holds three', () => {
    const start = setup([], board);
    const drake = oidOf(start.state, 'Level Drake');
    expect([powerOf(start.state, drake), toughnessOf(start.state, drake)]).toEqual([2, 2]);
    const three = withCounters('Counter Holder', 3, start);
    expect([powerOf(three, drake), toughnessOf(three, drake)]).toEqual([5, 5]);
  });

  it('needs the three counters on one creature, not on two of them, and not on an opponent’s creature', () => {
    const start = setup([], board);
    const drake = oidOf(start.state, 'Level Drake');
    const two = withCounters('Counter Holder', 2, start);
    expect(powerOf(two, drake)).toBe(2);
    const split = placeCounters(
      beginTrace(
        placeCounters(beginTrace(start.state), oidOf(start.state, 'Counter Holder'), 'level', 2).state,
      ),
      drake,
      'level',
      2,
    ).state;
    expect(powerOf(split, drake)).toBe(2);
    const rival = withCounters('Rival Holder', 4, start);
    expect([powerOf(rival, drake), toughnessOf(rival, drake)]).toEqual([2, 2]);
  });

  it('counts the Drake itself when it is the one holding three counters', () => {
    const start = setup([], board);
    const drake = oidOf(start.state, 'Level Drake');
    const own = placeCounters(beginTrace(start.state), drake, 'level', 3).state;
    expect([powerOf(own, drake), toughnessOf(own, drake)]).toEqual([5, 5]);
  });
});

describe('put target creature into its owner’s library second from the top; its controller gains 3 life (Oust)', () => {
  it('places the creature second from the top of its owner’s library and gains its controller 3 life', () => {
    const start = setup([OUST], [{ card: creature('Doomed Bear', 2, 2), controller: 1 }]);
    const bear = oidOf(start.state, 'Doomed Bear');
    const done = castSpell(start, OUST, [bear, null]);
    const library = done.state.players[1].library;
    expect(library).toHaveLength(4);
    expect(lookupObject(done.state.objects, library[0]!)?.card.name).toBe('Top Card');
    expect(lookupObject(done.state.objects, library[1]!)?.card.name).toBe('Doomed Bear');
    expect(lookupObject(done.state.objects, library[2]!)?.card.name).toBe('Middle Card');
    expect(done.state.battlefield).not.toContain(bear);
    expect(done.state.players[1].life).toBe(23);
    expect(done.state.players[0].life).toBe(20);
  });

  it('gains life for the controller even when the target is the caster’s own creature', () => {
    const start = setup([OUST], [{ card: creature('Own Bear', 2, 2), controller: 0 }]);
    const done = castSpell(start, OUST, [oidOf(start.state, 'Own Bear'), null]);
    expect(done.state.players[0].life).toBe(23);
    expect(lookupObject(done.state.objects, done.state.players[0].library[1]!)?.card.name).toBe('Own Bear');
    expect(done.state.players[1].life).toBe(20);
  });
});
