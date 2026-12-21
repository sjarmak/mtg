import { KeywordAbilitySchema } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import {
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  type GameState,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, instant, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const EVOLVE = KeywordAbilitySchema.parse({ kind: 'evolve' });
const BOUNCE = instant('Evolve Response', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }], {});

function maker(name: string, power: number, toughness: number): Card {
  return sorcery(name, [
    {
      kind: 'createToken',
      count: 1,
      token: {
        name: 'Probe Token',
        power,
        toughness,
        colors: ['R'],
        subtypes: ['Soldier'],
        keywords: [],
        abilities: [],
      },
    },
  ]);
}

function evolver(name: string, power: number, toughness: number): Card {
  return creature(name, power, toughness, { keywordAbilities: [EVOLVE] });
}

function counters(state: GameState, oid: ObjectId): number {
  return lookupObject(state.objects, oid)?.counters?.plusOnePlusOne ?? 0;
}

function setup(
  entering: Card,
  caster: PlayerId,
  evolvers: readonly Card[],
  extraHand: readonly Card[] = [],
): ReduceResult {
  return scenario({
    active: caster,
    step: 'precombatMain',
    hands: caster === 0 ? [[entering, ...extraHand], [BOUNCE]] : [[BOUNCE], [entering, ...extraHand]],
    battlefield: [
      ...evolvers.map((card) => ({ card, controller: 0 as PlayerId, summoningSick: false })),
      { card: MOUNTAIN, controller: caster },
      { card: MOUNTAIN, controller: caster },
    ],
  });
}

function castFirst(start: ReduceResult, player: PlayerId): ReduceResult {
  const oid = playerOf(start.state, player).hand[0] ?? '';
  const isCreature = lookupObject(start.state.objects, oid)?.card.kind === 'creature';
  return apply(start, { type: 'castSpell', player, oid, targets: isCreature ? [] : [null] });
}

function passAll(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 20 && current.state.stack.length > 0; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function runWith(entering: Card, evolvers: readonly Card[], caster: PlayerId = 0): ReduceResult {
  return passAll(castFirst(setup(entering, caster, evolvers), caster));
}

describe('Evolve (CR 702.100a)', () => {
  it.each([
    ['greater power only', 3, 2, 1],
    ['greater toughness only', 2, 3, 1],
    ['greater in both', 3, 3, 1],
    ['equal power and toughness', 2, 2, 0],
    ['smaller power and toughness', 1, 1, 0],
    ['greater power, smaller toughness', 3, 1, 1],
    ['smaller power, greater toughness', 1, 3, 1],
  ])('%s', (_label, power, toughness, expected) => {
    const result = runWith(maker('Maker', power, toughness), [evolver('Evolver', 2, 2)]);
    expect(counters(result.state, oidOf(result.state, 'Evolver'))).toBe(expected);
  });

  it("ignores creatures that enter under an opponent's control", () => {
    const result = runWith(maker('Maker', 5, 5), [evolver('Evolver', 2, 2)], 1);
    expect(counters(result.state, oidOf(result.state, 'Evolver'))).toBe(0);
  });

  it('does not trigger off its own entering', () => {
    const start = setup(evolver('Evolver', 2, 2), 0, []);
    const cast = passAll(castFirst(start, 0));
    expect(counters(cast.state, oidOf(cast.state, 'Evolver'))).toBe(0);
  });

  it('gives each evolve creature its own trigger, compared with its own stats', () => {
    const result = runWith(maker('Maker', 3, 3), [evolver('Small', 2, 2), evolver('Large', 4, 4)]);
    expect(counters(result.state, oidOf(result.state, 'Small'))).toBe(1);
    expect(counters(result.state, oidOf(result.state, 'Large'))).toBe(0);
  });

  it('compares against the evolving creature including its counters', () => {
    const start = setup(maker('Maker A', 3, 3), 0, [evolver('Evolver', 2, 2)], [maker('Maker B', 3, 3)]);
    const evolverOid = oidOf(start.state, 'Evolver');
    const first = passAll(castFirst(start, 0));
    expect(counters(first.state, evolverOid)).toBe(1);
    const second = passAll(castFirst(first, 0));
    expect(counters(second.state, evolverOid)).toBe(1);
  });

  it('puts no counter if the evolving creature left the battlefield before the trigger resolved (CR 702.100a)', () => {
    const start = setup(maker('Maker', 5, 5), 0, [evolver('Evolver', 2, 2)], [BOUNCE]);
    const cast = castFirst(start, 0);
    const resolvedSpell = apply(apply(cast, { type: 'passPriority', player: 0 }), {
      type: 'passPriority',
      player: 1,
    });
    const evolverOid = oidOf(resolvedSpell.state, 'Evolver');
    expect(resolvedSpell.state.stack).toHaveLength(1);
    const responder = pendingDecision(resolvedSpell.state)?.player;
    if (responder === undefined) throw new Error('missing priority');
    const bounced = apply(resolvedSpell, {
      type: 'castSpell',
      player: responder,
      oid: handOidOf(resolvedSpell.state, responder, BOUNCE.name),
      targets: [{ kind: 'permanent', oid: evolverOid }],
    });
    const done = passAll(bounced);
    expect(lookupObject(done.state.objects, evolverOid)?.zone).toBe('hand');
    expect(counters(done.state, evolverOid)).toBe(0);
  });
});
