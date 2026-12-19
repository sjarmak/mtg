import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import type { Action, ObjectId, ReduceResult } from '@mtg/kernel';
import { eventsOfType, lookupObject, pendingDecision, scenario, validateAction } from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { apply, handOidOf } from './helpers';

function watcher(count: number): Card {
  return creature(`Skemfar Seven ${String(count)}`, 3, 2, {
    subtypes: ['Elf', 'Warrior'],
    cost: { generic: 1, G: 1 },
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'selectFromTopLibrary',
            count,
            filter: { anyOf: ['Elf', 'Warrior', 'Tyvar'].map((subtype) => ({ subtypes: [subtype] })) },
            optional: true,
            reveal: true,
            destination: 'hand',
            rest: 'randomBottom',
          },
        ],
      },
    ],
  });
}

const LIBRARY: readonly Card[] = [
  creature('Plain Bear', 2, 2, { subtypes: ['Bear'] }),
  creature('Wood Elf', 1, 1, { subtypes: ['Elf'] }),
  creature('Pit Fighter', 2, 2, { subtypes: ['Human', 'Warrior'] }),
  creature('Plain Giant', 3, 3, { subtypes: ['Giant'] }),
  creature('Plain Angel', 4, 4, { subtypes: ['Angel'] }),
  creature('Plain Drake', 2, 2, { subtypes: ['Drake'] }),
  creature('Late Elf', 1, 1, { subtypes: ['Elf'] }),
  creature('Tail One', 1, 1, { subtypes: ['Bear'] }),
  creature('Tail Two', 1, 1, { subtypes: ['Bear'] }),
];

function ask(count: number, seed: string, seat: 0 | 1 = 0): ReduceResult {
  const card = watcher(count);
  let current = scenario({
    seed,
    active: seat,
    battlefield: lands(FOREST, 3).map((land) => ({ card: land, controller: seat })),
    hands: seat === 0 ? [[card], []] : [[], [card]],
    libraries: [LIBRARY, LIBRARY],
  });
  current = apply(current, {
    type: 'castSpell',
    player: seat,
    oid: handOidOf(current.state, seat, card.name),
    targets: [],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('no selection reached');
}

function selection(asked: ReduceResult) {
  const decision = pendingDecision(asked.state);
  if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
  return decision;
}

function choose(asked: ReduceResult, chosen: ObjectId | null, seat: 0 | 1 = 0): ReduceResult {
  const decision = selection(asked);
  const action: Action = {
    type: 'selectFromTopLibrary',
    player: seat,
    chosen,
    rest: decision.cards.filter((oid) => oid !== chosen),
  };
  expect(validateAction(asked.state, action)).toBeNull();
  return apply(asked, action);
}

const names = (asked: ReduceResult, oids: readonly ObjectId[]) =>
  oids.map((oid) => lookupObject(asked.state.objects, oid)?.card.name);

describe('a seven-card subtype-union selection', () => {
  it.each([0, 1] as const)(
    'seat %i sees exactly seven cards and one answer per eligible card plus decline',
    (seat) => {
      const asked = ask(7, `seven-${String(seat)}`, seat);
      const decision = selection(asked);
      expect(decision.cards).toEqual(asked.state.players[seat].library.slice(0, 7));
      expect(names(asked, decision.eligible)).toEqual(['Wood Elf', 'Pit Fighter', 'Late Elf']);
      expect(decision.options).toHaveLength(4);
    },
  );

  it('a top-five window excludes the sixth and seventh card', () => {
    const asked = ask(5, 'five-window');
    expect(names(asked, selection(asked).eligible)).toEqual(['Wood Elf', 'Pit Fighter']);
  });

  it('puts the chosen seventh-card elf into hand, reveals it, and bottoms the other six at random below the tail', () => {
    const asked = ask(7, 'seven-take');
    const library = asked.state.players[0].library;
    const late = selection(asked).eligible[2]!;
    const unchosen = library.slice(0, 7).filter((oid) => oid !== late);
    const done = choose(asked, late);
    expect(done.state.players[0].hand).toContain(late);
    expect(eventsOfType(done.events, 'libraryCardsRevealed').at(-1)).toMatchObject({ oids: [late] });
    const after = done.state.players[0].library;
    expect(after.slice(0, 2)).toEqual(library.slice(7));
    expect([...after.slice(2)].sort()).toEqual([...unchosen].sort());
  });

  it('declining reveals nothing and bottoms all seven', () => {
    const asked = ask(7, 'seven-decline');
    const library = asked.state.players[0].library;
    const done = choose(asked, null);
    expect(eventsOfType(done.events, 'libraryCardsRevealed')).toHaveLength(0);
    expect([...done.state.players[0].library.slice(2)].sort()).toEqual([...library.slice(0, 7)].sort());
  });

  it('refuses a non-matching pick and a player-ordered remainder', () => {
    const asked = ask(7, 'seven-refuse');
    const decision = selection(asked);
    const bear = decision.cards[0]!;
    expect(
      validateAction(asked.state, {
        type: 'selectFromTopLibrary',
        player: 0,
        chosen: bear,
        rest: decision.cards.filter((oid) => oid !== bear),
      }),
    ).not.toBeNull();
    expect(
      validateAction(asked.state, {
        type: 'selectFromTopLibrary',
        player: 0,
        chosen: null,
        rest: [...decision.cards].reverse(),
      }),
    ).not.toBeNull();
  });

  it('property: over 40 seeds the bottom is a reproducible permutation of the unchosen seven', () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 40; seed += 1) {
      const first = ask(7, `s7-${String(seed)}`);
      const second = ask(7, `s7-${String(seed)}`);
      const eligible = selection(first).eligible;
      const chosen = seed % 4 === 0 ? null : eligible[seed % 3]!;
      const one = choose(first, chosen);
      const two = choose(second, chosen);
      const bottom = one.state.players[0].library.slice(2);
      expect(bottom).toEqual(two.state.players[0].library.slice(2));
      expect([...bottom].sort()).toEqual(
        selection(first)
          .cards.filter((oid) => oid !== chosen)
          .sort(),
      );
      orders.add(bottom.join(','));
    }
    expect(orders.size).toBeGreaterThan(10);
  });
});
