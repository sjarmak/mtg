/** CR 702.49: Ninjutsu — hand-zone combat activation swapping an unblocked attacker. */
import type { Card, KeywordAbility } from '@mtg/dsl';
import type { Action } from './actions';
import type { ObjectId, PlayerId } from './ids';
import { controllerOf, hasSubtype } from './layers';
import { canPay, executePayment, planPayment } from './mana';
import type { GameState } from './state';
import { withState, type Trace } from './trace';
import { getObject, moveObject, tryObject } from './zones';

export type NinjutsuAbility = Extract<KeywordAbility, { kind: 'ninjutsu' }>;

export function ninjutsuAbilityOf(card: Card): NinjutsuAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'ninjutsu');
  return found?.kind === 'ninjutsu' ? found : undefined;
}

export function isNinjutsuStep(state: GameState): boolean {
  return (
    state.turn.step === 'declareBlockers' ||
    state.turn.step === 'combatDamage' ||
    state.turn.step === 'endCombat'
  );
}

export function unblockedAttackersOf(
  state: GameState,
  player: PlayerId,
  requiredSubtype?: string,
): readonly ObjectId[] {
  if (!isNinjutsuStep(state) || state.combat === null || state.turn.active !== player) return [];
  return state.combat.attacks
    .filter((attack) => {
      const obj = tryObject(state, attack.oid);
      if (obj === undefined || obj.zone !== 'battlefield') return false;
      if (controllerOf(state, attack.oid) !== player) return false;
      if (requiredSubtype !== undefined && !hasSubtype(state, attack.oid, requiredSubtype)) return false;
      return !state.combat!.blocks.some(
        (block) => block.attacker === attack.oid && block.blockers.length > 0,
      );
    })
    .map((attack) => attack.oid);
}

export function activateNinjutsuError(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  returnAttacker: ObjectId,
): string | null {
  if (!isNinjutsuStep(state) || state.combat === null) {
    return 'ninjutsu can only be activated during combat after blockers are declared';
  }
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'hand' || object.owner !== player) {
    return 'card is not in your hand';
  }
  const ability = ninjutsuAbilityOf(object.card);
  if (ability === undefined) return 'this card has no ninjutsu';
  if (!unblockedAttackersOf(state, player, ability.subtype).includes(returnAttacker)) {
    return 'that creature is not an eligible unblocked attacker you control';
  }
  return canPay(state, player, ability.cost) ? null : 'cannot pay the ninjutsu cost';
}

/** CR 702.49a: pay cost, bounce unblocked attacker, put ninja onto battlefield tapped and attacking. */
export function activateNinjutsu(
  trace: Trace,
  { player, oid, returnAttacker }: Extract<Action, { type: 'activateNinjutsu' }>,
): Trace {
  const object = getObject(trace.state, oid);
  const ability = ninjutsuAbilityOf(object.card);
  if (ability === undefined) throw new Error('activateNinjutsu: card has no ninjutsu');
  const combat = trace.state.combat;
  if (combat === null) throw new Error('activateNinjutsu: not in combat');
  const attack = combat.attacks.find((entry) => entry.oid === returnAttacker);
  if (attack === undefined) throw new Error('activateNinjutsu: target is not attacking');
  const defender = attack.defender;

  const plan = planPayment(trace.state, player, ability.cost);
  if (plan === null) throw new Error('activateNinjutsu: cannot pay ninjutsu cost');
  const paid = executePayment(trace, player, ability.cost, plan);

  // Return the unblocked attacker to its owner's hand as part of the activation cost.
  const bounced = moveObject(paid, returnAttacker, 'hand');
  const withoutOldAttacker =
    bounced.state.combat === null
      ? bounced
      : withState(bounced, {
          ...bounced.state,
          combat: {
            ...bounced.state.combat,
            attacks: bounced.state.combat.attacks.filter((entry) => entry.oid !== returnAttacker),
            blocks: bounced.state.combat.blocks.filter((entry) => entry.attacker !== returnAttacker),
          },
        });

  // Put the card with ninjutsu onto the battlefield tapped and attacking the same defender.
  const entered = moveObject(withoutOldAttacker, oid, 'battlefield', {
    controller: player,
    tapped: true,
  });
  if (entered.state.combat === null) return entered;
  const alreadyAttacking = entered.state.combat.attacks.some((entry) => entry.oid === oid);
  if (alreadyAttacking) return entered;
  return withState(entered, {
    ...entered.state,
    combat: {
      ...entered.state.combat,
      attacks: [...entered.state.combat.attacks, { oid, defender }],
    },
  });
}
