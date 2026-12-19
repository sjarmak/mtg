import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { lookupObject, playerOf, reduce, reduceAll, scenario, type GameState } from '@mtg/kernel';
import { creature, PLAINS, sorcery } from './cards';
import { oidOf } from './helpers';

const OUST = sorcery(
  'Oust Probe',
  [{ kind: 'putOnLibrary', position: 'secondFromTop', target: { kind: 'targetCreature' } }],
  { W: 1 },
);

function run(library: readonly Card[], victim: Card): { state: GameState; victimOid: string } {
  const start = scenario({
    battlefield: [
      { card: PLAINS, controller: 0 },
      { card: victim, controller: 1 },
    ],
    hands: [[OUST], []],
    libraries: [[], library],
  }).state;
  const victimOid = oidOf(start, victim.name);
  const cast = reduce(start, {
    type: 'castSpell',
    player: 0,
    oid: playerOf(start, 0).hand[0] ?? '',
    targets: [{ kind: 'permanent', oid: victimOid }],
  });
  const state = reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
  return { state, victimOid };
}

const names = (state: GameState, oids: readonly string[]) =>
  oids.map((oid) => lookupObject(state.objects, oid)?.card.name);

describe('"Put target creature into its owner\'s library second from the top" (Oust)', () => {
  const A = creature('Card A', 1, 1);
  const B = creature('Card B', 1, 1);
  const C = creature('Card C', 1, 1);
  const VICTIM = creature('Victim', 2, 2);

  it("places the creature under the top card of its owner's library, not the caster's", () => {
    const { state } = run([A, B, C], VICTIM);
    expect(names(state, playerOf(state, 1).library)).toEqual(['Card A', 'Victim', 'Card B', 'Card C']);
    expect(playerOf(state, 0).library).toEqual([]);
  });

  it('with one card in the library, the creature goes beneath it (CR 401.4 has no gap to fill)', () => {
    const { state } = run([A], VICTIM);
    expect(names(state, playerOf(state, 1).library)).toEqual(['Card A', 'Victim']);
  });

  it('with an empty library, the creature is the only card', () => {
    const { state } = run([], VICTIM);
    expect(names(state, playerOf(state, 1).library)).toEqual(['Victim']);
  });
});
