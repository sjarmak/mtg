/**
 * "Whenever enchanted creature deals combat damage to a player" fires.
 *
 * The condition retains the damaged player, so the kernel's trigger-payload
 * builder requires it in `TRIGGERING_PLAYER_CONDITIONS`; it was added to the
 * DSL vocabulary and to the print templates without that list, so the first
 * combat damage an enchanted creature dealt threw out of `collectTriggers`
 * (`enchantedCreatureDealsCombatDamageToPlayer retained a player without being
 * a player-referent condition`) — the ZEN pool failure in the seeded sweep.
 */
import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  eventsOfType,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { apply, playCombat } from './helpers';

const MANTLE: Card = parseCard({
  kind: 'enchantment',
  id: 'tst-mantle-of-the-sun',
  name: 'Mantle of the Sun',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 3, toughness: 3 }] },
  abilities: [
    {
      kind: 'triggered',
      condition: 'enchantedCreatureDealsCombatDamageToPlayer',
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    },
  ],
} as never);

const KAELEN = creature('Kaelen', 2, 2);
const OTHER = creature('Other', 1, 1);

function oidNamed(state: GameState, name: string): ObjectId {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name);
  if (found === undefined) throw new Error(`no ${name} on the battlefield`);
  return found;
}

function attachedBoard(): ReduceResult {
  const start = scenario({
    battlefield: [
      { card: KAELEN, controller: 0, summoningSick: false },
      { card: OTHER, controller: 0, summoningSick: false },
      ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
    ],
    hands: [[MANTLE], []],
  });
  const host = oidNamed(start.state, 'Kaelen');
  const aura = start.state.players[0].hand[0]!;
  return moveObject(beginTrace(start.state), aura, 'battlefield', { auraHost: host }) as ReduceResult;
}

function attack(start: ReduceResult, attackers: readonly string[]): ReduceResult {
  let ready = start;
  for (let guard = 0; guard < 10; guard += 1) {
    const decision = pendingDecision(ready.state);
    if (decision?.kind === 'declareAttackers') break;
    if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
    ready = apply(ready, { type: 'passPriority', player: decision.player });
  }
  return playCombat(ready, { attackers: attackers.map((name) => oidNamed(ready.state, name)) });
}

function settleStack(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 20 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('"Whenever enchanted creature deals combat damage to a player"', () => {
  it('fires for the enchanted creature and pays the trigger', () => {
    const start = attachedBoard();
    const done = settleStack(attack(start, ['Kaelen']));
    expect(done.state.players[1].life).toBe(20 - 5);
    expect(done.state.players[0].life).toBe(23);
    expect(eventsOfType(done.events, 'abilityTriggered').map((event) => event.condition)).toEqual([
      'enchantedCreatureDealsCombatDamageToPlayer',
    ]);
  });

  it('does not fire for a creature the Aura is not attached to', () => {
    const start = attachedBoard();
    const done = settleStack(attack(start, ['Other']));
    expect(done.state.players[0].life).toBe(20);
    expect(eventsOfType(done.events, 'abilityTriggered')).toEqual([]);
  });
});
