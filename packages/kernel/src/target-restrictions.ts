/**
 * Whether one permanent satisfies a target slot's restriction, right now.
 *
 * One module and one function because the answer has to be identical at two
 * moments that are hours of game time apart in principle and two files apart in
 * practice: `target-choices.ts` asks it to build the space a caster may choose
 * from (CR 601.2c), and `effects.ts` asks it again on resolution (CR 608.2b), by
 * which point the creature may have been pumped, tapped, or given flying. A
 * restriction that was enforced only at the first moment would be a card whose
 * printed condition stops applying the instant it matters.
 *
 * Everything here reads the *current* characteristics through the layer system
 * rather than the printed card, for the same reason: "power 3 or less" is a
 * question about the object on the battlefield, and an Aura or a counter is part
 * of the answer.
 */
import type { TargetRestriction } from '@mtg/dsl';
import { assertNever } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { counterCount } from './continuous';
import type { ProtectionSource } from './keyword-abilities';
import { characteristicsOf, controllerOf, hasKeyword, powerOf, toughnessOf } from './layers';
import type { GameState } from './state';
import { getObject } from './zones';

/** True when this permanent or player is one the typed restriction admits. */
export function satisfiesTargetRestriction(
  state: GameState,
  subject: ObjectId | PlayerId,
  restriction: TargetRestriction,
  source?: ProtectionSource,
  controller?: PlayerId,
): boolean {
  if (restriction.kind === 'playerLostLifeThisTurn') {
    return typeof subject === 'number' && state.turn.lifeLostThisTurn[subject] > 0;
  }
  if (typeof subject !== 'string') return false;
  switch (restriction.kind) {
    case 'maxPower':
      return powerOf(state, subject) <= restriction.power;
    case 'maxToughness':
      return toughnessOf(state, subject) <= restriction.toughness;
    case 'minToughness':
      return toughnessOf(state, subject) >= restriction.toughness;
    case 'minPower':
      return powerOf(state, subject) >= restriction.power;
    case 'tapped':
      return getObject(state, subject).tapped;
    case 'untapped':
      return !getObject(state, subject).tapped;
    case 'withKeyword':
      return hasKeyword(state, subject, restriction.keyword);
    case 'withoutKeyword':
      return !hasKeyword(state, subject, restriction.keyword);
    // A counter is stored on the object rather than derived from it, so this
    // arm reads `getObject` directly where its neighbors go through the layer
    // system. That is not an inconsistency: layer 7d reads these same counters
    // to produce power, so asking the layers "does it carry a gloom counter"
    // would be asking a derived value about its own input.
    case 'withCounter':
      return counterCount(getObject(state, subject).counters, restriction.counter) > 0;
    case 'sameNameAsSource': {
      if (source === undefined) return false;
      const sourceName = typeof source === 'string' ? characteristicsOf(state, source).name : source.name;
      return (
        sourceName !== undefined && sourceName !== '' && characteristicsOf(state, subject).name === sourceName
      );
    }
    case 'toughnessLessThanSourcePower':
      return typeof source === 'string' && toughnessOf(state, subject) < powerOf(state, source);
    case 'powerNotEqualToughness':
      return powerOf(state, subject) !== toughnessOf(state, subject);
    case 'controllerDealtCombatDamageBySubtypeAtLeast': {
      const controller = controllerOf(state, subject);
      const hits = state.turn.combatDamageCreaturesByPlayerThisTurn ?? [];
      return (
        hits.filter((hit) => hit.recipient === controller && hit.subtypes.includes(restriction.subtype))
          .length >= restriction.count
      );
    }
    case 'greatestPowerAmongControlled': {
      const targetChars = characteristicsOf(state, subject);
      if (!targetChars.cardTypes.includes('creature')) return false;
      const targetPower = powerOf(state, subject);
      const ownerSeat = targetChars.controller;
      let maxPower = targetPower;
      for (const oid of state.battlefield) {
        const chars = characteristicsOf(state, oid);
        if (chars.controller === ownerSeat && chars.cardTypes.includes('creature')) {
          const p = powerOf(state, oid);
          if (p > maxPower) maxPower = p;
        }
      }
      return targetPower === maxPower;
    }
    case 'blockingOrBlockedBySource': {
      if (typeof source !== 'string' || state.combat === null) return false;
      const sourceBlockers = state.combat.blocks.find((entry) => entry.attacker === source)?.blockers ?? [];
      if (sourceBlockers.includes(subject)) return true;
      return state.combat.blocks.some(
        (entry) => entry.attacker === subject && entry.blockers.includes(source),
      );
    }
    case 'controlledByPlayerDealtCombatDamageBySubtypeThisTurn': {
      const permController = characteristicsOf(state, subject).controller;
      const dealers = state.turn.combatDamageDealersToPlayerThisTurn?.[permController] ?? [];
      const matchingCount = dealers.filter((entry) => entry.subtypes.includes(restriction.subtype)).length;
      return matchingCount >= restriction.atLeast;
    }
    case 'maxPowerSourcePower': {
      if (typeof source !== 'string') return false;
      return powerOf(state, subject) <= powerOf(state, source);
    }
    case 'attackedOrBlockedThisTurn': {
      const inc = getObject(state, subject).incarnation ?? 0;
      const attacked = (state.turn.attackedThisTurn ?? []).some(
        (entry) => entry.oid === subject && entry.incarnation === inc,
      );
      const blocked = (state.turn.blockedThisTurn ?? []).some(
        (entry) => entry.oid === subject && entry.incarnation === inc,
      );
      return attacked || blocked;
    }
    case 'powerLessThanSourcePower':
      return typeof source === 'string' && powerOf(state, subject) < powerOf(state, source);
    case 'maxPowerPlusToughness':
      return powerOf(state, subject) + toughnessOf(state, subject) <= restriction.total;
    case 'greatestPowerOnBattlefield': {
      const targetChars = characteristicsOf(state, subject);
      if (!targetChars.cardTypes.includes('creature')) return false;
      const targetPower = powerOf(state, subject);
      let maxPower = targetPower;
      for (const oid of state.battlefield) {
        if (characteristicsOf(state, oid).cardTypes.includes('creature')) {
          const p = powerOf(state, oid);
          if (p > maxPower) maxPower = p;
        }
      }
      return targetPower === maxPower;
    }
    case 'blockingSource': {
      if (typeof source !== 'string' || state.combat === null) return false;
      const sourceBlockers = state.combat.blocks.find((entry) => entry.attacker === source)?.blockers ?? [];
      return sourceBlockers.includes(subject);
    }
    case 'blockedBySource': {
      if (typeof source !== 'string' || state.combat === null) return false;
      return state.combat.blocks.some(
        (entry) => entry.attacker === subject && entry.blockers.includes(source),
      );
    }
    case 'attackingYouOrYourPlaneswalker': {
      if (state.combat === null) return false;
      const attack = state.combat.attacks.find((entry) => entry.oid === subject);
      if (attack === undefined) return false;
      const you = controller ?? (typeof source === 'string' ? controllerOf(state, source) : undefined);
      if (you === undefined) return false;
      if (typeof attack.defender === 'number') return attack.defender === you;
      if (attack.defender.kind === 'planeswalker') {
        return controllerOf(state, attack.defender.oid) === you;
      }
      return false;
    }
    case 'noCounters': {
      const counters = getObject(state, subject).counters;
      return Object.values(counters).every((count) => (count ?? 0) <= 0);
    }
    default:
      return assertNever(restriction, 'satisfiesTargetRestriction');
  }
}
