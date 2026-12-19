/**
 * Warstorm Surge (M12): "Whenever a creature you control enters, it deals damage
 * equal to its power to any target."
 *
 * CR 120.3: the entering creature, not the enchantment, is the damage source, so
 * its lifelink and deathtouch apply. CR 603.10a and 608.2h: its power is read as
 * the ability resolves, from last known information once it has left the
 * battlefield. Every expectation is worked out from the printed text and those
 * rules, not read back from the code.
 */
import { describe, expect, it } from 'vitest';
import type { ReduceResult } from '@mtg/kernel';
import { beginTrace, moveObject, pendingDecision, scenario, settle, lookupObject } from '@mtg/kernel';
import type { Target } from '@mtg/kernel';
import { creature, enchantment } from './cards';
import { apply, oidOf } from './helpers';

const SURGE = enchantment('Warstorm Surge', { generic: 5, R: 1 }, [
  {
    kind: 'triggered',
    condition: 'controlledCreatureEnters',
    effects: [
      {
        kind: 'dealDamage',
        amount: { kind: 'triggeringCreaturePower' },
        target: { kind: 'anyTarget' },
        sourceIsTriggeringCreature: true,
      },
    ],
  },
]);
const OGRE = creature('Surge Ogre', 4, 3);
const LEECH = creature('Surge Leech', 2, 2, { keywords: ['lifelink'] });
const VIPER = creature('Surge Viper', 1, 1, { keywords: ['deathtouch'] });
const WALL = creature('Surge Wall', 0, 9);
const TITAN = creature('Enemy Titan', 2, 9);
const ENEMY_OGRE = creature('Enemy Ogre', 6, 6);

function board() {
  return scenario({
    battlefield: [
      { card: SURGE, controller: 0 },
      { card: TITAN, controller: 1 },
    ],
    hands: [[OGRE, LEECH, VIPER, WALL], [ENEMY_OGRE]],
  });
}

function enter(start: ReduceResult, name: string, player: 0 | 1 = 0): ReduceResult {
  const oid = start.state.players[player].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} is not in hand`);
  const moved = moveObject(beginTrace(start.state), oid, 'battlefield', { controller: player });
  return { state: settle(moved).state, events: [] };
}

function aim(fired: ReduceResult, target: Target): ReduceResult {
  const decision = pendingDecision(fired.state);
  if (decision?.kind !== 'triggerTargets') throw new Error('the trigger did not ask for a target');
  const entry = fired.state.stack.find((candidate) => candidate.ability !== null);
  if (entry === undefined) throw new Error('no trigger on the stack');
  return apply(fired, { type: 'chooseTriggerTargets', player: 0, oid: entry.oid, targets: [target] });
}

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the stack did not empty');
}

describe('Warstorm Surge', () => {
  it('makes the entering creature deal damage equal to its power to a player', () => {
    const start = board();
    const fired = enter(start, OGRE.name);
    const done = resolveAll(aim(fired, { kind: 'player', player: 1 }));

    expect(done.state.players[1].life).toBe(start.state.players[1].life - 4);
    expect(done.state.players[0].life).toBe(start.state.players[0].life);
  });

  it('can aim at a creature, marking damage equal to the power of the creature that entered', () => {
    const start = board();
    const fired = enter(start, OGRE.name);
    const titan = oidOf(start.state, TITAN.name);
    const done = resolveAll(aim(fired, { kind: 'permanent', oid: titan }));

    expect(lookupObject(done.state.objects, titan)?.damage).toBe(4);
    expect(lookupObject(done.state.objects, titan)?.zone).toBe('battlefield');
  });

  it("uses the creature's lifelink, so its controller gains life", () => {
    const start = board();
    const done = resolveAll(aim(enter(start, LEECH.name), { kind: 'player', player: 1 }));

    expect(done.state.players[1].life).toBe(start.state.players[1].life - 2);
    expect(done.state.players[0].life).toBe(start.state.players[0].life + 2);
  });

  it("uses the creature's deathtouch, so one damage kills a much larger target", () => {
    const start = board();
    const titan = oidOf(start.state, TITAN.name);
    const done = resolveAll(aim(enter(start, VIPER.name), { kind: 'permanent', oid: titan }));

    expect(lookupObject(done.state.objects, titan)?.zone).toBe('graveyard');
  });

  it('deals no damage from a creature with no power, and offers a target all the same', () => {
    const start = board();
    const done = resolveAll(aim(enter(start, WALL.name), { kind: 'player', player: 1 }));

    expect(done.state.players[1].life).toBe(start.state.players[1].life);
  });

  it('still deals its last known power when the creature is gone before the ability resolves', () => {
    const start = board();
    const fired = enter(start, OGRE.name);
    const aimed = aim(fired, { kind: 'player', player: 1 });
    const ogre = oidOf(aimed.state, OGRE.name);
    const killed = moveObject(beginTrace(aimed.state), ogre, 'graveyard');
    const done = resolveAll({ state: settle(killed).state, events: [] });

    expect(lookupObject(done.state.objects, ogre)?.zone).toBe('graveyard');
    expect(done.state.players[1].life).toBe(start.state.players[1].life - 4);
  });

  it('does not trigger for a creature an opponent controls', () => {
    const start = board();
    const fired = enter(start, ENEMY_OGRE.name, 1);

    expect(fired.state.stack).toEqual([]);
    expect(fired.state.players[0].life).toBe(start.state.players[0].life);
  });
});
