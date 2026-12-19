/** Live CR 508.1c additional costs imposed on an attacker declaration. */
import { ZERO_MANA_COST, type ManaCost } from '@mtg/dsl';
import type { AttackDeclaration } from './actions';
import { auraAttackBlockTaxFor } from './attach';
import type { ObjectId, PlayerId } from './ids';
import { abilitiesOf, controllerOf, hasCardType } from './layers';
import { canPay } from './mana';
import { staticPlayerRuleInstances } from './player-rules';
import type { CombatDefender, GameState } from './state';

function isProtectedDefender(state: GameState, controller: PlayerId, defender: CombatDefender): boolean {
  if (typeof defender === 'number') return defender === controller;
  return defender.kind === 'planeswalker' && controllerOf(state, defender.oid) === controller;
}

/** The combined generic cost of one complete or partial declaration. */
export function attackTaxAmount(
  state: GameState,
  attacker: PlayerId,
  attacks: readonly AttackDeclaration[],
): number {
  let amount = 0;
  for (const instance of staticPlayerRuleInstances(
    state,
    attacker,
    'attackControllerOrPlaneswalkersTaxedByControlledEnchantments',
  )) {
    const enchantments = state.battlefield.filter(
      (oid) =>
        controllerOf(state, oid) === instance.sourceController && hasCardType(state, oid, 'enchantment'),
    ).length;
    const taxed = attacks.filter((attack) =>
      isProtectedDefender(state, instance.sourceController, attack.defender),
    ).length;
    amount += enchantments * taxed;
  }
  for (const instance of staticPlayerRuleInstances(
    state,
    attacker,
    'attackControllerOrPlaneswalkersTaxedByOne',
  )) {
    const taxed = attacks.filter((attack) =>
      isProtectedDefender(state, instance.sourceController, attack.defender),
    ).length;
    amount += taxed;
  }
  for (const instance of staticPlayerRuleInstances(state, attacker, 'attackControllerOrPlaneswalkersTaxed')) {
    const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
    const perCreature = ability?.kind === 'staticPlayerRule' ? (ability.taxMana ?? 1) : 1;
    const playersOnly = ability?.kind === 'staticPlayerRule' && ability.playersOnly === true;
    const taxed = attacks.filter((attack) =>
      playersOnly
        ? typeof attack.defender === 'number' && attack.defender === instance.sourceController
        : isProtectedDefender(state, instance.sourceController, attack.defender),
    ).length;
    amount += perCreature * taxed;
  }
  for (const attack of attacks) {
    amount += auraAttackBlockTaxFor(state, attack.oid);
  }
  return amount;
}

/** CR 509.1c: combined generic mana tax imposed on declaring `blockerCount` blockers. */
export function blockTaxAmount(
  state: GameState,
  defender: PlayerId,
  blockerCount: number,
  blockerOids?: readonly ObjectId[],
): number {
  if (blockerCount <= 0) return 0;
  let amount = 0;
  for (const instance of staticPlayerRuleInstances(state, defender, 'blockTaxed')) {
    const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
    const perCreature = ability?.kind === 'staticPlayerRule' ? (ability.taxMana ?? 1) : 1;
    amount += perCreature * blockerCount;
  }
  if (blockerOids !== undefined) {
    for (const blockerOid of blockerOids) {
      amount += auraAttackBlockTaxFor(state, blockerOid);
    }
  }
  return amount;
}

export function blockTaxCost(
  state: GameState,
  defender: PlayerId,
  blockerCount: number,
  blockerOids?: readonly ObjectId[],
): ManaCost | null {
  const generic = blockTaxAmount(state, defender, blockerCount, blockerOids);
  return generic === 0 ? null : { ...ZERO_MANA_COST, generic };
}

export function canPayBlockTaxes(
  state: GameState,
  defender: PlayerId,
  blockerCount: number,
  blockerOids?: readonly ObjectId[],
): boolean {
  const cost = blockTaxCost(state, defender, blockerCount, blockerOids);
  return cost === null || canPay(state, defender, cost);
}

export function attackTaxCost(
  state: GameState,
  attacker: PlayerId,
  attacks: readonly AttackDeclaration[],
): ManaCost | null {
  const generic = attackTaxAmount(state, attacker, attacks);
  let phyrexianW = 0;
  for (const instance of staticPlayerRuleInstances(
    state,
    attacker,
    'attackControllerOrPlaneswalkersTaxedPhyrexianWhite',
  )) {
    phyrexianW += attacks.filter((attack) =>
      isProtectedDefender(state, instance.sourceController, attack.defender),
    ).length;
  }
  if (generic === 0 && phyrexianW === 0) return null;
  return {
    ...ZERO_MANA_COST,
    generic,
    ...(phyrexianW > 0 ? { phyrexian: { W: phyrexianW } } : {}),
  };
}

export function canPayAttackTaxes(
  state: GameState,
  attacker: PlayerId,
  attacks: readonly AttackDeclaration[],
): boolean {
  const cost = attackTaxCost(state, attacker, attacks);
  return cost === null || canPay(state, attacker, cost);
}
