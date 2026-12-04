import { isAuraCard } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { controllerOf, copiableValuesOf } from './layers';
import { lookupObject } from './object-table';
import type { CombatDefender, GameState } from './state';

const protectedByAura = new WeakMap<GameState, ReadonlyMap<ObjectId, ReadonlySet<PlayerId>>>();

function auraProtectedPlayers(state: GameState): ReadonlyMap<ObjectId, ReadonlySet<PlayerId>> {
  const cached = protectedByAura.get(state);
  if (cached !== undefined) return cached;
  const protectedPlayers = new Map<ObjectId, Set<PlayerId>>();
  for (const source of state.battlefield) {
    const host = lookupObject(state.objects, source)?.attachedTo;
    if (host === undefined) continue;
    const card = copiableValuesOf(state, source);
    if (
      !isAuraCard(card) ||
      !card.aura.modifications.some((m) => m.kind === 'cantAttackAuraControllerOrPlaneswalkers')
    ) {
      continue;
    }
    const players = protectedPlayers.get(host) ?? new Set<PlayerId>();
    players.add(controllerOf(state, source));
    protectedPlayers.set(host, players);
  }
  protectedByAura.set(state, protectedPlayers);
  return protectedPlayers;
}

/** CR 508.1c: an attached Aura can rule out only some of an attacker's defenders. */
export function isAttackDefenderProhibitedByAura(
  state: GameState,
  attacker: ObjectId,
  defender: CombatDefender,
): boolean {
  const players = auraProtectedPlayers(state).get(attacker);
  if (players === undefined || (typeof defender !== 'number' && defender.kind === 'battle')) return false;
  return players.has(typeof defender === 'number' ? defender : controllerOf(state, defender.oid));
}

/** Removes every combat assignment made by or against a departing permanent. */
export function removeObjectFromCombat(state: GameState, oid: ObjectId): GameState {
  const attackerOrders = (state.combat.attackerOrders ?? [])
    .filter((order) => order.blocker !== oid)
    .map((order) => ({
      ...order,
      attackers: order.attackers.filter((attacker) => attacker !== oid),
    }))
    .filter((order) => order.attackers.length > 1);
  const { attackerOrders: _oldAttackerOrders, ...combat } = state.combat;
  return {
    ...state,
    combat: {
      ...combat,
      attacks: state.combat.attacks.filter((attack) => attack.oid !== oid),
      blocks: state.combat.blocks
        .filter((block) => block.attacker !== oid)
        .map((block) => ({ ...block, blockers: block.blockers.filter((blocker) => blocker !== oid) })),
      ...(attackerOrders.length === 0 ? {} : { attackerOrders }),
    },
  };
}
