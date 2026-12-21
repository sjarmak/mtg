import { describe, expect, it } from 'vitest';
import type { TokenSpec } from '@mtg/dsl';
import type { ReduceResult } from '@mtg/kernel';
import { lookupObject, opponentOf, pendingDecision, scenario } from '@mtg/kernel';
import { creature, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const SOLDIER: TokenSpec = {
  name: 'Soldier',
  power: 1,
  toughness: 1,
  colors: ['W'],
  subtypes: ['Soldier'],
  keywords: [],
  abilities: [],
};

const HERO = creature('Rally Captain', 3, 4, {
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'createToken', count: 2, token: SOLDIER, entersAttacking: true }],
    },
  ],
});
const WATCHER = creature('Attack Watcher', 2, 2, {
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

function resolveStack(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('tokens that enter tapped and attacking (CR 508.4)', () => {
  it('join the attack against the same player, tapped, and are not declared as attackers', () => {
    const start = scenario({
      battlefield: [
        { card: HERO, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      active: 0,
      step: 'declareAttackers',
    });
    const hero = oidOf(start.state, 'Rally Captain');
    const declared = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: hero, defender: opponentOf(0) }],
    });
    const done = resolveStack(declared);
    const soldiers = done.state.battlefield.filter(
      (oid) => lookupObject(done.state.objects, oid)?.card.name === 'Soldier',
    );
    expect(soldiers).toHaveLength(2);
    for (const oid of soldiers) {
      expect(lookupObject(done.state.objects, oid)?.tapped).toBe(true);
      expect(done.state.combat.attacks.find((attack) => attack.oid === oid)?.defender).toBe(opponentOf(0));
    }
    expect(done.state.combat.attacks).toHaveLength(3);
    const declaredEvents = done.events.filter((event) => event.type === 'attackersDeclared');
    expect(declaredEvents).toHaveLength(1);
  });

  it('do not trigger "whenever this creature attacks" abilities', () => {
    const start = scenario({
      battlefield: [
        { card: HERO, controller: 0 },
        { card: WATCHER, controller: 0 },
      ],
      active: 0,
      step: 'declareAttackers',
    });
    const hero = oidOf(start.state, 'Rally Captain');
    const done = resolveStack(
      apply(start, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: hero, defender: opponentOf(0) }],
      }),
    );
    expect(done.state.players[0].life).toBe(start.state.players[0].life);
  });
});
