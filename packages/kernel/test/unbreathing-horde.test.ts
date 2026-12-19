/**
 * Unbreathing Horde (ISD 105): "This creature enters with a +1/+1 counter on it for each
 * other Zombie you control and each Zombie card in your graveyard. If this creature would
 * be dealt damage, prevent that damage and remove a +1/+1 counter from it."
 *
 * Rulings (2011-09-22): the counters are counted as it enters, and entering from the
 * graveyard counts itself; one counter is removed however much damage is prevented, and
 * the damage is prevented with no counters left.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import type { DamageInstance, GameState, Trace } from '@mtg/kernel';
import {
  applyDamage,
  beginTrace,
  counterCount,
  eventsOfType,
  lookupObject,
  moveObject,
  scenario,
} from '@mtg/kernel';
import { creature } from './cards';
import { handOidOf, oidOf } from './helpers';

const HORDE = parseCard({
  kind: 'creature',
  id: 'isd-105-unbreathing-horde',
  name: 'Unbreathing Horde',
  rarity: 'rare',
  set: { code: 'ISD', collectorNumber: 105 },
  manaCost: { generic: 2, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 0,
  toughness: 0,
  entryReplacement: {
    kind: 'entersWithCounters',
    counter: 'plusOnePlusOne',
    count: { kind: 'otherSubtypeControlledAndInGraveyard', subtype: 'Zombie' },
  },
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      modification: {
        kind: 'preventDamageToSelfAndRemoveCounters',
        counter: 'plusOnePlusOne',
        removeOne: true,
      },
    },
  ],
});

const ZOMBIE_A = creature('Horde Zombie A', 2, 2, { subtypes: ['Zombie'] });
const ZOMBIE_B = creature('Horde Zombie B', 2, 2, { subtypes: ['Zombie'] });
const GRAVE_ZOMBIE = creature('Buried Zombie', 2, 2, { subtypes: ['Zombie'] });
const GRAVE_ZOMBIE_2 = creature('Buried Zombie Two', 2, 2, { subtypes: ['Zombie'] });
const HUMAN = creature('Horde Human', 2, 2, { subtypes: ['Human'] });
const GRAVE_HUMAN = creature('Buried Human', 2, 2, { subtypes: ['Human'] });
const SHIFTER = creature('Horde Shifter', 1, 1, {
  subtypes: ['Shapeshifter'],
  keywordAbilities: [{ kind: 'changeling' }],
});
const SOURCE = creature('Horde Damage Source', 2, 2);

function counters(state: GameState, oid: string): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, 'plusOnePlusOne');
}

function enterFromHand(opts: {
  readonly mine?: readonly Card[];
  readonly theirs?: readonly Card[];
  readonly myGraveyard?: readonly Card[];
  readonly theirGraveyard?: readonly Card[];
}): { readonly trace: Trace; readonly horde: string } {
  const start = scenario({
    battlefield: [
      ...(opts.mine ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(opts.theirs ?? []).map((card) => ({ card, controller: 1 as const })),
      { card: SOURCE, controller: 1 as const },
    ],
    hands: [[HORDE], []],
    graveyards: [opts.myGraveyard ?? [], opts.theirGraveyard ?? []],
  });
  const horde = handOidOf(start.state, 0, HORDE.name);
  return { trace: moveObject(beginTrace(start.state), horde, 'battlefield'), horde };
}

function damage(source: string, target: string, amount: number, preventable = true): DamageInstance {
  return {
    sourceOid: source,
    controller: 1,
    recipient: { kind: 'permanent', oid: target },
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable,
  };
}

describe('Unbreathing Horde entry', () => {
  it('counts other Zombies it controls plus Zombie cards in its controller graveyard', () => {
    const { trace, horde } = enterFromHand({
      mine: [ZOMBIE_A, ZOMBIE_B],
      myGraveyard: [GRAVE_ZOMBIE],
    });
    expect(counters(trace.state, horde)).toBe(3);
  });

  it('ignores non-Zombies, opponent Zombies and the opponent graveyard', () => {
    const { trace, horde } = enterFromHand({
      mine: [ZOMBIE_A, HUMAN],
      theirs: [ZOMBIE_B],
      myGraveyard: [GRAVE_HUMAN],
      theirGraveyard: [GRAVE_ZOMBIE, GRAVE_ZOMBIE_2],
    });
    expect(counters(trace.state, horde)).toBe(1);
  });

  it('counts a changeling on the battlefield and in the graveyard as a Zombie (CR 702.73a)', () => {
    const { trace, horde } = enterFromHand({ mine: [SHIFTER], myGraveyard: [SHIFTER] });
    expect(counters(trace.state, horde)).toBe(2);
  });

  it('counts nothing for Zombies only the opponent controls, on the battlefield or in the graveyard', () => {
    const { trace, horde } = enterFromHand({
      theirs: [ZOMBIE_A, ZOMBIE_B],
      theirGraveyard: [GRAVE_ZOMBIE],
    });
    expect(counters(trace.state, horde)).toBe(0);
  });

  it('enters with no counters when there is nothing to count', () => {
    const { trace, horde } = enterFromHand({ mine: [HUMAN], myGraveyard: [GRAVE_HUMAN] });
    expect(counters(trace.state, horde)).toBe(0);
  });

  it('counts itself as a graveyard Zombie when it enters from the graveyard', () => {
    const start = scenario({
      battlefield: [{ card: ZOMBIE_A, controller: 0 }],
      graveyards: [[HORDE, GRAVE_ZOMBIE], []],
    });
    const horde = start.state.players[0].graveyard.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === HORDE.name,
    )!;
    const entered = moveObject(beginTrace(start.state), horde, 'battlefield');
    // ZOMBIE_A on the battlefield + the Zombie card in the graveyard + the Horde itself.
    expect(counters(entered.state, horde)).toBe(3);
  });
});

describe('Unbreathing Horde damage prevention', () => {
  it('prevents all of the damage and removes exactly one counter however much was prevented', () => {
    const { trace, horde } = enterFromHand({ mine: [ZOMBIE_A, ZOMBIE_B], myGraveyard: [GRAVE_ZOMBIE] });
    const source = oidOf(trace.state, SOURCE.name);
    const dealt = applyDamage(trace, [damage(source, horde, 5)]);

    expect(lookupObject(dealt.state.objects, horde)?.damage).toBe(0);
    expect(counters(dealt.state, horde)).toBe(2);
    expect(eventsOfType(dealt.events, 'damagePrevented').map((event) => event.amount)).toEqual([5]);
    expect(eventsOfType(dealt.events, 'counterRemoved')).toEqual([
      { type: 'counterRemoved', oid: horde, counter: 'plusOnePlusOne', count: 1 },
    ]);
  });

  it('still prevents the damage, and removes nothing, with no counters', () => {
    const { trace, horde } = enterFromHand({});
    const source = oidOf(trace.state, SOURCE.name);
    const dealt = applyDamage(trace, [damage(source, horde, 3)]);

    expect(lookupObject(dealt.state.objects, horde)?.damage).toBe(0);
    expect(eventsOfType(dealt.events, 'damagePrevented').map((event) => event.amount)).toEqual([3]);
    expect(eventsOfType(dealt.events, 'counterRemoved')).toEqual([]);
  });

  it('removes one counter, and the damage is dealt, when the damage cannot be prevented', () => {
    const { trace, horde } = enterFromHand({ mine: [ZOMBIE_A, ZOMBIE_B] });
    const source = oidOf(trace.state, SOURCE.name);
    const dealt = applyDamage(trace, [damage(source, horde, 4, false)]);

    expect(lookupObject(dealt.state.objects, horde)?.damage).toBe(4);
    expect(counters(dealt.state, horde)).toBe(1);
    expect(eventsOfType(dealt.events, 'damagePrevented')).toEqual([]);
  });

  it('removes one counter, not one per point, from unpreventable damage of several points', () => {
    const { trace, horde } = enterFromHand({ mine: [ZOMBIE_A, ZOMBIE_B, GRAVE_ZOMBIE] });
    const source = oidOf(trace.state, SOURCE.name);
    const dealt = applyDamage(trace, [damage(source, horde, 6, false)]);
    expect(counters(dealt.state, horde)).toBe(2);
    expect(eventsOfType(dealt.events, 'counterRemoved')).toEqual([
      { type: 'counterRemoved', oid: horde, counter: 'plusOnePlusOne', count: 1 },
    ]);
  });

  it('removes one counter per damage event, not per point', () => {
    const { trace, horde } = enterFromHand({ mine: [ZOMBIE_A, ZOMBIE_B] });
    const source = oidOf(trace.state, SOURCE.name);
    const once = applyDamage(trace, [damage(source, horde, 1)]);
    const twice = applyDamage(once, [damage(source, horde, 1)]);
    expect(counters(once.state, horde)).toBe(1);
    expect(counters(twice.state, horde)).toBe(0);
  });
});
