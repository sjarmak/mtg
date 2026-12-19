import { describe, expect, it } from 'vitest';
import { eligibleBlockers, lookupObject, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { creature, instant, MOUNTAIN, PLAINS } from './cards';
import { oidOf } from './helpers';

const PANIC = instant(
  'Panic Probe',
  [{ kind: 'cantBlockThisTurn', target: { kind: 'targetCreature', count: 3 } }],
  { R: 1 },
);

const REGEN = instant('Regen Probe', [{ kind: 'regeneratePermanent', target: { kind: 'targetCreature' } }], {
  W: 1,
});

const KILL = instant('Kill Probe', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
});

const pass = [
  { type: 'passPriority', player: 0 },
  { type: 'passPriority', player: 1 },
] as const;

describe('up to three target creatures can not block (Panic Attack)', () => {
  it('stops exactly the chosen creatures from blocking', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: creature('Chosen A', 2, 2), controller: 1 },
        { card: creature('Chosen B', 2, 2), controller: 1 },
        { card: creature('Left Alone', 2, 2), controller: 1 },
      ],
      hands: [[PANIC], []],
    });
    const a = oidOf(start.state, 'Chosen A');
    const b = oidOf(start.state, 'Chosen B');
    const free = oidOf(start.state, 'Left Alone');
    expect(eligibleBlockers(start.state).filter((oid) => [a, b, free].includes(oid))).toHaveLength(3);
    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: playerOf(start.state, 0).hand[0] ?? '',
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: a },
          { kind: 'permanent', oid: b },
        ],
      },
    });
    const done = reduceAll(cast.state, [...pass]).state;
    const blockers = eligibleBlockers(done);
    expect(blockers).not.toContain(a);
    expect(blockers).not.toContain(b);
    expect(blockers).toContain(free);
  });
});

describe('Regenerate target creature', () => {
  it('saves a chosen creature from a later destroy', () => {
    const start = scenario({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: creature('Shielded', 2, 2), controller: 0 },
      ],
      hands: [[REGEN, KILL], []],
    });
    const target = oidOf(start.state, 'Shielded');
    const hand = playerOf(start.state, 0).hand;
    const regen =
      hand.find((oid) => lookupObject(start.state.objects, oid)?.card.name === 'Regen Probe') ?? '';
    const kill = hand.find((oid) => lookupObject(start.state.objects, oid)?.card.name === 'Kill Probe') ?? '';
    const shielded = reduceAll(
      reduce(start.state, {
        type: 'castSpell',
        player: 0,
        oid: regen,
        targets: [{ kind: 'permanent', oid: target }],
      }).state,
      [...pass],
    ).state;
    const killed = reduceAll(
      reduce(shielded, {
        type: 'castSpell',
        player: 0,
        oid: kill,
        targets: [{ kind: 'permanent', oid: target }],
      }).state,
      [...pass],
    ).state;
    expect(lookupObject(killed.objects, target)?.zone).toBe('battlefield');
    expect(lookupObject(killed.objects, target)?.tapped).toBe(true);
  });
});
