import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Action, ReduceResult } from '@mtg/kernel';
import { pendingDecision, scenario, validateAction, lookupObject } from '@mtg/kernel';
import { augury } from '../../dsl/test/steam-augury.test';
import { creature, ISLAND, lands, MOUNTAIN } from './cards';
import { apply, handOidOf } from './helpers';

const AUGURY = parseCard(augury());
const LIBRARY = [1, 2, 3, 4, 5, 6].map((n) => creature(`Card ${String(n)}`, n, n));

function cast(): ReduceResult {
  let current = scenario({
    battlefield: [...lands(ISLAND, 2), ...lands(MOUNTAIN, 2)].map((land) => ({
      card: land,
      controller: 0 as const,
    })),
    hands: [[AUGURY], []],
    libraries: [LIBRARY, LIBRARY],
  });
  current = apply(current, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(current.state, 0, 'Steam Augury'),
    targets: [null],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('Steam Augury did not reach its partition');
}

describe('Steam Augury in play', () => {
  it('has its controller separate the revealed top five and an opponent choose the pile that goes to hand', () => {
    const asked = cast();
    const partition = pendingDecision(asked.state);
    if (partition?.kind !== 'topLibraryPartition') throw new Error('expected a partition decision');
    expect(partition.player).toBe(0);
    expect(partition.cards).toHaveLength(5);

    const split = partition.options.find(
      (action): action is Extract<Action, { type: 'separateTopLibraryPiles' }> =>
        action.type === 'separateTopLibraryPiles' && action.first.length === 2 && action.second.length === 3,
    );
    if (split === undefined) throw new Error('no 2/3 split offered');
    const choosing = apply(asked, split);
    const pile = pendingDecision(choosing.state);
    expect(pile?.kind).toBe('topLibraryPile');
    expect(pile?.player).toBe(1);
    expect(
      validateAction(choosing.state, { type: 'chooseTopLibraryPile', player: 0, pile: 0 }),
    ).not.toBeNull();

    const done = apply(choosing, { type: 'chooseTopLibraryPile', player: 1, pile: 0 });
    for (const oid of split.first) {
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('hand');
      expect(lookupObject(done.state.objects, oid)?.owner).toBe(0);
    }
    for (const oid of split.second) expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
    expect(done.state.players[0].library).toHaveLength(1);
  });

  it('rejects the controller answering the pile choice and the opponent answering the split', () => {
    const asked = cast();
    const partition = pendingDecision(asked.state);
    if (partition?.kind !== 'topLibraryPartition') throw new Error('expected a partition decision');
    const [a, b, c, d, e] = partition.cards;
    expect(
      validateAction(asked.state, {
        type: 'separateTopLibraryPiles',
        player: 1,
        first: [a!, b!],
        second: [c!, d!, e!],
      }),
    ).not.toBeNull();
  });
});
