import { describe, expect, it } from 'vitest';
import {
  beginTrace,
  createRegenerationShield,
  lookupObject,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  type GameState,
} from '@mtg/kernel';
import { creature, PLAINS, sorcery } from './cards';
import { oidOf } from './helpers';

const SWEEP = (noRegenerate: boolean) => [
  {
    kind: 'destroyPermanent' as const,
    scope: 'allPermanents' as const,
    scopeFilter: { cardTypes: ['creature' as const] },
    target: { kind: 'noTarget' as const },
    ...(noRegenerate ? { noRegenerate: true as const } : {}),
  },
];

function run(noRegenerate: boolean): GameState {
  const spell = sorcery(noRegenerate ? 'Wrath Probe' : 'Judgment Probe', SWEEP(noRegenerate), {
    generic: 2,
    W: 2,
  });
  const opened = scenario({
    battlefield: [
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: creature('Shielded Bear', 2, 2), controller: 1 },
      { card: creature('Plain Bear', 2, 2), controller: 1 },
    ],
    hands: [[spell], []],
  });
  const shieldedOid = oidOf(opened.state, 'Shielded Bear');
  const shielded = createRegenerationShield(beginTrace(opened.state), shieldedOid, 1).state;
  const cast = reduce(shielded, {
    type: 'castSpell',
    player: 0,
    oid: playerOf(shielded, 0).hand[0] ?? '',
    targets: [null],
  });
  return reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
}

describe('destroy all creatures with and without "They can\'t be regenerated"', () => {
  it('lets a regeneration shield save a creature from plain Destroy all creatures (CR 701.15a)', () => {
    const after = run(false);
    const bear = oidOf(after, 'Shielded Bear');
    expect(lookupObject(after.objects, bear)?.zone).toBe('battlefield');
  });

  it('destroys a shielded creature when the sweep says it cannot be regenerated', () => {
    const after = run(true);
    const names = playerOf(after, 1).graveyard.map((oid) => lookupObject(after.objects, oid)?.card.name);
    expect(names.sort()).toEqual(['Plain Bear', 'Shielded Bear']);
    expect(after.battlefield.some((oid) => lookupObject(after.objects, oid)?.controller === 1)).toBe(false);
  });
});
