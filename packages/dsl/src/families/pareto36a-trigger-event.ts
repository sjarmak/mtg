/**
 * Pareto 36A general CR-faithful effect family for high-frequency `trigger.event`
 * clusters across attack, combat-damage, cast, dies/graveyard, enters-event,
 * blocks, tap/untap, target, counter, and player-action triggers:
 * - `pareto36aTriggerCombatAction`: CR 508/509/613/122 combat-scoped pumps,
 *   keyword grants, counter placement/doubling/removal, combat restrictions,
 *   dynamic count-scaled life/draw/scry/damage, extra combats, and defending-player drain.
 * - `pareto36aTriggerEventResponse`: CR 603.2/608.2 responses acting on the
 *   triggering permanent, spell, card, or player (destroy/exile/explore/fight/attach,
 *   player discard/mill/life-loss/mana/draw/poison/sacrifice/skip-untap, proliferate,
 *   experience counters, graveyard self-return, and mana-value/color sweeps).
 * - `pareto36aTriggerOptionalCostAndChoice`: CR 603.12/118.12 optional-cost and
 *   reflexive trigger actions (tap untapped creatures, return controlled permanent,
 *   discard card type or hand, pay mana+life or mana-or-sacrifice, exile from graveyard,
 *   triggering player optional payment, and choose-a-color dragon payoffs).
 * - `pareto36aTriggerZoneAndCardFlow`: CR 400-406/701.18/701.20 impulse exile,
 *   graveyard recursion/reanimation, blink/flicker, manifest, top-of-library reveals,
 *   clash, conditional draw/discard/life, and optional targeted/sweep damage.
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withIndefiniteArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function sourceNounLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'permanent' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

const ALL_PARETO36A_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetCreatureDefendingPlayerControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPermanentYouDontControl',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetPermanentYouOwn',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
  'noTarget',
] as const;

const DynamicCountSourceSchema = z.enum([
  'selfPower',
  'selfToughness',
  'selfCounters',
  'attackingCreatures',
  'attackingWithFlying',
  'attachedAurasAndEquipment',
  'controlledSubtype',
  'controlledArtifacts',
  'cardsDiscardedThisTurn',
  'spellsCastThisTurn',
  'graveyardCreatureCards',
  'targetHandSize',
  'triggeringToughness',
  'triggeringPower',
  'triggeringDamageAmount',
  'blockingCreatures',
  'controlledCreatures',
]);

export const pareto36aTriggerEventFamily = [
  /**
   * CR 508/509/613.4c/613.6/122: Combat-scoped and board-scaling trigger actions.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36aTriggerCombatAction'),
      mode: z.enum([
        'pumpAndOrGrantGroupUntilEot',
        'putCountersOnScope',
        'doublePowerUntilEot',
        'doubleCountersOnTarget',
        'removeCounterFromTarget',
        'removeCounterFromSelf',
        'combatRestriction',
        'gainLifePerCount',
        'drawPerCount',
        'scryPerCount',
        'loseLifePerCount',
        'dealDamagePerCount',
        'defendingPlayerDrain',
        'untapAttackingAndExtraCombat',
        'tapAndStunTarget',
        'tapAndGoadTarget',
        'phaseOutTriggeringAtEndOfCombat',
      ]),
      combatScope: z
        .enum([
          'self',
          'target',
          'triggeringCreature',
          'attackingCreatures',
          'otherAttackingCreatures',
          'attackingControlledCreatures',
          'otherAttackingControlledCreatures',
          'controlledCreatures',
          'controlledSubtypes',
          'otherControlledSubtypes',
          'controlledCreaturesWithCounter',
          'controlledEquipment',
          'nonSubtypeCreatures',
        ])
        .optional(),
      filterSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      filterModified: z.literal(true).optional(),
      filterKeyword: GrantableKeywordSchema.optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      dynamicPt: z.enum(['plusXPlusZero', 'plusXPlusX']).optional(),
      countSource: DynamicCountSourceSchema.optional(),
      countSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      amount: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      drawCards: z.int().min(1).max(5).optional(),
      scryCount: z.int().min(1).max(5).optional(),
      counter: CounterKindSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      restriction: z
        .enum([
          'targetCantBlockThisTurn',
          'targetCantBeBlockedThisTurn',
          'targetCantBlockAndAllIfMonarch',
          'selfCantBlockThisCombat',
          'selfPumpAndUnblockable',
        ])
        .optional(),
      recipient: z
        .enum([
          'you',
          'eachOpponent',
          'defendingPlayer',
          'anyTarget',
          'targetOpponent',
          'targetPlayer',
          'triggeringPlayer',
        ])
        .optional(),
      dealSelfPowerDamageToTarget: z.literal(true).optional(),
      excludeSourceTarget: z.literal(true).optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const n = effect.amount ?? 1;
      const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      const cntPhrase = `${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'}`;
      const kwText = (effect.keywords ?? []).map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ');
      const targetText = effect.target ? ctx.who(effect.target) : 'target creature';

      switch (effect.mode) {
        case 'pumpAndOrGrantGroupUntilEot': {
          const subject =
            effect.combatScope === 'self'
              ? srcCap
              : effect.combatScope === 'target'
                ? cap(targetText)
                : effect.combatScope === 'triggeringCreature'
                  ? 'It'
                  : effect.combatScope === 'otherAttackingCreatures'
                    ? 'Other attacking creatures'
                    : effect.combatScope === 'otherAttackingControlledCreatures'
                      ? 'Other attacking creatures you control'
                      : effect.combatScope === 'attackingControlledCreatures'
                        ? 'Attacking creatures you control'
                        : effect.combatScope === 'attackingCreatures'
                          ? 'Attacking creatures'
                          : effect.combatScope === 'controlledSubtypes'
                            ? `${effect.filterSubtype ?? 'Creature'}s you control`
                            : effect.combatScope === 'otherControlledSubtypes'
                              ? `Each other ${effect.filterSubtype ?? 'creature'} you control`
                              : effect.combatScope === 'controlledCreaturesWithCounter'
                                ? 'Each creature you control with a counter on it'
                                : effect.combatScope === 'nonSubtypeCreatures'
                                  ? `All non-${effect.filterSubtype ?? 'Zombie'} creatures`
                                  : 'Creatures you control';
          const singular =
            effect.combatScope === 'self' ||
            effect.combatScope === 'target' ||
            effect.combatScope === 'triggeringCreature' ||
            effect.combatScope === 'otherControlledSubtypes' ||
            effect.combatScope === 'controlledCreaturesWithCounter';
          const ptText =
            effect.dynamicPt === 'plusXPlusZero'
              ? '+X/+0'
              : effect.dynamicPt === 'plusXPlusX'
                ? '+X/+X'
                : effect.power !== undefined || effect.toughness !== undefined
                  ? `${formatSigned(effect.power ?? 0)}/${formatSigned(effect.toughness ?? 0)}`
                  : '';
          const parts: string[] = [];
          if (ptText) parts.push(`${singular ? 'gets' : 'get'} ${ptText}`);
          if (kwText) parts.push(`${singular ? 'gains' : 'gain'} ${kwText}`);
          const body = parts.length > 0 ? parts.join(' and ') : `${singular ? 'gets' : 'get'} +1/+1`;
          return `${subject} ${body} until end of turn.`;
        }
        case 'putCountersOnScope': {
          const where =
            effect.combatScope === 'self'
              ? src
              : effect.combatScope === 'target'
                ? targetText
                : effect.combatScope === 'triggeringCreature'
                  ? 'it'
                  : effect.combatScope === 'attackingControlledCreatures'
                    ? 'each attacking creature you control'
                    : effect.combatScope === 'controlledEquipment'
                      ? 'each Equipment you control'
                      : effect.combatScope === 'controlledSubtypes'
                        ? `each ${effect.filterSubtype ?? 'creature'} you control`
                        : 'each creature you control';
          let text = `Put ${cntPhrase} on ${where}.`;
          if (kwText) text += ` It gains ${kwText} until end of turn.`;
          if (effect.scryCount !== undefined) text += ` Scry ${String(effect.scryCount)}.`;
          if (effect.drawCards !== undefined) {
            text += ` Draw ${effect.drawCards === 1 ? 'a card' : `${numberWord(effect.drawCards)} cards`}.`;
          }
          if (effect.dealSelfPowerDamageToTarget) {
            text += ` ${srcCap} deals damage equal to its power to ${targetText}.`;
          }
          return text;
        }
        case 'doublePowerUntilEot': {
          if (effect.combatScope === 'controlledSubtypes') {
            return `Double the power of each ${effect.filterSubtype ?? 'Dragon'} you control until end of turn.`;
          }
          return `Double ${effect.combatScope === 'target' ? `${targetText}'s` : `${src}'s`} power until end of turn.`;
        }
        case 'doubleCountersOnTarget':
          return `Double the number of ${cn} counters on ${targetText}.`;
        case 'removeCounterFromTarget':
          return `${effect.may ? 'You may remove' : 'Remove'} a counter from ${targetText}.`;
        case 'removeCounterFromSelf':
          return `Remove ${cntPhrase} from ${src}.`;
        case 'combatRestriction': {
          switch (effect.restriction) {
            case 'targetCantBlockThisTurn':
              return `${cap(targetText)} can't block this turn.`;
            case 'targetCantBeBlockedThisTurn':
              return `${cap(targetText)} can't be blocked this turn.`;
            case 'targetCantBlockAndAllIfMonarch':
              return `${cap(targetText)} can't block this turn. If you're the monarch, creatures can't block this turn.`;
            case 'selfCantBlockThisCombat':
              return `${srcCap} can't block this combat.`;
            case 'selfPumpAndUnblockable':
            default:
              return `${srcCap} gets ${formatSigned(effect.power ?? -1)}/${formatSigned(effect.toughness ?? 0)} until end of turn and can't be blocked this turn.`;
          }
        }
        case 'gainLifePerCount':
          return `You gain ${String(effect.life ?? 1)} life for each qualifying permanent.`;
        case 'drawPerCount':
          return 'Draw cards equal to the counted value.';
        case 'scryPerCount':
          return 'Scry X, where X is the counted value.';
        case 'loseLifePerCount':
          return `${effect.recipient === 'eachOpponent' ? 'Each opponent loses' : 'Target opponent loses'} life equal to the counted value.`;
        case 'dealDamagePerCount': {
          const to =
            effect.recipient === 'eachOpponent'
              ? 'each opponent'
              : effect.recipient === 'defendingPlayer'
                ? 'defending player'
                : targetText;
          return `${srcCap} deals damage equal to the counted value to ${to}.`;
        }
        case 'defendingPlayerDrain':
          return `Defending player loses ${String(n)} life and you gain ${String(effect.life ?? n)} life.`;
        case 'untapAttackingAndExtraCombat':
          return 'Untap all attacking creatures. After this phase, there is an additional combat phase.';
        case 'tapAndStunTarget':
          return `Tap ${targetText} and put a stun counter on it.`;
        case 'tapAndGoadTarget':
          return `Tap ${targetText} and goad it.`;
        case 'phaseOutTriggeringAtEndOfCombat':
          return 'It phases out at end of combat.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO36A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 603.2 / 608.2: Event-referent responses acting on the triggering permanent,
   * spell, card, or player.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36aTriggerEventResponse'),
      mode: z.enum([
        'destroyTriggeringCreature',
        'exileTriggeringCreature',
        'exileTriggeringCardFromGraveyard',
        'triggeringPlayerDiscardsHand',
        'triggeringPlayerDiscardsCards',
        'triggeringPlayerDiscardsRandomThenDraws',
        'triggeringPlayerMills',
        'triggeringPlayerLosesLife',
        'triggeringPlayerLosesLifePerSpellThisTurn',
        'triggeringPlayerGainsControlOfSelf',
        'triggeringPlayerAddsMana',
        'triggeringPlayerDraws',
        'eachOtherPlayerDraws',
        'youAndTriggeringPlayerEachDraw',
        'youDrawAndTriggeringPlayerDiscards',
        'triggeringPlayerGetsPoison',
        'triggeringPlayerSacrificesCreatureOrLand',
        'triggeringPlayerSacrificesTarget',
        'defendingPlayerSacrificesLeastPowerCreature',
        'triggeringCreatureDealsDamageToController',
        'selfDealsDamageToTriggeringControllerAndYou',
        'selfDealsPowerDamageToTriggeringCreature',
        'triggeringCreatureControllerLosesLifeAndYouGain',
        'triggeringCreatureExplores',
        'triggeringCreatureControllerGainsEventAmountLife',
        'triggeringPlayerSkipsNextUntap',
        'tapAllDefendingLandsAndUntapYours',
        'addManaEqualToEventAmount',
        'selfDealsMultiTargetDamage',
        'proliferate',
        'targetOpponentGetsPoison',
        'getExperienceCounter',
        'returnSelfFromGraveyardToHand',
        'returnSelfToOwnerHand',
        'returnTriggeringCardToOwnerHand',
        'copyTriggeringSpell',
        'untapSelf',
        'targetPlayerMillsEventAmount',
        'sacrificePermanentUnlessDiscard',
        'sacrificePermanent',
        'destroyAllWithTriggeringSpellManaValue',
        'destroyAllOtherSharingColorWithTriggering',
        'gainLifeAndTriggeringFightsTarget',
        'attachTargetEquipmentToTriggering',
        'attachAnyEquipmentToSelf',
      ]),
      amount: z.int().min(1).max(20).optional(),
      secondaryAmount: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      mana: ManaCostSchema.optional(),
      anyOneColor: z.literal(true).optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const n = effect.amount ?? 1;
      const targetText = effect.target ? ctx.who(effect.target) : 'target creature';
      switch (effect.mode) {
        case 'destroyTriggeringCreature':
          return 'Destroy that creature.';
        case 'exileTriggeringCreature':
          return `${effect.may ? 'You may exile' : 'Exile'} that creature.`;
        case 'exileTriggeringCardFromGraveyard':
          return 'Exile that card.';
        case 'triggeringPlayerDiscardsHand':
          return 'That player discards their hand.';
        case 'triggeringPlayerDiscardsCards':
          return `That player discards ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'triggeringPlayerDiscardsRandomThenDraws':
          return 'That player discards a card at random. If the player does, they draw a card.';
        case 'triggeringPlayerMills':
          return `That player mills ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'triggeringPlayerLosesLife':
          return `That player loses ${String(n)} life.`;
        case 'triggeringPlayerLosesLifePerSpellThisTurn':
          return "They lose 1 life for each spell they've cast this turn.";
        case 'triggeringPlayerGainsControlOfSelf':
          return `That player gains control of ${src}.`;
        case 'triggeringPlayerAddsMana':
          return `Its controller adds an additional ${effect.mana ? formatManaCost(effect.mana) : '{G}'}.`;
        case 'triggeringPlayerDraws':
          return `That player draws ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'eachOtherPlayerDraws':
          return `Each other player draws ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'youAndTriggeringPlayerEachDraw':
          return `You and that player each draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'youDrawAndTriggeringPlayerDiscards':
          return `You draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and that opponent discards a card.`;
        case 'triggeringPlayerGetsPoison':
          return `That player gets ${n === 1 ? 'a poison counter' : `${numberWord(n)} poison counters`}.`;
        case 'triggeringPlayerSacrificesCreatureOrLand':
          return 'Its controller sacrifices a creature or land of their choice.';
        case 'triggeringPlayerSacrificesTarget':
          return `Choose ${targetText}. That player sacrifices that creature.`;
        case 'defendingPlayerSacrificesLeastPowerCreature':
          return 'Defending player sacrifices a creature with the least power among creatures they control.';
        case 'triggeringCreatureDealsDamageToController':
          return `It deals ${String(n)} damage to its controller.`;
        case 'selfDealsDamageToTriggeringControllerAndYou':
          return `${srcCap} deals ${String(n)} damage to that creature's controller and ${String(effect.secondaryAmount ?? n)} damage to you.`;
        case 'selfDealsPowerDamageToTriggeringCreature':
          return `${srcCap} deals damage equal to its power to that creature.`;
        case 'triggeringCreatureControllerLosesLifeAndYouGain':
          return `Its controller loses ${String(n)} life and you gain ${String(effect.life ?? n)} life.`;
        case 'triggeringCreatureExplores':
          return 'That creature explores.';
        case 'triggeringCreatureControllerGainsEventAmountLife':
          return 'Its controller gains that much life.';
        case 'triggeringPlayerSkipsNextUntap':
          return 'That player skips their next untap step.';
        case 'tapAllDefendingLandsAndUntapYours':
          return 'Tap all lands that player controls and untap all lands you control.';
        case 'addManaEqualToEventAmount':
          return effect.anyOneColor
            ? 'Add that much mana of any one color.'
            : `Add that much ${effect.mana ? formatManaCost(effect.mana) : '{G}'}.`;
        case 'selfDealsMultiTargetDamage':
          return `${srcCap} deals ${String(n)} damage to ${targetText} and ${String(effect.secondaryAmount ?? n)} damage to each of up to two other targets.`;
        case 'proliferate':
          return 'Proliferate.';
        case 'targetOpponentGetsPoison':
          return `${cap(targetText)} gets ${n === 1 ? 'a poison counter' : `${numberWord(n)} poison counters`}.`;
        case 'getExperienceCounter':
          return `You get ${n === 1 ? 'an experience counter' : `${numberWord(n)} experience counters`}.`;
        case 'returnSelfFromGraveyardToHand':
          return `${effect.may ? 'You may return' : 'Return'} this card from your graveyard to your hand.`;
        case 'returnSelfToOwnerHand':
          return `${effect.may ? 'You may return' : 'Return'} ${src} to its owner's hand.`;
        case 'returnTriggeringCardToOwnerHand':
          return "Return that card to its owner's hand.";
        case 'copyTriggeringSpell':
          return 'Copy that spell.';
        case 'untapSelf':
          return `${effect.may ? 'You may untap' : 'Untap'} ${src}.`;
        case 'targetPlayerMillsEventAmount':
          return `${cap(targetText)} mills that many cards.`;
        case 'sacrificePermanentUnlessDiscard':
          return 'Sacrifice a permanent unless you discard a card.';
        case 'sacrificePermanent':
          return 'Sacrifice a permanent.';
        case 'destroyAllWithTriggeringSpellManaValue':
          return "Destroy all permanents with that spell's mana value.";
        case 'destroyAllOtherSharingColorWithTriggering':
          return "Destroy all other creatures that share a color with it. They can't be regenerated.";
        case 'gainLifeAndTriggeringFightsTarget':
          return `You gain ${String(effect.life ?? 3)} life and that creature fights ${targetText}.`;
        case 'attachTargetEquipmentToTriggering':
          return `Attach ${targetText} to that creature.`;
        case 'attachAnyEquipmentToSelf':
          return `You may attach any number of Equipment to ${src}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO36A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 603.12 / 118.12: Optional-cost and reflexive trigger actions not covered by pareto35a.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36aTriggerOptionalCostAndChoice'),
      cost: z.enum([
        'payMana',
        'payManaOrSacrificeSubtype',
        'payManaAndLife',
        'payLife',
        'payEventAmountLife',
        'payEnergy',
        'tapUntappedControlledCreatures',
        'returnControlledLandToHand',
        'returnAnotherControlledCreatureToHand',
        'discardCreatureCard',
        'discardHand',
        'sacrificeNonlandPermanent',
        'sacrificeArtifact',
        'exileCardsFromGraveyard',
        'triggeringPlayerMayPayMana',
        'returnSelfToOwnerHand',
      ]),
      costMana: ManaCostSchema.optional(),
      costAmount: z.int().min(1).max(20).optional(),
      costLife: z.int().min(1).max(20).optional(),
      costSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      costExcludeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      outcome: z.enum([
        'putCountersOnTriggeringCreature',
        'putCountersOnTarget',
        'putCountersOnEachControlledCreature',
        'putCountersAndKeywordOnTarget',
        'selfUnblockableUntilEot',
        'pumpSelfAndKeywordsUntilEot',
        'grantTargetKeywordsUntilEot',
        'tapTarget',
        'destroyTarget',
        'drawCards',
        'drawPerCount',
        'triggeringPlayerDraws',
        'returnTargetFromGraveyardToBattlefield',
        'chooseColorGainLifePerPermanent',
        'chooseColorBounceAllCreatures',
        'chooseColorTriggeringPlayerDiscardsAll',
        'putCreatureFromHandToBattlefield',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      counter: CounterKindSchema.optional(),
      extraCounter: CounterKindSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      countSource: DynamicCountSourceSchema.optional(),
      withFinalityCounter: z.literal(true).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      reflexiveWord: z.enum(['if', 'when']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const refWord = effect.reflexiveWord === 'when' ? 'When' : 'If';
      const n = effect.amount ?? 1;
      const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      const kwText = (effect.keywords ?? ['flying'])
        .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
        .join(' and ');
      const targetText = effect.target ? ctx.who(effect.target) : 'target creature';

      let costText: string;
      switch (effect.cost) {
        case 'payMana':
          costText = `You may pay ${effect.costMana ? formatManaCost(effect.costMana) : '{1}'}`;
          break;
        case 'payManaOrSacrificeSubtype':
          costText = `You may sacrifice ${withIndefiniteArticle(effect.costSubtype ?? 'Food')} or pay ${effect.costMana ? formatManaCost(effect.costMana) : '{2}'}`;
          break;
        case 'payManaAndLife':
          costText = `You may pay ${effect.costMana ? formatManaCost(effect.costMana) : '{1}'} and ${String(effect.costLife ?? 2)} life`;
          break;
        case 'payLife':
          costText = `You may pay ${String(effect.costLife ?? 2)} life`;
          break;
        case 'payEventAmountLife':
          costText = 'You may pay that much life';
          break;
        case 'payEnergy':
          costText = `You may pay ${'{E}'.repeat(effect.costAmount ?? 1)}`;
          break;
        case 'tapUntappedControlledCreatures': {
          const cnt = effect.costAmount ?? 1;
          const desc = effect.costExcludeSubtype
            ? `non-${effect.costExcludeSubtype} creature`
            : (effect.costSubtype ?? 'creature');
          costText =
            cnt === 1
              ? `You may tap another untapped ${desc} you control`
              : `You may tap ${numberWord(cnt)} other untapped ${desc}s you control`;
          break;
        }
        case 'returnControlledLandToHand':
          costText = "You may return a land you control to its owner's hand";
          break;
        case 'returnAnotherControlledCreatureToHand':
          costText = "You may return another creature you control to its owner's hand";
          break;
        case 'discardCreatureCard':
          costText = 'You may discard a creature card';
          break;
        case 'discardHand':
          costText = 'You may discard your hand';
          break;
        case 'sacrificeNonlandPermanent':
          costText = 'You may sacrifice a nonland permanent';
          break;
        case 'sacrificeArtifact':
          costText = 'You may sacrifice an artifact';
          break;
        case 'exileCardsFromGraveyard':
          costText = `You may exile ${numberWord(effect.costAmount ?? 5)} cards from your graveyard`;
          break;
        case 'triggeringPlayerMayPayMana':
          costText = `That player may pay ${effect.costMana ? formatManaCost(effect.costMana) : '{2}'}`;
          break;
        case 'returnSelfToOwnerHand':
          costText = `You may return ${src} to its owner's hand`;
          break;
      }

      let outText: string;
      switch (effect.outcome) {
        case 'putCountersOnTriggeringCreature':
          outText = `put ${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'} on that creature.`;
          break;
        case 'putCountersOnTarget':
          outText = `put ${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'} on ${targetText}.`;
          break;
        case 'putCountersOnEachControlledCreature':
          outText = `put ${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'} on each creature you control.`;
          break;
        case 'putCountersAndKeywordOnTarget':
          outText = `put ${numberWord(n)} ${cn} counters and a flying counter on ${targetText}.`;
          break;
        case 'selfUnblockableUntilEot':
          outText = `${src} can't be blocked this turn.`;
          break;
        case 'pumpSelfAndKeywordsUntilEot':
          outText = `${src} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} and gains ${kwText} until end of turn.`;
          break;
        case 'grantTargetKeywordsUntilEot':
          outText = `${targetText} gains ${kwText} until end of turn.`;
          break;
        case 'tapTarget':
          outText = `tap ${targetText}.`;
          break;
        case 'destroyTarget':
          outText = `destroy ${targetText}.`;
          break;
        case 'drawCards':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
          break;
        case 'drawPerCount':
          outText = 'draw cards equal to the counted value.';
          break;
        case 'triggeringPlayerDraws':
          outText = 'they draw a card.';
          break;
        case 'returnTargetFromGraveyardToBattlefield':
          outText = `return ${targetText} to the battlefield${effect.withFinalityCounter ? ' with a finality counter on it' : ''}.`;
          break;
        case 'chooseColorGainLifePerPermanent':
          outText = 'choose a color, then you gain 1 life for each permanent of that color.';
          break;
        case 'chooseColorBounceAllCreatures':
          outText = "choose a color, then return all creatures of that color to their owners' hands.";
          break;
        case 'chooseColorTriggeringPlayerDiscardsAll':
          outText =
            'choose a color, then that player reveals their hand and discards all cards of that color.';
          break;
        case 'putCreatureFromHandToBattlefield':
          outText = 'you may put a creature card from your hand onto the battlefield.';
          break;
      }
      const actorWord = effect.cost === 'triggeringPlayerMayPayMana' ? 'the player does' : 'you do';
      return `${costText}. ${refWord} ${actorWord}, ${outText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO36A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 400-406 / 701.18 / 701.20: Impulse exile, graveyard recursion/reanimation,
   * blink, manifest, top-of-library reveals, clash, conditional draw/discard,
   * and optional targeted/sweep damage.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36aTriggerZoneAndCardFlow'),
      mode: z.enum([
        'exileTopPlayWhileControlSelf',
        'exileTopPlayThisTurn',
        'returnLandFromGraveyardTapped',
        'millOrSurveilThenReturnLandFromGraveyardTapped',
        'returnTargetFromGraveyardToBattlefield',
        'returnTargetFromGraveyardToHand',
        'exileTargetControllerGainsPowerLife',
        'blinkTargetOwnCreature',
        'blinkControlledNonlands',
        'exileTargetOpponentGraveyardCard',
        'manifestTopOfLibrary',
        'millDamageAndPutLandOrSagaToBattlefield',
        'putGraveyardLandsToBattlefieldTapped',
        'lookTopPutCreatureTappedAndAttacking',
        'discardThenDrawPerDiscardedThisTurn',
        'drawThenFillHandToCount',
        'mayDrawThenDiscardUnlessSelfEnteredThisTurn',
        'mayDrawCountersAndLoseSameLife',
        'mayCastSpellFromHandFree',
        'revealTopToHandLoseManaValueLife',
        'revealUntilLandPutToBattlefield',
        'clashWithDefendingPlayer',
        'mayTargetPlayerDraw',
        'mayTargetPlayerMill',
        'mayTargetPlayerDiscard',
        'maySelfDealDamageToTarget',
        'maySelfDealDamageToEachCreature',
        'gainLifeAndCounterIfTriggeringSubtype',
        'lookAtDefendingPlayersHand',
        'selfCopyTriggeringCreature',
        'counterThenDrawOrLoseLife',
        'drawIfTriggeringHasKeywordElsePutCounter',
      ]),
      amount: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      millCount: z.int().min(1).max(10).optional(),
      surveilCount: z.int().min(1).max(10).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      keyword: GrantableKeywordSchema.optional(),
      counter: CounterKindSchema.optional(),
      color: ColorSchema.optional(),
      fromAnyGraveyard: z.literal(true).optional(),
      fromHandOrGraveyard: z.literal(true).optional(),
      tapped: z.literal(true).optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const n = effect.amount ?? 1;
      const targetText = effect.target ? ctx.who(effect.target) : 'target creature';
      switch (effect.mode) {
        case 'exileTopPlayWhileControlSelf':
          return `Exile the top card of your library. You may play that card for as long as you control ${src}.`;
        case 'exileTopPlayThisTurn':
          return 'Exile the top card of your library. You may play that card this turn.';
        case 'returnLandFromGraveyardTapped':
          return `You may put a land card from ${effect.fromAnyGraveyard ? 'a graveyard' : effect.fromHandOrGraveyard ? 'your hand or graveyard' : 'your graveyard'} onto the battlefield tapped.`;
        case 'millOrSurveilThenReturnLandFromGraveyardTapped': {
          const lead =
            effect.surveilCount !== undefined
              ? `Surveil ${String(effect.surveilCount)}`
              : `Mill ${numberWord(effect.millCount ?? 3)} cards`;
          return `${lead}. Then you may return a land card from your graveyard to the battlefield tapped.`;
        }
        case 'returnTargetFromGraveyardToBattlefield':
          return `${effect.may ? 'You may return' : 'Return'} ${targetText} to the battlefield${effect.tapped ? ' tapped' : ''}.`;
        case 'returnTargetFromGraveyardToHand':
          return `${effect.may ? 'You may return' : 'Return'} ${targetText} to your hand.`;
        case 'exileTargetControllerGainsPowerLife':
          return `Exile ${targetText}. That creature's controller gains life equal to its power.`;
        case 'blinkTargetOwnCreature':
          return `Exile ${targetText}, then return it to the battlefield under your control.`;
        case 'blinkControlledNonlands':
          return "Exile any number of target nonland permanents you control, then return those cards to the battlefield under their owner's control.";
        case 'exileTargetOpponentGraveyardCard':
          return `Exile ${targetText}.`;
        case 'manifestTopOfLibrary':
          return 'Manifest the top card of your library.';
        case 'millDamageAndPutLandOrSagaToBattlefield':
          return 'You mill that many cards. You may put a Saga card and/or a land card from among them onto the battlefield.';
        case 'putGraveyardLandsToBattlefieldTapped':
          return 'Put them onto the battlefield tapped.';
        case 'lookTopPutCreatureTappedAndAttacking':
          return `Look at the top ${numberWord(n)} cards of your library. You may put a ${effect.subtype ? `${effect.subtype} ` : ''}creature card from among them onto the battlefield tapped and attacking. Put the rest on the bottom of your library in a random order.`;
        case 'discardThenDrawPerDiscardedThisTurn':
          return "Discard a card. Then draw a card for each card you've discarded this turn.";
        case 'drawThenFillHandToCount':
          return `Draw a card. Then if you have fewer than ${numberWord(n)} cards in hand, draw cards equal to the difference.`;
        case 'mayDrawThenDiscardUnlessSelfEnteredThisTurn':
          return `You may draw a card. If you do, discard a card unless ${src} entered this turn.`;
        case 'mayDrawCountersAndLoseSameLife':
          return `You may draw X cards, where X is the number of counters on ${src}. If you do, you lose X life.`;
        case 'mayCastSpellFromHandFree':
          return 'You may cast a spell from your hand without paying its mana cost.';
        case 'revealTopToHandLoseManaValueLife':
          return 'You may reveal the top card of your library and put it into your hand. If you do, you lose life equal to its mana value.';
        case 'revealUntilLandPutToBattlefield':
          return 'You may reveal cards from the top of your library until you reveal a land card. If you do, put that card onto the battlefield and put all other cards revealed this way into your graveyard.';
        case 'clashWithDefendingPlayer':
          return 'Clash with defending player.';
        case 'mayTargetPlayerDraw':
          return `You may have ${targetText} draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'mayTargetPlayerMill':
          return `You may have ${targetText} mill ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'mayTargetPlayerDiscard':
          return `You may have ${targetText} discard ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'maySelfDealDamageToTarget':
          return `${effect.may ? `You may have ${src} deal` : `${srcCap} deals`} ${String(n)} damage to ${targetText}.`;
        case 'maySelfDealDamageToEachCreature':
          return `${effect.may ? `You may have ${src} deal` : `${srcCap} deals`} ${String(n)} damage to each creature.`;
        case 'gainLifeAndCounterIfTriggeringSubtype':
          return `You gain ${String(effect.life ?? 1)} life. If it's ${withIndefiniteArticle(effect.subtype ?? 'Spider')}, put a +1/+1 counter on it.`;
        case 'lookAtDefendingPlayersHand':
          return "You may look at defending player's hand.";
        case 'selfCopyTriggeringCreature':
          return `${srcCap} becomes a copy of that creature, except it has this ability.`;
        case 'counterThenDrawOrLoseLife':
          return `You draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and each opponent loses ${String(effect.life ?? 1)} life.`;
        case 'drawIfTriggeringHasKeywordElsePutCounter': {
          const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'flying'];
          const cn = COUNTER_DECLARATIONS[effect.counter ?? 'flying'].printName;
          return `Draw a card if it has ${kw}. Otherwise, put ${withIndefiniteArticle(cn)} counter on it.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO36A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
