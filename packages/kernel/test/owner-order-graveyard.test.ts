import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import type { ReduceResult } from '@mtg/kernel';
import { beginTrace, pendingDecision, scenario } from '@mtg/kernel';
import { answerTopLibrarySelect } from '../src/scry';
import { creature, enchantment, FOREST, instant, lands } from './cards';
import { apply, handOidOf } from './helpers';

const select = (extra: object) => ({
  kind: 'selectFromTopLibrary',
  count: 5,
  filter: { cardTypes: ['creature', 'enchantment'] },
  optional: true,
  reveal: true,
  revealAll: true,
  destination: 'hand',
  rest: 'graveyard',
  ...extra,
});

const spell = (extra: object) =>
  parseCard({
    kind: 'instant',
    id: 'owner-order-spell',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, G: 1 },
    colors: ['G'],
    effects: [select(extra)],
  } as unknown as CardInput);

const LIBRARY = [
  creature('Grizzly Bears', 2, 2),
  enchantment('Pacifism'),
  instant('Shock', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]),
  creature('Llanowar Elves', 1, 1),
  creature('Serra Angel', 4, 4),
  creature('Hill Giant', 3, 3),
];

function ask(card: ReturnType<typeof spell>): ReduceResult {
  let current = scenario({
    seed: 'owner-order',
    battlefield: lands(FOREST, 3).map((land) => ({ card: land, controller: 0 as const })),
    hands: [[card], []],
    libraries: [LIBRARY, LIBRARY],
  });
  current = apply(current, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(current.state, 0, card.name),
    targets: [null],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the selection never came up');
}

describe('the owner-ordered graveyard rest is marked only on the generic revealed profile', () => {
  it('marks the unflagged reveal-all graveyard selection', () => {
    expect(ask(spell({})).state.pendingTopLibrary?.selectionOwnerOrder).toBe(true);
  });

  it.each([
    [
      'the Grisly Salvage marked bundle',
      { count: 5, filter: { cardTypes: ['creature', 'land'] }, grislySalvageProfile: true },
    ],
    ['an ordered bottom selection', { revealAll: undefined, rest: 'bottom' }],
    ['a random bottom selection', { revealAll: undefined, rest: 'randomBottom' }],
  ])('does not mark %s', (_label, extra) => {
    expect(ask(spell(extra)).state.pendingTopLibrary?.selectionOwnerOrder).toBeUndefined();
  });

  it.each([1, 2, 3, 4, 5, 6])('sends the rest to the graveyard in the owner order for count %i', (count) => {
    const asked = ask(spell({ count }));
    const pending = asked.state.pendingTopLibrary;
    if (pending?.kind !== 'select') throw new Error('no selection pending');
    const rest = pending.cards;
    const reversed = [...rest].reverse();
    const done = answerTopLibrarySelect(beginTrace(asked.state), null, reversed).state;
    expect(done.players[0].graveyard.slice(0, reversed.length)).toEqual(reversed);
    const canonical = answerTopLibrarySelect(beginTrace(asked.state), null, rest).state;
    expect(canonical.players[0].graveyard.slice(0, rest.length)).toEqual(rest);
  });
});
