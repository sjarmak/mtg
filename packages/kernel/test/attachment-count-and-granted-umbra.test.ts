import { parseCard, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, instant, lands, PLAINS } from './cards';
import { apply } from './helpers';

function aura(name: string, modifications: readonly Record<string, unknown>[]): Card {
  return parseCard({
    kind: 'enchantment',
    id: `gu-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { W: 1 },
    colors: ['W'],
    subtypes: ['Aura'],
    aura: { enchant: 'creature', modifications },
  } as never);
}

function creatureWith(name: string, power: number, toughness: number, abilities: unknown[]): Card {
  return parseCard({
    kind: 'creature',
    id: `gu-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { W: 1 },
    colors: ['W'],
    subtypes: ['Human'],
    power,
    toughness,
    abilities,
  } as never);
}

const PER_AURA = creatureWith('Aura Collector', 1, 1, [
  {
    kind: 'static',
    scope: 'self',
    subtype: null,
    printedSubjectReference: 'thisCreature',
    modification: {
      kind: 'statBonusPer',
      power: 2,
      toughness: 2,
      each: { kind: 'sourceAttachments', attachment: 'Aura' },
    },
  },
]);
const GRANTER = creatureWith('Armor Granter', 1, 1, [
  { kind: 'staticGameRule', rule: 'aurasOnControlledPermanentsHaveUmbraArmor' },
]);
const BEAR = creature('Runeclaw Bear', 2, 2);
const IDLE_ONE = aura('Idle Cloak', [{ kind: 'doesNotUntap' }]);
const IDLE_TWO = aura('Idle Veil', [{ kind: 'doesNotUntap' }]);
const SMITE = instant('Smite', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }]);
const SLAM = instant('Slam', [{ kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } }]);

function named(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name} on the battlefield`);
  return oid;
}

function inGraveyard(state: GameState, name: string): boolean {
  return [0, 1].some((seat) =>
    state.players[seat as 0 | 1].graveyard.some(
      (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
    ),
  );
}

function settle(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function setup(hand: readonly Card[], battlefield: readonly { card: Card; controller: 0 | 1 }[]) {
  return scenario({
    battlefield: [
      ...battlefield,
      ...lands(PLAINS, 6).map((card) => ({ card, controller: 0 as const })),
      ...lands(PLAINS, 4).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...hand], []],
  });
}

function cast(start: ReduceResult, card: Card, target: ObjectId): ReduceResult {
  const oid = start.state.players[0].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.id === card.id,
  );
  if (oid === undefined) throw new Error(`no ${card.name} in hand`);
  return settle(
    apply(start, { type: 'castSpell', player: 0, oid, targets: [{ kind: 'permanent', oid: target }] }),
  );
}

describe('a bonus for each Aura attached to the creature (Kor Spiritdancer)', () => {
  it('adds +2/+2 per attached Aura and ignores an Aura attached to another creature', () => {
    const start = setup(
      [IDLE_ONE, IDLE_TWO],
      [
        { card: PER_AURA, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    );
    const collector = named(start.state, 'Aura Collector');
    const bear = named(start.state, 'Runeclaw Bear');
    expect([powerOf(start.state, collector), toughnessOf(start.state, collector)]).toEqual([1, 1]);

    const one = cast(start, IDLE_ONE, collector);
    expect([powerOf(one.state, collector), toughnessOf(one.state, collector)]).toEqual([3, 3]);

    const elsewhere = cast(one, IDLE_TWO, bear);
    expect([powerOf(elsewhere.state, collector), toughnessOf(elsewhere.state, collector)]).toEqual([3, 3]);
    expect(characteristicsOf(elsewhere.state, bear)).toMatchObject({ power: 2, toughness: 2 });
  });

  it('counts two Auras as +4/+4', () => {
    const start = setup([IDLE_ONE, IDLE_TWO], [{ card: PER_AURA, controller: 0 }]);
    const collector = named(start.state, 'Aura Collector');
    const two = cast(cast(start, IDLE_ONE, collector), IDLE_TWO, collector);
    expect([powerOf(two.state, collector), toughnessOf(two.state, collector)]).toEqual([5, 5]);
  });
});

describe('Auras attached to permanents you control have umbra armor', () => {
  it('saves a creature carrying an ordinary Aura from destroy, destroying the Aura instead (CR 702.89a)', () => {
    const start = setup(
      [IDLE_ONE, SMITE],
      [
        { card: GRANTER, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const armored = cast(start, IDLE_ONE, bear);
    const hit = cast(armored, SMITE, bear);
    expect(hit.state.battlefield).toContain(bear);
    expect(inGraveyard(hit.state, 'Idle Cloak')).toBe(true);
    expect(inGraveyard(hit.state, 'Runeclaw Bear')).toBe(false);
  });

  it('turns lethal damage into a destroyed Aura and removes the damage', () => {
    const start = setup(
      [IDLE_ONE, SLAM],
      [
        { card: GRANTER, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const hit = cast(cast(start, IDLE_ONE, bear), SLAM, bear);
    expect(hit.state.battlefield).toContain(bear);
    expect(lookupObject(hit.state.objects, bear)?.damage).toBe(0);
    expect(inGraveyard(hit.state, 'Idle Cloak')).toBe(true);
  });

  it('does nothing for a creature without the Aura, or when its controller is not the granter', () => {
    const bare = setup(
      [SMITE],
      [
        { card: GRANTER, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    );
    expect(inGraveyard(cast(bare, SMITE, named(bare.state, 'Runeclaw Bear')).state, 'Runeclaw Bear')).toBe(
      true,
    );

    const theirs = setup(
      [IDLE_ONE, SMITE],
      [
        { card: GRANTER, controller: 1 },
        { card: BEAR, controller: 0 },
      ],
    );
    const bear = named(theirs.state, 'Runeclaw Bear');
    const dead = cast(cast(theirs, IDLE_ONE, bear), SMITE, bear);
    expect(inGraveyard(dead.state, 'Runeclaw Bear')).toBe(true);
  });

  it('stops once the granting creature leaves the battlefield', () => {
    const start = setup(
      [IDLE_ONE, SMITE, SMITE],
      [
        { card: GRANTER, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const granter = named(start.state, 'Armor Granter');
    const first = cast(cast(start, IDLE_ONE, bear), SMITE, granter);
    expect(inGraveyard(first.state, 'Armor Granter')).toBe(true);
    const second = cast(first, SMITE, bear);
    expect(inGraveyard(second.state, 'Runeclaw Bear')).toBe(true);
  });
});
