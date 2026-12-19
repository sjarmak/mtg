/**
 * A sacrifice a player chooses can be limited by token status (CR 111.1): Sheoldred's Edict
 * prints "a nontoken creature of their choice" and "a creature token of their choice". The
 * choice stays the opponent's (CR 701.17a); this file pins which permanents they may pick.
 */
import { describe, expect, it } from 'vitest';
import type { ReduceResult, Target } from '@mtg/kernel';
import { eventsOfType, lookupObject, pendingDecision, scenario } from '@mtg/kernel';
import { creature, lands, sorcery, SWAMP } from './cards';
import { apply, handOidOf } from './helpers';

const edict = (name: string, token: 'token' | 'nontoken') =>
  sorcery(
    name,
    [
      {
        kind: 'sacrificePermanent',
        target: { kind: 'noTarget' },
        players: 'eachOpponent',
        filter: { cardTypes: ['creature'], tokenStatus: token },
      },
    ],
    { B: 1 },
  );

const GUARD = creature('Guard', 2, 2);
const SENTRY = creature('Sentry', 1, 3);
const WOLF = creature('Wolf Token', 2, 2);
const FOX = creature('Fox Token', 1, 1);
const MY_TOKEN = creature('Mine Token', 1, 1);

function board(
  spell: ReturnType<typeof edict>,
  theirs: readonly { card: ReturnType<typeof creature>; token: boolean }[],
) {
  return scenario({
    battlefield: [
      ...lands(SWAMP, 2).map((land) => ({ card: land, controller: 0 as const })),
      { card: MY_TOKEN, controller: 0 as const, token: true },
      ...theirs.map(({ card, token }) => ({ card, controller: 1 as const, token })),
    ],
    hands: [[spell], []],
    libraries: [[creature('Deck', 1, 1)], [creature('Their Deck', 1, 1)]],
    seed: 'edict/token-filter',
  });
}

function resolve(start: ReduceResult, name: string): ReduceResult {
  const noTarget: readonly (Target | null)[] = [null];
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, name),
    targets: [...noTarget],
  });
  current = apply(current, { type: 'passPriority', player: 0 });
  return apply(current, { type: 'passPriority', player: 1 });
}

function names(result: ReduceResult, oids: readonly string[]): readonly string[] {
  return oids.map((oid) => lookupObject(result.state.objects, oid)?.card.name ?? '(gone)').sort();
}

describe('a sacrifice limited by token status', () => {
  const theirs = [
    { card: GUARD, token: false },
    { card: SENTRY, token: false },
    { card: WOLF, token: true },
    { card: FOX, token: true },
  ];

  it('offers the opponent only their nontoken creatures for "a nontoken creature"', () => {
    const asked = resolve(board(edict('Nontoken Edict', 'nontoken'), theirs), 'Nontoken Edict');
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'permanentSacrifice') throw new Error('a permanent sacrifice was not pending');
    expect(decision.player).toBe(1);
    expect(names(asked, decision.permanents)).toEqual(['Guard', 'Sentry']);
  });

  it('offers the opponent only their creature tokens for "a creature token", never the caster token', () => {
    const asked = resolve(board(edict('Token Edict', 'token'), theirs), 'Token Edict');
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'permanentSacrifice') throw new Error('a permanent sacrifice was not pending');
    expect(names(asked, decision.permanents)).toEqual(['Fox Token', 'Wolf Token']);
  });

  it('sacrifices nothing, and asks nothing, when the opponent has no matching permanent', () => {
    const resolved = resolve(
      board(edict('Token Edict', 'token'), [{ card: GUARD, token: false }]),
      'Token Edict',
    );
    expect(pendingDecision(resolved.state)?.kind).not.toBe('permanentSacrifice');
    expect(eventsOfType(resolved.events, 'permanentSacrificed')).toEqual([]);
    expect(names(resolved, resolved.state.battlefield)).toContain('Guard');
  });
});
