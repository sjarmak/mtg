import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import type { ObjectId, PlayerId, ReduceResult } from '@mtg/kernel';
import { beginTrace, eventsOfType, pendingDecision, scenario } from '@mtg/kernel';
import { answerTopLibrarySelect } from '../src/scry';
import { creature, enchantment, instant, ISLAND, lands } from './cards';
import { apply, handOidOf } from './helpers';

const spell = (count: number, rest: string, take?: number) =>
  parseCard({
    kind: 'sorcery',
    id: 'select-mandatory',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, U: 1 },
    colors: ['U'],
    effects: [
      {
        kind: 'selectFromTopLibrary',
        count,
        filter: {},
        optional: false,
        reveal: false,
        destination: 'hand',
        rest,
        ...(take === undefined ? {} : { take }),
      },
    ],
  } as unknown as CardInput);

const WINDOW = [
  creature('Grizzly Bears', 2, 2),
  enchantment('Pacifism'),
  instant('Shock', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]),
  creature('Llanowar Elves', 1, 1),
  creature('Serra Angel', 4, 4),
  creature('Hill Giant', 3, 3),
];
const TAIL = [creature('Air Elemental', 4, 4), creature('Wind Drake', 2, 2)];

function ask(
  caster: PlayerId,
  count: number,
  rest: string,
  library = [...WINDOW, ...TAIL],
  take?: number,
): ReduceResult {
  const card = spell(count, rest, take);
  let current = scenario({
    active: caster,
    seed: `mandatory/${String(caster)}`,
    battlefield: lands(ISLAND, 3).map((land) => ({ card: land, controller: caster })),
    hands: caster === 0 ? [[card], []] : [[], [card]],
    libraries: [library, library],
  });
  current = apply(current, {
    type: 'castSpell',
    player: caster,
    oid: handOidOf(current.state, caster, card.name),
    targets: [null],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the selection never came up');
}

const seats = [0, 1] as const;

describe('a mandatory unrevealed top-library selection', () => {
  it.each(seats)(
    'marks the pending selection mandatory with every window card eligible (seat %i)',
    (caster) => {
      const asked = ask(caster, 4, 'bottom');
      const pending = asked.state.pendingTopLibrary;
      if (pending?.kind !== 'select') throw new Error('no selection pending');
      expect(pending.selectionMandatory).toBe(true);
      expect(pending.eligible).toEqual(pending.cards);
      expect(pending.cards).toHaveLength(4);
    },
  );

  it.each(
    [1, 2, 3, 4, 5, 6].flatMap((count) => ['bottom', 'randomBottom'].map((rest) => [count, rest] as const)),
  )('count %i with the %s rest takes one card privately and bottoms the rest', (count, rest) => {
    for (const caster of seats) {
      const asked = ask(caster, count, rest);
      const pending = asked.state.pendingTopLibrary;
      if (pending?.kind !== 'select') throw new Error('no selection pending');
      const library = asked.state.players[caster].library;
      for (const [index, chosen] of pending.cards.entries()) {
        const others = pending.cards.filter((oid) => oid !== chosen);
        const done = answerTopLibrarySelect(beginTrace(asked.state), chosen, others).state;
        const label = `${String(caster)} ${String(count)} ${rest} ${String(index)}`;
        expect(done.players[caster].hand, label).toContain(chosen);
        const after = done.players[caster].library;
        expect(after.slice(0, library.length - count), label).toEqual(library.slice(count));
        expect([...after.slice(library.length - count)].sort(), label).toEqual([...others].sort());
        if (rest === 'bottom') expect(after.slice(library.length - count), label).toEqual(others);
      }
    }
  });

  it.each(seats)('reports no reveal of the chosen card (seat %i)', (caster) => {
    const asked = ask(caster, 3, 'bottom');
    const pending = asked.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    const chosen = pending.cards[1]!;
    const trace = answerTopLibrarySelect(
      beginTrace(asked.state),
      chosen,
      pending.cards.filter((oid) => oid !== chosen),
    );
    expect(eventsOfType(trace.events, 'libraryCardsRevealed')).toEqual([]);
  });

  it.each(seats)(
    'a short window selects from what is there and an empty library resumes (seat %i)',
    (caster) => {
      const short = ask(caster, 6, 'bottom', [creature('Grizzly Bears', 2, 2), creature('Hill Giant', 3, 3)]);
      const pending = short.state.pendingTopLibrary;
      if (pending?.kind !== 'select') throw new Error('no selection pending');
      expect(pending.cards).toHaveLength(2);
      const empty = ask(caster, 4, 'bottom', []);
      expect(empty.state.pendingTopLibrary).toBeUndefined();
      expect(empty.state.stack).toHaveLength(0);
      expect(empty.state.turn.awaiting).toBeNull();
      expect(eventsOfType(empty.events, 'libraryCardsRevealed')).toEqual([]);
    },
  );

  it('keeps the optional profiles unchanged: a revealed card still reports its reveal', () => {
    const card = parseCard({
      ...(spell(3, 'bottom') as unknown as CardInput),
      effects: [
        {
          kind: 'selectFromTopLibrary',
          count: 3,
          filter: { cardTypes: ['creature'] },
          optional: true,
          reveal: true,
          destination: 'hand',
          rest: 'bottom',
        },
      ],
    } as unknown as CardInput);
    let current = scenario({
      battlefield: lands(ISLAND, 3).map((land) => ({ card: land, controller: 0 as const })),
      hands: [[card], []],
      libraries: [WINDOW, WINDOW],
    });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, card.name),
      targets: [null],
    });
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || decision.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    const pending = current.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.selectionMandatory).toBeUndefined();
    const chosen = pending.eligible![0]!;
    const trace = answerTopLibrarySelect(
      beginTrace(current.state),
      chosen,
      pending.cards.filter((oid) => oid !== chosen),
    );
    expect(eventsOfType(trace.events, 'libraryCardsRevealed')).toHaveLength(1);
  });
});

describe('a mandatory unrevealed selection whose rest goes to the graveyard', () => {
  it.each(seats)('marks it owner-ordered and mandatory with no reveal (seat %i)', (caster) => {
    const asked = ask(caster, 4, 'graveyard');
    const pending = asked.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.selectionOwnerOrder).toBe(true);
    expect(pending.selectionMandatory).toBe(true);
    expect(eventsOfType(asked.events, 'libraryTopRevealed')).toEqual([]);
  });

  it.each([1, 2, 3, 4, 5, 6])(
    'count %i takes one card privately and graveyards the rest in the answered order',
    (count) => {
      for (const caster of seats) {
        const asked = ask(caster, count, 'graveyard');
        const pending = asked.state.pendingTopLibrary;
        if (pending?.kind !== 'select') throw new Error('no selection pending');
        const library = asked.state.players[caster].library;
        for (const chosen of pending.cards) {
          const others = pending.cards.filter((oid) => oid !== chosen);
          for (const order of [others, [...others].reverse()]) {
            const trace = answerTopLibrarySelect(beginTrace(asked.state), chosen, order);
            const done = trace.state;
            const label = `${String(caster)} ${String(count)}`;
            expect(done.players[caster].hand, label).toContain(chosen);
            expect(done.players[caster].library, label).toEqual(library.slice(count));
            expect(done.players[caster].graveyard.slice(0, order.length), label).toEqual(order);
            expect(eventsOfType(trace.events, 'libraryCardsRevealed'), label).toEqual([]);
          }
        }
      }
    },
  );

  it.each(seats)('an empty library resumes without a pause (seat %i)', (caster) => {
    const empty = ask(caster, 4, 'graveyard', []);
    expect(empty.state.pendingTopLibrary).toBeUndefined();
    expect(empty.state.turn.awaiting).toBeNull();
  });

  it('a public revealed or Grisly graveyard profile keeps its own marking', () => {
    const card = parseCard({
      ...(spell(4, 'graveyard') as unknown as CardInput),
      effects: [
        {
          kind: 'selectFromTopLibrary',
          count: 4,
          filter: { cardTypes: ['creature'] },
          optional: true,
          reveal: true,
          destination: 'hand',
          rest: 'graveyard',
          revealAll: true,
        },
      ],
    } as unknown as CardInput);
    let current = scenario({
      battlefield: lands(ISLAND, 3).map((land) => ({ card: land, controller: 0 as const })),
      hands: [[card], []],
      libraries: [WINDOW, WINDOW],
    });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, card.name),
      targets: [null],
    });
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || decision.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    const pending = current.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.selectionOwnerOrder).toBe(true);
    expect(pending.selectionMandatory).toBeUndefined();
  });
});

describe('a mandatory unrevealed selection that takes two cards', () => {
  const pairs = (cards: readonly ObjectId[]) =>
    cards.flatMap((first, index) => cards.slice(index + 1).map((second) => [first, second] as const));

  it.each(seats)('marks the pending selection with the take of two (seat %i)', (caster) => {
    const pending = ask(caster, 5, 'bottom', undefined, 2).state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.selectionTake).toBe(2);
    expect(pending.selectionMandatory).toBe(true);
    expect(pending.selectionOwnerOrder).toBeUndefined();
    const single = ask(caster, 5, 'bottom').state.pendingTopLibrary;
    expect(single?.selectionTake).toBeUndefined();
  });

  it.each([4, 5, 6])(
    'window %i puts every chosen pair into the hand and the rest on the bottom in order',
    (count) => {
      for (const caster of seats) {
        const asked = ask(caster, count, 'bottom', undefined, 2);
        const pending = asked.state.pendingTopLibrary;
        if (pending?.kind !== 'select') throw new Error('no selection pending');
        const library = asked.state.players[caster].library;
        const tail = library.slice(count);
        const handBefore = asked.state.players[caster].hand;
        for (const [first, second] of pairs(pending.cards)) {
          const others = pending.cards.filter((oid) => oid !== first && oid !== second);
          for (const order of [others, [...others].reverse()]) {
            const label = `${String(caster)} ${String(count)} ${String(first)},${String(second)}`;
            const trace = answerTopLibrarySelect(beginTrace(asked.state), first, order, [second]);
            const done = trace.state.players[caster];
            expect(done.hand.slice(handBefore.length).sort(), label).toEqual([first, second].sort());
            expect(done.library, label).toEqual([...tail, ...order]);
            expect(eventsOfType(trace.events, 'libraryCardsRevealed'), label).toEqual([]);
          }
        }
      }
    },
  );

  it.each(seats)('a window shorter than the take takes the whole window (seat %i)', (caster) => {
    const asked = ask(caster, 5, 'bottom', WINDOW.slice(0, 1), 2);
    const pending = asked.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.cards).toHaveLength(1);
    const [only] = pending.cards;
    if (only === undefined) throw new Error('empty window');
    const trace = answerTopLibrarySelect(beginTrace(asked.state), only, []);
    expect(trace.state.players[caster].hand).toContain(only);
    expect(trace.state.players[caster].library).toEqual([]);
  });

  it.each(seats)('an empty library resumes without a pause (seat %i)', (caster) => {
    const empty = ask(caster, 5, 'bottom', [], 2);
    expect(empty.state.pendingTopLibrary).toBeUndefined();
  });
});

describe('a mandatory unrevealed selection that takes two cards into the graveyard rest', () => {
  const pairs = (cards: readonly ObjectId[]) =>
    cards.flatMap((first, index) => cards.slice(index + 1).map((second) => [first, second] as const));

  it.each(seats)('marks it owner-ordered, mandatory and taking two (seat %i)', (caster) => {
    const pending = ask(caster, 4, 'graveyard', undefined, 2).state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    expect(pending.selectionTake).toBe(2);
    expect(pending.selectionOwnerOrder).toBe(true);
    expect(pending.selectionMandatory).toBe(true);
  });

  it.each([3, 4, 5, 6])(
    'window %i puts every chosen pair into the hand and the rest into the graveyard in order',
    (count) => {
      for (const caster of seats) {
        const asked = ask(caster, count, 'graveyard', undefined, 2);
        const pending = asked.state.pendingTopLibrary;
        if (pending?.kind !== 'select') throw new Error('no selection pending');
        const library = asked.state.players[caster].library;
        const handBefore = asked.state.players[caster].hand;
        for (const [first, second] of pairs(pending.cards)) {
          const others = pending.cards.filter((oid) => oid !== first && oid !== second);
          for (const order of [others, [...others].reverse()]) {
            const label = `${String(caster)} ${String(count)} ${String(first)},${String(second)}`;
            const trace = answerTopLibrarySelect(beginTrace(asked.state), first, order, [second]);
            const done = trace.state.players[caster];
            expect(done.hand.slice(handBefore.length).sort(), label).toEqual([first, second].sort());
            expect(done.library, label).toEqual(library.slice(count));
            expect(done.graveyard.slice(0, order.length), label).toEqual(order);
            expect(eventsOfType(trace.events, 'libraryCardsRevealed'), label).toEqual([]);
          }
        }
      }
    },
  );

  it.each(seats)(
    'a window of one takes the card and puts nothing else in the graveyard (seat %i)',
    (caster) => {
      const asked = ask(caster, 4, 'graveyard', WINDOW.slice(0, 1), 2);
      const pending = asked.state.pendingTopLibrary;
      if (pending?.kind !== 'select') throw new Error('no selection pending');
      const [only] = pending.cards;
      if (only === undefined) throw new Error('empty window');
      const done = answerTopLibrarySelect(beginTrace(asked.state), only, []).state.players[caster];
      expect(done.hand).toContain(only);
      expect(done.library).toEqual([]);
      expect(done.graveyard).not.toContain(only);
    },
  );
});
