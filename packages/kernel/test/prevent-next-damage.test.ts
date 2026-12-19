import { describe, expect, it } from 'vitest';
import { advanceToStep, lookupObject, playerOf, scenario, type ReduceResult } from '@mtg/kernel';
import { creature, instant, lands, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SHIELD = instant(
  'Small Ward',
  [{ kind: 'preventNextDamage', amount: 3, target: { kind: 'noTarget' } }],
  { generic: 1 },
);
const BOLT = sorcery('Test Bolt', [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetPlayer' } }], {
  generic: 1,
});

function cast(start: ReduceResult, name: string, target: { kind: 'player'; player: 0 | 1 } | null) {
  const oid = handOidOf(start.state, 0, name);
  const cast = apply(start, { type: 'castSpell', player: 0, oid, targets: [target] });
  return apply(apply(cast, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

describe('prevent the next N damage', () => {
  it('absorbs exactly N across several damage events (CR 615.7)', () => {
    const start = scenario({
      battlefield: lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
      hands: [[SHIELD, BOLT, BOLT], []],
    });
    const shielded = cast(start, SHIELD.name, null);
    const first = cast(shielded, BOLT.name, { kind: 'player', player: 0 });
    expect(playerOf(first.state, 0).life).toBe(20);
    const second = cast(first, BOLT.name, { kind: 'player', player: 0 });
    expect(playerOf(second.state, 0).life).toBe(19);
  });

  it('does not shield the opponent', () => {
    const start = scenario({
      battlefield: lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
      hands: [[SHIELD, BOLT], []],
    });
    const hit = cast(cast(start, SHIELD.name, null), BOLT.name, { kind: 'player', player: 1 });
    expect(playerOf(hit.state, 1).life).toBe(18);
  });
});

const CREATURE_SHIELD = instant(
  'Creature Ward',
  [{ kind: 'preventNextDamage', amount: 3, target: { kind: 'targetCreature' } }],
  { generic: 1 },
);
const CREATURE_BOLT = sorcery(
  'Creature Bolt',
  [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
  { generic: 1 },
);

function castAt(start: ReduceResult, name: string, oid: string) {
  const spell = handOidOf(start.state, 0, name);
  const cast = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: spell,
    targets: [{ kind: 'permanent', oid }],
  });
  return apply(apply(cast, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

function zoneOf(result: ReduceResult, oid: string) {
  return lookupObject(result.state.objects, oid)?.zone;
}

function creatureBoard() {
  return scenario({
    battlefield: [
      { card: creature('Warded Bear', 2, 2), controller: 0 },
      ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
    ],
    hands: [[CREATURE_SHIELD, CREATURE_BOLT], []],
  });
}

describe('prevent the next N damage to a creature', () => {
  it('lets a targeted creature survive lethal damage, and dies without the shield', () => {
    const bare = creatureBoard();
    const bearOid = oidOf(bare.state, 'Warded Bear');
    expect(zoneOf(castAt(bare, CREATURE_BOLT.name, bearOid), bearOid)).toBe('graveyard');

    const shielded = castAt(bare, CREATURE_SHIELD.name, bearOid);
    const hit = castAt(shielded, CREATURE_BOLT.name, bearOid);
    expect(zoneOf(hit, bearOid)).toBe('battlefield');
    expect(lookupObject(hit.state.objects, bearOid)?.damage ?? 0).toBe(0);
  });

  it('protects only the chosen creature', () => {
    const start = scenario({
      battlefield: [
        { card: creature('Warded Bear', 2, 2), controller: 0 },
        { card: creature('Bare Wolf', 2, 2), controller: 0 },
        ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[CREATURE_SHIELD, CREATURE_BOLT], []],
    });
    const bear = oidOf(start.state, 'Warded Bear');
    const wolf = oidOf(start.state, 'Bare Wolf');
    const shielded = castAt(start, CREATURE_SHIELD.name, bear);
    expect(zoneOf(castAt(shielded, CREATURE_BOLT.name, wolf), wolf)).toBe('graveyard');
  });

  it('shields the source itself when the target is selfCreature', () => {
    const bulwark = creature('Reinforced Bulwark', 0, 2, {
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'preventNextDamage', amount: 2, target: { kind: 'selfCreature' } }],
        },
      ],
    });
    const start = scenario({
      battlefield: [
        { card: bulwark, controller: 0 },
        ...lands(MOUNTAIN, 1).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[CREATURE_BOLT], []],
    });
    const oid = oidOf(start.state, 'Reinforced Bulwark');
    const activated = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    const settled = apply(apply(activated, { type: 'passPriority', player: 0 }), {
      type: 'passPriority',
      player: 1,
    });
    expect(zoneOf(castAt(settled, CREATURE_BOLT.name, oid), oid)).toBe('battlefield');
  });

  it('ends with the turn', () => {
    const start = scenario({
      battlefield: [
        { card: creature('Warded Bear', 2, 2), controller: 0, summoningSick: true },
        ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[CREATURE_SHIELD, CREATURE_BOLT], []],
    });
    const bearOid = oidOf(start.state, 'Warded Bear');
    const shielded = castAt(start, CREATURE_SHIELD.name, bearOid);
    const shields = (r: ReduceResult) =>
      r.state.replacements.filter((effect) => effect.modification.kind === 'preventDamage');
    expect(shields(shielded)).toHaveLength(1);
    expect(shields(advanceToStep(shielded, 'upkeep'))).toHaveLength(0);
  });
});
