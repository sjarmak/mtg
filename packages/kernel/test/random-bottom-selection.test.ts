import { describe, expect, it } from 'vitest';
import type { Action, ObjectId, ReduceResult } from '@mtg/kernel';
import {
  beginTrace,
  eventsOfType,
  lookupObject,
  pendingDecision,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { answerTopLibrarySelect } from '../src/scry';
import { creature, enchantment, FOREST, lands, sorcery } from './cards';
import { apply, handOidOf } from './helpers';

const COMMUNE = sorcery(
  'Source',
  [
    {
      kind: 'selectFromTopLibrary',
      count: 4,
      filter: { cardTypes: ['enchantment', 'land'] },
      optional: true,
      reveal: true,
      destination: 'hand',
      rest: 'randomBottom',
    },
  ],
  { generic: 1, G: 1 },
);
const LIBRARY = [
  creature('Grizzly Bears', 2, 2),
  enchantment('Pacifism'),
  FOREST,
  creature('Llanowar Elves', 1, 1),
  creature('Serra Angel', 4, 4),
  creature('Hill Giant', 3, 3),
];

function ask(seed: string): ReduceResult {
  let current = scenario({
    seed,
    battlefield: lands(FOREST, 4).map((land) => ({ card: land, controller: 0 as const })),
    hands: [[COMMUNE], []],
    libraries: [LIBRARY, LIBRARY],
  });
  current = apply(current, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(current.state, 0, COMMUNE.name),
    targets: [null],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the random-bottom selection did not reach its selection');
}

function answer(asked: ReduceResult, chosen: ObjectId | null) {
  const decision = pendingDecision(asked.state);
  if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
  const unchosen = decision.cards.filter((oid) => oid !== chosen);
  const action: Action = { type: 'selectFromTopLibrary', player: 0, chosen, rest: unchosen };
  expect(validateAction(asked.state, action)).toBeNull();
  return { done: apply(asked, action), unchosen, decision };
}

describe('a random-bottom selection: the rest goes to the bottom in a random order', () => {
  it('puts the chosen card in hand and every other looked-at card below the untouched tail', () => {
    const asked = ask('commune-1');
    const library = asked.state.players[0].library;
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
    expect(decision.cards).toEqual(library.slice(0, 4));
    const names = decision.eligible.map((oid) => lookupObject(asked.state.objects, oid)?.card.name);
    expect(names).toEqual(['Pacifism', 'Forest']);
    const chosen = decision.eligible[0]!;
    const { done, unchosen } = answer(asked, chosen);
    expect(done.state.players[0].hand).toContain(chosen);
    const after = done.state.players[0].library;
    expect(after.slice(0, 2)).toEqual(library.slice(4));
    expect([...after.slice(2)].sort()).toEqual([...unchosen].sort());
    expect(eventsOfType(done.events, 'libraryCardsRevealed').at(-1)).toMatchObject({ oids: [chosen] });
  });

  it('offers one answer per eligible card and one for none, and refuses a reordered remainder', () => {
    const asked = ask('commune-2');
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
    expect(decision.options).toHaveLength(decision.eligible.length + 1);
    const reordered: Action = {
      type: 'selectFromTopLibrary',
      player: 0,
      chosen: null,
      rest: [...decision.cards].reverse(),
    };
    expect(validateAction(asked.state, reordered)).not.toBeNull();
  });

  it('derives the shuffle from the looked-at cards, so a reordered remainder cannot steer the rng', () => {
    const asked = ask('commune-3');
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
    const canonical = answerTopLibrarySelect(beginTrace(asked.state), null, decision.cards).state;
    const reversed = answerTopLibrarySelect(
      beginTrace(asked.state),
      null,
      [...decision.cards].reverse(),
    ).state;
    expect(reversed.players[0].library).toEqual(canonical.players[0].library);
    expect(reversed.rng).toEqual(canonical.rng);
    expect(canonical.rng).not.toEqual(asked.state.rng);
  });

  it('property: over 60 seeds the bottom is always a permutation, reproducible per seed, and not fixed', () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 60; seed += 1) {
      const first = ask(`prop-${String(seed)}`);
      const second = ask(`prop-${String(seed)}`);
      const decision = pendingDecision(first.state);
      if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
      const chosen = seed % 3 === 0 ? null : decision.eligible[seed % 2]!;
      const one = answer(first, chosen);
      const two = answer(second, chosen);
      const library = one.done.state.players[0].library;
      expect(library, `seed ${String(seed)}`).toEqual(two.done.state.players[0].library);
      expect(library.slice(0, 2)).toEqual(first.state.players[0].library.slice(4));
      expect([...library.slice(2)].sort()).toEqual([...one.unchosen].sort());
      orders.add(library.slice(2).join(','));
    }
    expect(orders.size).toBeGreaterThan(10);
  });
});
