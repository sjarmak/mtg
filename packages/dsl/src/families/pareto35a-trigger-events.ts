/**
 * Pareto 35A general CR-faithful effect family for high-frequency `trigger.event`
 * templates across attack, combat-damage, cast, dies, leaves, sacrifice, draw,
 * discard, life, and counter event triggers:
 * - `triggerOptionalSacrificeOrCostAction`: CR 603.12 / 118.12 optional sacrifice,
 *   mana, energy, discard, or counter-removal cost with reflexive/conditional outcome.
 * - `triggerCompoundSelfAction`: CR 603.2 multi-clause self/player trigger payloads
 *   (counter + gain/draw/untap/mana/scry, loot, impulse exile, subtype/team pump,
 *   blink, non-+1/+1 counter placement/removal, monarch).
 * - `triggerEventRefAction`: CR 603.2 actions referencing the triggering event,
 *   permanent, spell, card, or player (land bounce, power burn, tax burn, spell
 *   copy/counter, graveyard return/bottom, counter doubling, dynamic scaling,
 *   tap-any-number scaling, look-top selection, combat/extra-combat triggers).
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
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

const ALL_TRIGGER_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetPermanent',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'noTarget',
] as const;

export const pareto35aTriggerEventsFamily = [
  /**
   * CR 603.12 / 118.12: "You may <cost>. If/When you do, <outcome>."
   * Generalized optional sacrifice, mana, energy, discard, or counter-removal trigger action.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggerOptionalSacrificeOrCostAction'),
      cost: z.enum([
        'sacrificeAnotherCreature',
        'sacrificeAnotherArtifactOrCreature',
        'sacrificeArtifact',
        'sacrificeSubtype',
        'sacrificeSelf',
        'sacrificeArtifactOrDiscardCard',
        'payMana',
        'payEnergy',
        'payManaAndDiscardCard',
        'discardCard',
        'discardHand',
        'removeSelfCounters',
      ]),
      costSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      costMana: ManaCostSchema.optional(),
      costCounter: CounterKindSchema.optional(),
      costAmount: z.int().min(1).max(20).optional(),
      outcome: z.enum([
        'pumpSelfUntilEot',
        'grantSelfKeywordsUntilEot',
        'selfUnblockableUntilEot',
        'putCountersOnSelf',
        'putCounterOnSelfAndGrantKeywordsUntilEot',
        'drawAndPutCounterOnSelf',
        'drawAndPumpSelfUntilEot',
        'drawAndSelfUnblockableUntilEot',
        'drawCards',
        'drawThenDiscard',
        'drawEqualToDiscarded',
        'scry',
        'surveil',
        'pumpAttackingCreaturesAndKeywordsUntilEot',
        'pumpControlledCreaturesPerHistoricUntilEot',
        'destroyTarget',
        'tapTarget',
        'tapOrUntapTarget',
        'targetCantBlockUntilEot',
        'targetUnblockableUntilEot',
        'pumpAndGrantTargetKeywordsUntilEot',
        'grantTargetKeywordsUntilEot',
        'gainControlOfTarget',
        'targetPlayerLosesLifeAndYouGain',
        'triggeringPlayerDiscards',
        'defendingPlayerDiscards',
        'putCounterOnTriggeringCreature',
        'returnTriggeringCardFromGraveyardToBattlefield',
        'returnTriggeringCardFromGraveyardToHand',
        'copyTriggeringSpell',
        'millAndPutPermanentToHand',
        'exileSelfReturnTransformed',
        'putCountersEqualToEventAmountOnTarget',
        'searchTriggeringPlayerLibraryAndExile',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      counter: CounterKindSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      bonusSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      mayOutcome: z.literal(true).optional(),
      reflexiveWord: z.enum(['if', 'when']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const refWord = effect.reflexiveWord === 'when' ? 'When' : 'If';
      const n = effect.amount ?? 1;
      const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      const kwText = (effect.keywords ?? ['firstStrike'])
        .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
        .join(' and ');
      let costText: string;
      switch (effect.cost) {
        case 'sacrificeAnotherCreature':
          costText = 'You may sacrifice another creature';
          break;
        case 'sacrificeAnotherArtifactOrCreature':
          costText = 'You may sacrifice another artifact or creature';
          break;
        case 'sacrificeArtifact':
          costText = 'You may sacrifice an artifact';
          break;
        case 'sacrificeSubtype':
          costText = `You may sacrifice ${withIndefiniteArticle(effect.costSubtype ?? 'Food')}`;
          break;
        case 'sacrificeSelf':
          costText = `You may sacrifice ${src}`;
          break;
        case 'sacrificeArtifactOrDiscardCard':
          costText = 'You may sacrifice an artifact or discard a card';
          break;
        case 'payMana':
          costText = `You may pay ${effect.costMana ? formatManaCost(effect.costMana) : '{1}'}`;
          break;
        case 'payEnergy':
          costText = `You may pay ${'{E}'.repeat(effect.costAmount ?? 1)}`;
          break;
        case 'payManaAndDiscardCard':
          costText = `You may pay ${effect.costMana ? formatManaCost(effect.costMana) : '{1}'} and discard a card`;
          break;
        case 'discardCard':
          costText = 'You may discard a card';
          break;
        case 'discardHand':
          costText = 'You may discard all the cards in your hand';
          break;
        case 'removeSelfCounters': {
          const cCnt = effect.costAmount ?? 1;
          const cName = COUNTER_DECLARATIONS[effect.costCounter ?? 'plusOnePlusOne'].printName;
          costText = `You may remove ${cCnt === 1 ? withIndefiniteArticle(cName) : `${numberWord(cCnt)} ${cName}`} ${cCnt === 1 ? 'counter' : 'counters'} from ${src}`;
          break;
        }
      }
      let outText: string;
      switch (effect.outcome) {
        case 'pumpSelfUntilEot':
          outText = `${src} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn.`;
          break;
        case 'grantSelfKeywordsUntilEot':
          outText = `${src} gains ${kwText} until end of turn.`;
          break;
        case 'selfUnblockableUntilEot':
          outText = `${src} can't be blocked this turn.`;
          break;
        case 'putCountersOnSelf':
          outText = `put ${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'} on ${src}.`;
          break;
        case 'putCounterOnSelfAndGrantKeywordsUntilEot':
          outText = `put ${withIndefiniteArticle(cn)} counter on ${src} and it gains ${kwText} until end of turn.`;
          break;
        case 'drawAndPutCounterOnSelf':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and put ${withIndefiniteArticle(cn)} counter on ${src}.`;
          break;
        case 'drawAndPumpSelfUntilEot':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and ${src} gets ${formatSigned(effect.power ?? 2)}/${formatSigned(effect.toughness ?? 0)} until end of turn.`;
          break;
        case 'drawAndSelfUnblockableUntilEot':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and ${src} can't be blocked this turn.`;
          break;
        case 'drawCards':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
          break;
        case 'drawThenDiscard':
          outText = `draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}, then discard a card.`;
          break;
        case 'drawEqualToDiscarded':
          outText = 'draw that many cards.';
          break;
        case 'scry':
          outText = `scry ${String(n)}.`;
          break;
        case 'surveil':
          outText = `surveil ${String(n)}.`;
          break;
        case 'pumpAttackingCreaturesAndKeywordsUntilEot':
          outText = `attacking creatures get ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} and gain ${kwText} until end of turn.`;
          break;
        case 'pumpControlledCreaturesPerHistoricUntilEot':
          outText =
            'creatures you control get +X/+X until end of turn, where X is the number of historic permanents you control.';
          break;
        case 'destroyTarget':
          outText = `destroy ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
          break;
        case 'tapTarget':
          outText = `tap ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
          break;
        case 'tapOrUntapTarget':
          outText = `${effect.mayOutcome ? 'you may ' : ''}tap or untap ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
          break;
        case 'targetCantBlockUntilEot':
          outText = `${effect.target ? ctx.who(effect.target) : 'target creature'} can't block this turn.`;
          break;
        case 'targetUnblockableUntilEot':
          outText = `${effect.target ? ctx.who(effect.target) : 'target creature'} can't be blocked this turn.`;
          break;
        case 'pumpAndGrantTargetKeywordsUntilEot':
          outText = `${effect.target ? ctx.who(effect.target) : 'target creature'} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 0)} and gains ${kwText} until end of turn.`;
          break;
        case 'grantTargetKeywordsUntilEot':
          outText = `${effect.target ? ctx.who(effect.target) : 'target creature'} gains ${kwText} until end of turn.`;
          break;
        case 'gainControlOfTarget':
          outText = `gain control of ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
          break;
        case 'targetPlayerLosesLifeAndYouGain':
          outText = `${effect.target ? ctx.who(effect.target) : 'target player'} loses ${String(n)} life and you gain ${String(n)} life.`;
          break;
        case 'triggeringPlayerDiscards':
          outText = `that player discards ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
          break;
        case 'defendingPlayerDiscards':
          outText = `defending player discards ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
          break;
        case 'putCounterOnTriggeringCreature':
          outText = `put ${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'} on it.`;
          break;
        case 'returnTriggeringCardFromGraveyardToBattlefield':
          outText = 'return that card to the battlefield.';
          break;
        case 'returnTriggeringCardFromGraveyardToHand':
          outText = 'return that card from your graveyard to your hand.';
          break;
        case 'copyTriggeringSpell':
          outText = 'copy that spell. You may choose new targets for the copy.';
          break;
        case 'millAndPutPermanentToHand':
          outText = `mill ${numberWord(n)} cards. You may put a permanent card from among them into your hand.`;
          break;
        case 'exileSelfReturnTransformed':
          outText = `exile ${src}, then return it to the battlefield transformed under its owner's control.`;
          break;
        case 'putCountersEqualToEventAmountOnTarget':
          outText = `put ${withIndefiniteArticle(cn)} counter on ${effect.target ? ctx.who(effect.target) : 'target creature'} for each 1 life you gained.`;
          break;
        case 'searchTriggeringPlayerLibraryAndExile':
          outText = "search that player's library for a card and exile it, then the player shuffles.";
          break;
      }
      return `${costText}. ${refWord} you do, ${outText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_TRIGGER_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 603.2: Multi-clause self/player trigger payloads (counter + gain/draw/untap/mana/scry,
   * loot, impulse exile, subtype/team pump, blink, non-+1/+1 counters, monarch).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggerCompoundSelfAction'),
      mode: z.enum([
        'putCounterOnSelfAndGainLife',
        'putCounterOnSelfAndDraw',
        'putCounterOnSelfAndUntapSelf',
        'putCounterOnSelfAndAddMana',
        'putCounterOnSelfThenScry',
        'scryAndPutCounterOnSelf',
        'scryThenDraw',
        'drawAndLoseLife',
        'eachOpponentLosesLifeAndDraw',
        'drawAndSelfUnblockableUntilEot',
        'mayDrawThenDiscard',
        'mayDrawPowerThenDiscardSame',
        'dealDamageToTargetAndGainLife',
        'exileTopPlayUntilNextEndStep',
        'exileTopPlayUntilEndOfNextTurn',
        'exileTopPlayThisTurn',
        'mayExileTriggeringCardAndPlayThisTurn',
        'putCountersOnEachControlledSubtype',
        'pumpControlledSubtypesAndKeywordsUntilEot',
        'grantControlledWithCountersKeywordsUntilEot',
        'targetUnblockableUntilEot',
        'blinkUpToOneOtherControlledCreature',
        'removeCounterFromSelf',
        'putCounterOnSelf',
        'becomeMonarch',
        'gainLifeAndMayDraw',
      ]),
      amount: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      cards: z.int().min(1).max(10).optional(),
      scry: z.int().min(1).max(10).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      counter: CounterKindSchema.optional(),
      mana: ManaCostSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      other: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const n = effect.amount ?? 1;
      const life = effect.life ?? 1;
      const cards = effect.cards ?? 1;
      const scry = effect.scry ?? 1;
      const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      const cntPhrase = `${n === 1 ? withIndefiniteArticle(cn) : `${numberWord(n)} ${cn}`} ${n === 1 ? 'counter' : 'counters'}`;
      const kwText = (effect.keywords ?? ['flying'])
        .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
        .join(' and ');
      switch (effect.mode) {
        case 'putCounterOnSelfAndGainLife':
          return `Put ${cntPhrase} on ${src} and you gain ${String(life)} life.`;
        case 'putCounterOnSelfAndDraw':
          return `Put ${cntPhrase} on ${src} and draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}.`;
        case 'putCounterOnSelfAndUntapSelf':
          return `Put ${cntPhrase} on ${src} and untap it.`;
        case 'putCounterOnSelfAndAddMana':
          return `Put ${cntPhrase} on ${src} and add ${effect.mana ? formatManaCost(effect.mana) : '{R}'}.`;
        case 'putCounterOnSelfThenScry':
          return `Put ${cntPhrase} on ${src}, then scry ${String(scry)}.`;
        case 'scryAndPutCounterOnSelf':
          return `Scry ${String(scry)} and put ${cntPhrase} on ${src}.`;
        case 'scryThenDraw':
          return `Scry ${String(scry)}, then draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}.`;
        case 'drawAndLoseLife':
          return `You draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`} and you lose ${String(life)} life.`;
        case 'eachOpponentLosesLifeAndDraw':
          return `Each opponent loses ${String(life)} life and you draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}.`;
        case 'drawAndSelfUnblockableUntilEot':
          return `Draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}. ${srcCap} can't be blocked this turn.`;
        case 'mayDrawThenDiscard':
          return `You may draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}. If you do, discard a card.`;
        case 'mayDrawPowerThenDiscardSame':
          return `You may draw cards equal to ${src}'s power. If you do, discard that many cards.`;
        case 'dealDamageToTargetAndGainLife':
          return `${srcCap} deals ${String(n)} damage to ${effect.target ? ctx.who(effect.target) : 'any target'} and you gain ${String(life)} life.`;
        case 'exileTopPlayUntilNextEndStep':
          return 'Exile the top card of your library. You may play that card until your next end step.';
        case 'exileTopPlayUntilEndOfNextTurn':
          return 'Exile the top card of your library. You may play it until the end of your next turn.';
        case 'exileTopPlayThisTurn':
          return 'Exile the top card of your library. You may play that card this turn.';
        case 'mayExileTriggeringCardAndPlayThisTurn':
          return 'You may exile that card from your graveyard. If you do, you may play that card this turn.';
        case 'putCountersOnEachControlledSubtype': {
          const subs = (effect.subtypes ?? ['Merfolk']).join(' and/or ');
          return `Put ${cntPhrase} on each ${effect.other ? 'other ' : ''}${subs} you control.`;
        }
        case 'pumpControlledSubtypesAndKeywordsUntilEot': {
          const subs =
            effect.subtypes && effect.subtypes.length > 0
              ? `${effect.subtypes.map((s) => `${s}s`).join(' and ')} you control`
              : 'creatures you control';
          const pt = `${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)}`;
          return effect.keywords && effect.keywords.length > 0
            ? `${cap(subs)} get ${pt} and gain ${kwText} until end of turn.`
            : `${cap(subs)} get ${pt} until end of turn.`;
        }
        case 'grantControlledWithCountersKeywordsUntilEot':
          return `Creatures you control with counters on them gain ${kwText} until end of turn.`;
        case 'targetUnblockableUntilEot':
          return `${cap(effect.target ? ctx.who(effect.target) : 'target creature')} can't be blocked this turn.`;
        case 'blinkUpToOneOtherControlledCreature':
          return `Exile ${effect.target ? ctx.who(effect.target) : 'up to one other target creature you control'}, then return that card to the battlefield under its owner's control.`;
        case 'removeCounterFromSelf':
          return `Remove ${cntPhrase} from ${src}.`;
        case 'putCounterOnSelf':
          return `Put ${cntPhrase} on ${src}.`;
        case 'becomeMonarch':
          return 'You become the monarch.';
        case 'gainLifeAndMayDraw':
          return `You gain ${String(life)} life and you may draw ${cards === 1 ? 'a card' : `${numberWord(cards)} cards`}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_TRIGGER_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * CR 603.2: Trigger actions referencing the triggering event, permanent, spell,
   * card, or player (land bounce, power burn, tax burn, spell copy/counter,
   * graveyard return/bottom, counter doubling, dynamic scaling, tap-any-number,
   * look-top selection, combat/extra-combat triggers).
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggerEventRefAction'),
      mode: z.enum([
        'triggeringPlayerReturnsLandToHand',
        'dealSelfPowerDamageToTriggeringPlayer',
        'dealDamageToTriggeringPlayerUnlessPays',
        'triggeringCreatureControllerLosesLifeAndYouGain',
        'copyTriggeringSpell',
        'counterTriggeringSpell',
        'returnTriggeringCardToOwnerHand',
        'putTriggeringCardOnBottomOfLibrary',
        'doubleCountersOnTriggeringCreature',
        'gainLifeEqualToTriggeringToughness',
        'gainLifeEqualToEventAmount',
        'putCounterOnEachAttackingTriggeringCreature',
        'returnTriggeringCreatureToOwnerControlAndDraw',
        'untapTriggeringCreatureAndAdditionalCombatIfFirst',
        'pumpTriggeringCreatureAndTapTarget',
        'untapControlledCreaturesAndAdditionalCombat',
        'putCounterOnTriggeringAndSurveilCounters',
        'dealDamagePerEquippedToDefendingPlayer',
        'pumpSelfPerControlledSubtypeUntilEot',
        'pumpTargetPerAttackingCreaturesUntilEot',
        'tapAnyNumberUntappedToPumpOrDraw',
        'lookTopPutMatchingToBattlefieldOrHand',
        'grantControlledHexproofUntilEot',
        'dealDamageToEachNonflyingDefendingCreature',
        'blockingCreatureGetsPumpUntilEot',
      ]),
      amount: z.int().min(1).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      counter: CounterKindSchema.optional(),
      mana: ManaCostSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      cardType: z.enum(['land', 'creature', 'artifact', 'enchantment', 'permanent']).optional(),
      destination: z.enum(['battlefield', 'hand']).optional(),
      tapped: z.literal(true).optional(),
      modifiedOnly: z.literal(true).optional(),
      may: z.literal(true).optional(),
      tapAction: z.enum(['pumpSelf', 'draw']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const n = effect.amount ?? 1;
      const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      switch (effect.mode) {
        case 'triggeringPlayerReturnsLandToHand':
          return "That player returns a land they control to its owner's hand.";
        case 'dealSelfPowerDamageToTriggeringPlayer':
          return `${srcCap} deals damage equal to its power to that player.`;
        case 'dealDamageToTriggeringPlayerUnlessPays':
          return `${srcCap} deals ${String(n)} damage to that player unless they pay ${effect.mana ? formatManaCost(effect.mana) : '{2}'}.`;
        case 'triggeringCreatureControllerLosesLifeAndYouGain':
          return `That creature's controller loses ${String(n)} life and you gain ${String(effect.life ?? n)} life.`;
        case 'copyTriggeringSpell':
          return 'Copy that spell. You may choose new targets for the copy.';
        case 'counterTriggeringSpell':
          return 'Counter that spell.';
        case 'returnTriggeringCardToOwnerHand':
          return "Return that card to its owner's hand.";
        case 'putTriggeringCardOnBottomOfLibrary':
          return "Put it on the bottom of its owner's library.";
        case 'doubleCountersOnTriggeringCreature':
          return `Double the number of ${cn} counters on it.`;
        case 'gainLifeEqualToTriggeringToughness':
          return 'You gain life equal to its toughness.';
        case 'gainLifeEqualToEventAmount':
          return 'You gain that much life.';
        case 'putCounterOnEachAttackingTriggeringCreature':
          return `Put ${withIndefiniteArticle(cn)} counter on each of them.`;
        case 'returnTriggeringCreatureToOwnerControlAndDraw':
          return "Return it to the battlefield under its owner's control and you draw a card.";
        case 'untapTriggeringCreatureAndAdditionalCombatIfFirst':
          return "Untap it. If it's the first combat phase of the turn, there is an additional combat phase after this phase.";
        case 'pumpTriggeringCreatureAndTapTarget':
          return `It gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn. Tap ${effect.target ? ctx.who(effect.target) : 'up to one target creature defending player controls'}.`;
        case 'untapControlledCreaturesAndAdditionalCombat':
          return `Untap all ${effect.modifiedOnly ? 'modified ' : ''}creatures you control. After this phase, there is an additional combat phase.`;
        case 'putCounterOnTriggeringAndSurveilCounters':
          return `Put ${withIndefiniteArticle(cn)} counter on it. Then surveil X, where X is the number of counters on it.`;
        case 'dealDamagePerEquippedToDefendingPlayer':
          return `${srcCap} deals damage equal to the number of equipped creatures you control to defending player.`;
        case 'pumpSelfPerControlledSubtypeUntilEot':
          return `${srcCap} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 0)} until end of turn for each ${effect.subtype ?? 'Locus'} you control.`;
        case 'pumpTargetPerAttackingCreaturesUntilEot':
          return `${cap(effect.target ? ctx.who(effect.target) : 'target creature')} gets +X/+X until end of turn, where X is the number of attacking creatures.`;
        case 'tapAnyNumberUntappedToPumpOrDraw': {
          const noun = effect.subtype ? `${effect.subtype}s` : 'creatures';
          const follow =
            effect.tapAction === 'draw'
              ? `Draw a card for each ${effect.subtype ?? 'creature'} tapped this way.`
              : `${srcCap} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn for each ${effect.subtype ?? 'creature'} tapped this way.`;
          return `You may tap any number of untapped ${noun} you control. ${follow}`;
        }
        case 'lookTopPutMatchingToBattlefieldOrHand': {
          const ct = effect.cardType ?? 'land';
          const dest =
            effect.destination === 'hand'
              ? 'into your hand'
              : `onto the battlefield${effect.tapped ? ' tapped' : ''}`;
          return `Look at the top ${numberWord(n)} cards of your library. You may put ${withIndefiniteArticle(ct)} card from among them ${dest}. Put the rest on the bottom of your library in a random order.`;
        }
        case 'grantControlledHexproofUntilEot':
          return "Creatures you control can't be the targets of spells or abilities your opponents control this turn.";
        case 'dealDamageToEachNonflyingDefendingCreature':
          return `${effect.may ? `You may have ${src} deal` : `${srcCap} deals`} ${String(n)} damage to each creature without flying defending player controls.`;
        case 'blockingCreatureGetsPumpUntilEot':
          return `The blocking creature gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_TRIGGER_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
