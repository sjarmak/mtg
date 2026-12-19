import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import { counterCount, lookupObject, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, instant } from './cards';
import { apply, handOidOf } from './helpers';

const BLOODLORD = parseCard({
  kind: 'creature',
  id: 'tst-bloodlord',
  name: 'Test Bloodlord',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 90 },
  manaCost: { generic: 1 },
  colors: [],
  subtypes: ['Vampire'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'youCastSpell',
      effects: [],
      castCreatureSpellGainsBloodthirst: { subtype: 'Vampire', count: 3 },
    },
  ],
} as unknown as CardInput);

function vampire(name: string, bloodthirst = 0): Card {
  return parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 91 + name.length },
    manaCost: { generic: 1 },
    colors: [],
    subtypes: ['Vampire'],
    power: 1,
    toughness: 1,
    ...(bloodthirst === 0
      ? {}
      : {
          entryReplacement: {
            kind: 'entersWithCounters',
            counter: 'plusOnePlusOne',
            count: bloodthirst,
            onlyIfOpponentDealtDamageThisTurn: true,
          },
        }),
  } as unknown as CardInput);
}

const BURN = instant('Spark', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }]);
const SEATS = [0, 1] as const;

function resolveAll(current: ReduceResult): ReduceResult {
  let result = current;
  for (let guard = 0; guard < 10 && result.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(result.state);
    if (decision?.kind !== 'priority') throw new Error('expected a response window');
    result = apply(result, { type: 'passPriority', player: decision.player });
  }
  return result;
}

function cast(
  current: ReduceResult,
  player: 0 | 1,
  name: string,
  targets: readonly { kind: 'player'; player: 0 | 1 }[] = [],
): ReduceResult {
  const land = current.state.battlefield.find((oid) => {
    const object = lookupObject(current.state.objects, oid);
    return object?.controller === player && object.card.kind === 'land' && !object.tapped;
  });
  if (land === undefined) throw new Error('no untapped land');
  const paid = apply(current, { type: 'activateManaAbility', player, oid: land, color: 'G' });
  return resolveAll(
    apply(paid, { type: 'castSpell', player, oid: handOidOf(paid.state, player, name), targets }),
  );
}

function setup(player: 0 | 1, hand: readonly Card[], lords = 1) {
  const lordCards = Array.from({ length: lords }, () => ({ card: BLOODLORD, controller: player }));
  return scenario({
    active: player,
    battlefield: [...lordCards, { card: FOREST, controller: player }, { card: FOREST, controller: player }],
    hands: player === 0 ? [hand, []] : [[], hand],
  });
}

function counters(current: ReduceResult, name: string): number {
  const oid = current.state.battlefield.find(
    (candidate) => lookupObject(current.state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} did not enter`);
  return counterCount(lookupObject(current.state.objects, oid)!.counters, 'plusOnePlusOne');
}

describe('a creature spell gaining bloodthirst on cast (CR 702.54c)', () => {
  it.each(SEATS)('adds its count when an opponent was dealt damage first (seat %i)', (player) => {
    const target = vampire('Pale Vampire');
    const burned = cast(setup(player, [BURN, target]), player, BURN.name, [
      { kind: 'player', player: player === 0 ? 1 : 0 },
    ]);
    expect(counters(cast(burned, player, target.name), target.name)).toBe(3);
  });

  it.each(SEATS)('adds nothing when no opponent was dealt damage (seat %i)', (player) => {
    const target = vampire('Pale Vampire');
    expect(counters(cast(setup(player, [target]), player, target.name), target.name)).toBe(0);
  });

  it.each(SEATS)('adds to the spell own printed bloodthirst (seat %i)', (player) => {
    const target = vampire('Thirsty Vampire', 1);
    const burned = cast(setup(player, [BURN, target]), player, BURN.name, [
      { kind: 'player', player: player === 0 ? 1 : 0 },
    ]);
    expect(counters(cast(burned, player, target.name), target.name)).toBe(4);
  });

  it('stacks across two sources', () => {
    const target = vampire('Pale Vampire');
    const burned = cast(setup(0, [BURN, target], 2), 0, BURN.name, [{ kind: 'player', player: 1 }]);
    expect(counters(cast(burned, 0, target.name), target.name)).toBe(6);
  });

  it('ignores a creature spell of another subtype', () => {
    const target = creature('Plain Bear', 2, 2, { subtypes: ['Bear'] });
    const burned = cast(setup(0, [BURN, target]), 0, BURN.name, [{ kind: 'player', player: 1 }]);
    expect(counters(cast(burned, 0, target.name), target.name)).toBe(0);
  });

  it('does not carry the grant into a later cast of the same card', () => {
    const target = vampire('Pale Vampire');
    const burned = cast(setup(0, [BURN, target], 1), 0, BURN.name, [{ kind: 'player', player: 1 }]);
    const entered = cast(burned, 0, target.name);
    const oid = entered.state.battlefield.find(
      (candidate) => lookupObject(entered.state.objects, candidate)?.card.name === target.name,
    )!;
    expect(lookupObject(entered.state.objects, oid)).not.toHaveProperty('gainedBloodthirst');
  });
});
