/**
 * Pareto 43C — CR-faithful parameterized DSL effect family for high-yield
 * `trigger.event` clusters across Scryfall Paper 30k and the Pinned Catalog:
 * - `pareto43cTriggerAttackAction`: attack, unblocked, saddle, and combat/damage
 *   trigger responses.
 * - `pareto43cTriggerCastAction`: spell-cast copy, scaled counter/damage/control,
 *   and cast-flow trigger responses.
 * - `pareto43cTriggerEntersAndDies`: battlefield entry, death/reanimation,
 *   reveal-until-creature, and leaves-battlefield/graveyard trigger responses.
 * - `pareto43cTriggerInteractionAndState`: target-triggered, counter-placement,
 *   life-change, mill, discard/cycle, tap/untap, sacrifice, scry, face-up,
 *   day/night, dilemma, clash, crime, block, and crew trigger responses.
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO43C_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetCreatureDefendingPlayerControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetNonlandPermanentOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

const SourceNounSchema = z.enum([
  'creature',
  'artifact',
  'enchantment',
  'permanent',
  'planeswalker',
  'cardName',
  'shortName',
]);

type SourceNoun43c = z.infer<typeof SourceNounSchema>;

const ManaCostTextSchema = z.string().regex(/^(?:\{(?:[0-9]+|X|[WUBRGCSE]|[WUBRG]\/[WUBRG])\})+$/u);
const CounterNameSchema = z.string().regex(/^[a-z][a-z +1/-]{0,24}$/u);
const SubtypeTextSchema = z.string().regex(SUBTYPE_PATTERN);

function sourceLabel(noun: SourceNoun43c | undefined, cardName: string): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'shortName') {
    const comma = cardName.indexOf(',');
    if (comma > 0) return cardName.slice(0, comma);
    const theIdx = cardName.indexOf(' the ');
    if (theIdx > 0) return cardName.slice(0, theIdx);
    return cardName;
  }
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  if (noun === 'planeswalker') return 'this planeswalker';
  return 'this creature';
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function pluralCount(n: number, singular: string, plural: string): string {
  return n === 1 ? `a ${singular}` : `${numberWord(n)} ${plural}`;
}

function pluralArtCount(n: number, singular: string, plural: string): string {
  if (n === 1) {
    const art = /^[aeiou]/iu.test(singular) ? 'an' : 'a';
    return `${art} ${singular}`;
  }
  return `${numberWord(n)} ${plural}`;
}

export const pareto43cTriggerEventFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43cTriggerAttackAction'),
      mode: z.enum([
        'triggeringAttackerBuff',
        'triggeringAttackerKeyword',
        'triggeringAttackerDoubleCounters',
        'triggeringAttackerSharedTypeBuff',
        'triggeringAttackerDealsEachOpponentDamage',
        'sourceDealsDamageToAttackedPlayerOrPw',
        'sourceDealsDamageToTriggeringAttacker',
        'selfStunUnlessControlsOtherSubtype',
        'selfUnblockableIfDefendingMostLife',
        'selfUnblockableThisCombat',
        'doubleEquippedPowerUntilEot',
        'attackingTeamSubtypeOrChosenBuff',
        'attackingTeamToriBonus',
        'payManaBuffAttackingOpponents',
        'saddledTeamCountersAndLife',
        'saddledCountersOnMountsOrVehicles',
        'doubleControlledToughnessIfInitiative',
        'addLoyaltyToEachControlledPlaneswalker',
        'searchBasicLandsPerAttacker',
        'damageAndScryPerTappedArtifacts',
        'lootThenCounterIfNonland',
        'lookTopRevealCreatureToHand',
        'attackingPlayerCreatesTreasure',
        'attackingPlayerDrawsIfCondition',
        'attackingPlayerDrawsAndPutTwoCounters',
        'attackingPlayerChoosesAttackerBuff',
        'drainAttackedOwnerLife',
        'sacTokenOrLandGainLife',
        'exileTopTakeDamagePlayThisTurn',
        'removeCountersDrawAndLoseLife',
        'discardHandDrawPerAttackedPlayer',
        'sacCreatureDamageEqualPower',
        'sacCreatureSetTeamBasePtToMv',
        'payDiscardDamageEqualMv',
        'discardDebuffEqualArtifacts',
        'payManaPutHandCreatureAttacking',
        'sacBloodPutSubtypeAttackingIndestructible',
        'payManaReanimateAttackingFinality',
        'tapSubtypeReanimateCreatureMvMax',
        'reanimateArtifactLeqAttackerPower',
        'reanimateCreatureMvMaxIfDungeon',
        'reanimateCreatureAttackingConditionalExile',
        'defendingChoosesGyCreatureReturnVampire',
        'extraCombatUntapAttackersIfFirst',
        'revealUntilCreatureAttacking',
        'unblockableAttackerBounceEndStep',
        'untapUnblockableAttackerIfLoyalty',
        'grantFirstOrDoubleStrikeByCounters',
        'nextSpellCostsLessThisTurn',
        'castTargetArtifactFromGraveyardThisTurn',
        'returnTargetArtifactFromGraveyard',
        'tapStunThenRemoveStunToDraw',
        'exileTopXPlayAndEndStepDamage',
        'putBlightCounterTransformLandToWastes',
        'mutualLootCounterIfGreatestMv',
        'exileTopPlayableThisTurn',
        'drawDiffHandOrPutCreatureFromHand',
        'payManaDoubleAllCountersOnTargets',
        'exileGyLegendaryWithDiscoveryPlayable',
        'unblockedNoDamageDefendingLosesLife',
        'unblockedLookDefendingTopMayBottom',
        'unblockedExileGyCreaturesGainLifeNoDamage',
        'unblockedDefendingRevealsHandNoDamage',
        'combatDamagePoisonCounters',
        'combatDamageMillAndDrawIfCreature',
        'combatDamageExileDamagedTopPlayable',
        'combatDamagePutHandPermanentLeqDamage',
        'combatDamageReanimateNonlandMvMax',
        'combatDamageTapAndStunAttackers',
        'combatDamageTapHoldWhileControlled',
        'combatDamageGainControlNoncreatureNonland',
        'combatDamageCastHandSorceryLeqDamageFree',
        'damageDestroyTargetLand',
        'damageExileTopPlayUntilNextEndStep',
        'damageRevealHandSixMvsLoseGame',
        'damageReceivedPutCountersOnSelf',
        'damageToYouDealDamageToSourceController',
        'spellDamageToSelfDealToController',
        'spellSingleTargetDamageToEachOpponent',
        'damageToYouControllerSacrificesPermanent',
        'spellDamageReturnSelfFromGyWithHaste',
        'damageExileThatManyTopPlayNextTurn',
        'combatDamageDrawCard',
        'combatDamagePutCounterAndDraw',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(30).optional(),
      secondAmount: z.int().min(1).max(30).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      subtype: SubtypeTextSchema.optional(),
      counterName: CounterNameSchema.optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      costMana: ManaCostTextSchema.optional(),
      may: z.literal(true).optional(),
      includePlaneswalker: z.literal(true).optional(),
      freeCast: z.literal(true).optional(),
      anyColorMana: z.literal(true).optional(),
      duration: z.enum(['thisTurn', 'untilNextEndStep', 'asLongAsExiled']).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'triggeringAttackerBuff':
          return `it gets ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 1)} until end of turn.`;
        case 'triggeringAttackerKeyword':
          return `that creature gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'trample']} until end of turn.`;
        case 'triggeringAttackerDoubleCounters':
          return 'double the number of +1/+1 counters on it.';
        case 'triggeringAttackerSharedTypeBuff':
          return `it gets ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn for each other attacking creature that shares a creature type with it.`;
        case 'triggeringAttackerDealsEachOpponentDamage':
          return `that creature deals ${String(effect.amount ?? 1)} damage to each opponent.`;
        case 'sourceDealsDamageToAttackedPlayerOrPw':
          return `${self} deals ${String(effect.amount ?? 1)} damage to the player or planeswalker that creature is attacking.`;
        case 'sourceDealsDamageToTriggeringAttacker':
          return `${self} deals ${String(effect.amount ?? 1)} damage to it.`;
        case 'selfStunUnlessControlsOtherSubtype':
          return `if you don't control another ${effect.subtype ?? 'Dinosaur'}, put a stun counter on it.`;
        case 'selfUnblockableIfDefendingMostLife':
          return "if defending player has the most life or is tied for most life, it can't be blocked this turn.";
        case 'selfUnblockableThisCombat':
          return "this creature can't be blocked this combat.";
        case 'doubleEquippedPowerUntilEot':
          return 'double its power until end of turn.';
        case 'attackingTeamSubtypeOrChosenBuff':
          if (effect.subtype !== undefined) {
            return `other ${effect.subtype}s you control get +X/+X until end of turn, where X is the number of ${effect.subtype}s you control.`;
          }
          return `creatures of the creature type of your choice get ${formatSigned(effect.powerDelta ?? 3)}/${formatSigned(effect.toughnessDelta ?? 3)} until end of turn.`;
        case 'attackingTeamToriBonus':
          return 'all other attacking creatures you control get +1/+1 until end of turn. Other red attacking creatures you control gain trample until end of turn. Untap each other white attacking creature you control.';
        case 'payManaBuffAttackingOpponents':
          return `you may pay ${effect.costMana ?? '{1}{R}'}. If you do, creatures attacking your opponents and/or planeswalkers they control get ${formatSigned(effect.powerDelta ?? 2)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn.`;
        case 'saddledTeamCountersAndLife':
          return 'put a +1/+1 counter on each other creature you control. You gain 1 life for each of those creatures.';
        case 'saddledCountersOnMountsOrVehicles':
          return `put a +1/+1 counter on each of up to ${numberWord(effect.amount ?? 2)} target Mounts and/or Vehicles.`;
        case 'doubleControlledToughnessIfInitiative':
          return 'if you have the initiative, double the toughness of each creature you control until end of turn.';
        case 'addLoyaltyToEachControlledPlaneswalker':
          return 'put a loyalty counter on each planeswalker you control.';
        case 'searchBasicLandsPerAttacker':
          return 'search your library for up to that many basic land cards, put them onto the battlefield tapped, then shuffle.';
        case 'damageAndScryPerTappedArtifacts':
          return `${self} deals X damage to any target and you scry X, where X is the number of tapped artifacts you control.`;
        case 'lootThenCounterIfNonland':
          return 'draw a card, then discard a card. When you discard a nonland card this way, put a +1/+1 counter on target creature you control.';
        case 'lookTopRevealCreatureToHand':
          return `look at the top ${numberWord(effect.amount ?? 5)} cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`;
        case 'attackingPlayerCreatesTreasure':
          return 'that attacking player creates a Treasure token.';
        case 'attackingPlayerDrawsIfCondition':
          return 'the attacking player draws a card.';
        case 'attackingPlayerDrawsAndPutTwoCounters':
          return 'that attacking player draws a card and you put two +1/+1 counters on a creature you control.';
        case 'attackingPlayerChoosesAttackerBuff':
          return `that player chooses an attacking creature. It gets ${formatSigned(effect.powerDelta ?? 2)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn.`;
        case 'drainAttackedOwnerLife':
          return `you gain ${String(effect.amount ?? 2)} life and that player loses ${String(effect.secondAmount ?? effect.amount ?? 2)} life.`;
        case 'sacTokenOrLandGainLife':
          return `you may sacrifice a token or a land. If you do, you gain ${String(effect.amount ?? 3)} life.`;
        case 'exileTopTakeDamagePlayThisTurn':
          return `exile the top card of your library. ${self} deals damage to you equal to that card's mana value. You may play it this turn.`;
        case 'removeCountersDrawAndLoseLife': {
          const n = effect.amount ?? 3;
          return `you may remove ${numberWord(n)} ${effect.counterName ?? 'feeding'} counters from it. If you do, you draw ${numberWord(n)} cards and you lose ${String(effect.secondAmount ?? n)} life.`;
        }
        case 'discardHandDrawPerAttackedPlayer':
          return 'you may discard your hand. If you do, draw a card for each player being attacked.';
        case 'sacCreatureDamageEqualPower':
          return effect.subtype !== undefined
            ? `you may sacrifice another creature. When you do, ${self} deals damage equal to the sacrificed creature's power to any target. If the sacrificed creature was a ${effect.subtype}, ${self} deals twice that much damage instead.`
            : `you may sacrifice another creature. When you do, ${self} deals damage equal to the sacrificed creature's power to any target.`;
        case 'sacCreatureSetTeamBasePtToMv':
          return "you may sacrifice another creature. If you do, creatures you control have base power and toughness X/X until end of turn, where X is the sacrificed creature's mana value.";
        case 'payDiscardDamageEqualMv':
          return `you may pay ${effect.costMana ?? '{1}{R}'} and discard a card. If you do, ${self} deals damage to target creature or planeswalker equal to the discarded card's mana value.`;
        case 'discardDebuffEqualArtifacts':
          return 'you may discard a card. When you do, target creature defending player controls gets -X/-X until end of turn, where X is the number of artifacts you control plus the number of artifact cards in your graveyard.';
        case 'payManaPutHandCreatureAttacking':
          return `you may pay ${effect.costMana ?? '{5}{R}{G}'}. If you do, you may put a creature card from your hand onto the battlefield tapped and attacking.`;
        case 'sacBloodPutSubtypeAttackingIndestructible':
          return `you may sacrifice ${numberWord(effect.amount ?? 2)} Blood tokens. If you do, you may put a ${effect.subtype ?? 'Vampire'} card from your hand onto the battlefield tapped and attacking. It gains indestructible until end of turn.`;
        case 'payManaReanimateAttackingFinality':
          return `you may pay ${effect.costMana ?? '{3}{B}'}. When you do, return target creature card from your graveyard to the battlefield tapped and attacking with a finality counter on it.`;
        case 'tapSubtypeReanimateCreatureMvMax':
          return `you may tap another untapped ${effect.subtype ?? 'Merfolk'} you control. When you do, return target creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from your graveyard to the battlefield.`;
        case 'reanimateArtifactLeqAttackerPower':
          return 'return target artifact card from your graveyard to the battlefield if its mana value is less than or equal to their total power.';
        case 'reanimateCreatureMvMaxIfDungeon':
          return `return up to one creature card with mana value ${String(effect.maxManaValue ?? 3)} or less from your graveyard to the battlefield if you've completed a dungeon.`;
        case 'reanimateCreatureAttackingConditionalExile':
          return `return target creature card from your graveyard to the battlefield tapped and attacking. It gains "When you don't control a legendary ${effect.subtype ?? 'Vampire'}, exile this creature."`;
        case 'defendingChoosesGyCreatureReturnVampire':
          return `defending player chooses a nonlegendary creature card in your graveyard. You return that card to the battlefield with an additional +1/+1 counter on it. The creature is a ${effect.subtype ?? 'Vampire'} in addition to its other types.`;
        case 'extraCombatUntapAttackersIfFirst':
          return "if it's the first combat phase of the turn, untap one or two target attacking creatures. After this phase, there is an additional combat phase.";
        case 'revealUntilCreatureAttacking':
          return 'reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield tapped and attacking and the rest on the bottom of your library in a random order.';
        case 'unblockableAttackerBounceEndStep':
          return "up to one target attacking creature can't be blocked this turn. Return that creature to its owner's hand at the beginning of the next end step.";
        case 'untapUnblockableAttackerIfLoyalty':
          return "if you've activated a loyalty ability this turn, untap target attacking creature. It can't be blocked this turn.";
        case 'grantFirstOrDoubleStrikeByCounters':
          return 'target attacking creature with a +1/+1 counter on it gains first strike until end of turn. If that creature has two or more +1/+1 counters on it, it gains double strike until end of turn instead.';
        case 'nextSpellCostsLessThisTurn':
          return `the next spell you cast this turn costs {${String(effect.amount ?? 1)}} less to cast.`;
        case 'castTargetArtifactFromGraveyardThisTurn':
          return 'you may cast target artifact card from your graveyard this turn.';
        case 'returnTargetArtifactFromGraveyard':
          return 'return target artifact card from your graveyard to the battlefield.';
        case 'tapStunThenRemoveStunToDraw':
          return `tap target creature defending player controls and put a stun counter on it. Then you may remove up to ${numberWord(effect.amount ?? 3)} stun counters from among all permanents. Draw cards equal to the number of stun counters removed this way.`;
        case 'exileTopXPlayAndEndStepDamage':
          return `exile the top X cards of your library, where X is the number of creatures you control with power 4 or greater. You may play those cards until your next end step. At the beginning of your next end step, ${self} deals ${String(effect.amount ?? 2)} damage to each opponent for each of those cards that are still exiled.`;
        case 'putBlightCounterTransformLandToWastes':
          return 'put a blight counter on target land. For as long as that land has a blight counter on it, it loses all land types and abilities and has "{T}: Add {C}."';
        case 'mutualLootCounterIfGreatestMv':
          return `you and defending player each draw a card, then discard a card. Put two +1/+1 counters on ${self} if you discarded the card with the greatest mana value among those cards or tied for greatest.`;
        case 'exileTopPlayableThisTurn':
          return 'exile the top card of your library. You may play that card this turn.';
        case 'drawDiffHandOrPutCreatureFromHand':
          return "draw cards equal to the number of cards in defending player's hand minus the number of cards in your hand. If you didn't draw cards this way, you may put a creature card from your hand onto the battlefield.";
        case 'payManaDoubleAllCountersOnTargets':
          return `you may pay ${effect.costMana ?? '{R}{G}{W}{U}'}. When you do, double the number of each kind of counter on any number of target permanents you control.`;
        case 'exileGyLegendaryWithDiscoveryPlayable':
          return 'exile up to one target legendary artifact card or legendary land card from a graveyard and put a discovery counter on it. You may play a card from exile with a discovery counter on it this turn.';
        case 'unblockedNoDamageDefendingLosesLife':
          return `it assigns no combat damage this turn and defending player loses ${String(effect.amount ?? 4)} life.`;
        case 'unblockedLookDefendingTopMayBottom':
          return "look at the top card of defending player's library. You may put that card on the bottom of that player's library.";
        case 'unblockedExileGyCreaturesGainLifeNoDamage':
          return `you may exile up to ${numberWord(effect.amount ?? 2)} target creature cards from defending player's graveyard. If you do, you gain 1 life for each card exiled this way and ${self} assigns no combat damage this turn.`;
        case 'unblockedDefendingRevealsHandNoDamage':
          return `you may have defending player play with their hand revealed for as long as ${self} remains on the battlefield. If you do, ${self} assigns no combat damage this turn.`;
        case 'combatDamagePoisonCounters':
          return 'they get that many poison counters.';
        case 'combatDamageMillAndDrawIfCreature':
          return 'that player mills a card for each 1 damage dealt to them. If the player mills at least one creature card this way, you draw a card.';
        case 'combatDamageExileDamagedTopPlayable':
          if (effect.anyColorMana === true) {
            return "exile the top card of each of those opponents' libraries. You may play those cards this turn, and you may spend mana as though it were mana of any color to cast those spells.";
          }
          return effect.freeCast === true
            ? "exile the top card of that player's library. You may cast that card for as long as it remains exiled."
            : "look at the top card of that player's library, then exile it face down. You may play that card for as long as it remains exiled.";
        case 'combatDamagePutHandPermanentLeqDamage':
          return 'you may put a permanent card with mana value less than or equal to that damage from your hand onto the battlefield.';
        case 'combatDamageReanimateNonlandMvMax':
          return `put up to one target nonland permanent card with mana value ${String(effect.maxManaValue ?? 3)} or less from a graveyard onto the battlefield under its owner's control.`;
        case 'combatDamageTapAndStunAttackers':
          return 'tap those creatures and put a stun counter on each of them.';
        case 'combatDamageTapHoldWhileControlled':
          return `tap target creature that player controls. That creature doesn't untap during its controller's untap step for as long as ${self} remains on the battlefield.`;
        case 'combatDamageGainControlNoncreatureNonland':
          return 'gain control of target noncreature, nonland permanent that player controls until the end of your next turn. It gains "This permanent can\'t be sacrificed" until the end of your next turn.';
        case 'combatDamageCastHandSorceryLeqDamageFree':
          return 'you may cast a sorcery spell from your hand with mana value less than or equal to that damage without paying its mana cost.';
        case 'damageDestroyTargetLand':
          return 'destroy target land that player controls.';
        case 'damageExileTopPlayUntilNextEndStep':
          return 'exile the top card of your library. Until the end of your next turn, you may play that card.';
        case 'damageRevealHandSixMvsLoseGame':
          return `you may reveal your hand. If cards with at least ${numberWord(effect.amount ?? 6)} different mana values are revealed this way, that player loses the game.`;
        case 'damageReceivedPutCountersOnSelf':
          return effect.may === true
            ? `you may put that many +1/+1 counters on ${self}.`
            : `put that many +1/+1 counters on ${self}.`;
        case 'damageToYouDealDamageToSourceController':
          return `you may have ${self} deal ${String(effect.amount ?? 1)} damage to that source's controller.`;
        case 'spellDamageToSelfDealToController':
          return `${self} deals that much damage to that spell's controller.`;
        case 'spellSingleTargetDamageToEachOpponent':
          return `${self} deals that much damage to each opponent.`;
        case 'damageToYouControllerSacrificesPermanent':
          return 'that player sacrifices a permanent of their choice.';
        case 'spellDamageReturnSelfFromGyWithHaste':
          return `you may pay ${effect.costMana ?? '{R}'}. If you do, return this card from your graveyard to the battlefield. It gains haste until end of turn.`;
        case 'damageExileThatManyTopPlayNextTurn':
          return 'its controller may exile that many cards from the top of their library. They may play those cards until the end of their next turn.';
        case 'combatDamageDrawCard':
          return 'draw a card.';
        case 'combatDamagePutCounterAndDraw':
          return `you put a +1/+1 counter on ${self} and you draw a card.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43cTriggerCastAction'),
      mode: z.enum([
        'copyTriggeringSpell',
        'copyTriggeringSpellIfTapped',
        'copyTriggeringSpellNonlegendary',
        'copyTriggeringSpellAndPutCountersOnSelf',
        'copyTriggeringSpellTwiceIfDungeon',
        'copyTriggeringSpellUnlessPays',
        'copyTriggeringSpellOnOtherCreature',
        'copyTriggeringSpellWithWither',
        'copyTriggeringSpellIfOpponentDraws',
        'copyTriggeringSpellSacArtifactFlip',
        'castCreatureThresholdCounterDrawDamage',
        'castCreatureMvThresholdCountersDamage',
        'castDealSpellMvDamage',
        'castDealDamageIfSpentLessThanMv',
        'castOppLosesLifeIfSameNameInGy',
        'castMillEqualSpellMv',
        'castGainLifePerSpellColor',
        'castBounceNonlandLeqSpellMv',
        'castSetBasePtAndKeywordUntilEot',
        'castChooseBasePtUntilEot',
        'castAnimateLandWithCounters',
        'castLookTopXPutOneHand',
        'castDealDamagePerGySameName',
        'castCreateSquirrelsPerGySameName',
        'castDestroyReflectionsCreateToken',
        'castFightOrDealPowerDamageTarget',
        'castPumpSelfAndRetargetSpell',
        'castGainControlSingleTargetUntilEot',
        'castGrantTapDealPowerUntilEot',
        'castDrawAndCounterOnSelf',
        'castCreatureEntersAdditionalCounter',
        'castExileTopPlayThisTurn',
        'castExileOppTopFaceDownPlayAnyMana',
        'castOppExilesTopMayCastFree',
        'castDrawManaSpentDiscard',
        'castQuestCounterDrawDiscardUnless',
        'castExileResolvingReturnEndStep',
        'castExileResolvingWithCounters',
        'castOtherInstantSorceryFromGy',
        'castPayManaDrawEndStep',
        'castCounterUnlessPaysMv',
        'castOtherThanHandFreePermanentOrLand',
        'castBottomRevealFreeNonland',
        'castNonOwnedCreatesTreasure',
        'castMayTapOrUntapNonland',
        'castDealFixedDamageToOppOrPw',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(30).optional(),
      secondAmount: z.int().min(1).max(30).optional(),
      threshold: z.int().min(1).max(20).optional(),
      secondThreshold: z.int().min(1).max(20).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      subtype: SubtypeTextSchema.optional(),
      counterName: CounterNameSchema.optional(),
      costMana: ManaCostTextSchema.optional(),
      may: z.literal(true).optional(),
      chooseNewTargets: z.literal(true).optional(),
      nonCommander: z.literal(true).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'copyTriggeringSpell':
          return effect.chooseNewTargets === true
            ? 'copy that spell. You may choose new targets for the copy.'
            : 'copy that spell.';
        case 'copyTriggeringSpellIfTapped':
          return `if ${self} is tapped, copy that spell. You may choose new targets for the copy.`;
        case 'copyTriggeringSpellNonlegendary':
          return effect.may === true
            ? "you may copy it, except the copy isn't legendary."
            : `copy that spell, except the copy isn't legendary. Then put a +1/+1 counter on ${self}.`;
        case 'copyTriggeringSpellAndPutCountersOnSelf':
          return `copy that spell. You may choose new targets for the copy. Put ${pluralCount(effect.amount ?? 2, '+1/+1 counter', '+1/+1 counters')} on ${self}.`;
        case 'copyTriggeringSpellTwiceIfDungeon':
          return "copy it. If you've completed a dungeon, copy that spell twice instead. You may choose new targets for the copies.";
        case 'copyTriggeringSpellUnlessPays':
          return `they may pay ${effect.costMana ?? '{2}'}. If they don't, you may copy that spell. You may choose new targets for the copy.`;
        case 'copyTriggeringSpellOnOtherCreature':
          return `you may copy that spell. The copy targets ${self}.`;
        case 'copyTriggeringSpellWithWither':
          return 'you may copy it. If you do, those spells gain wither. You may choose new targets for the copy.';
        case 'copyTriggeringSpellIfOpponentDraws':
          return 'you may have target opponent draw a card. If you do, copy that spell. You may choose new targets for the copy.';
        case 'copyTriggeringSpellSacArtifactFlip':
          return `you may sacrifice an artifact. If you do, flip a coin. When you win the flip, copy that spell. You may choose new targets for the copy. When you lose the flip, ${self} deals damage equal to that spell's mana value to any target.`;
        case 'castCreatureThresholdCounterDrawDamage':
          return `put a +1/+1 counter on ${self}. If that spell's power is ${String(effect.threshold ?? 4)} or greater, draw a card. If that spell's power is ${String(effect.secondThreshold ?? 6)} or greater, ${self} deals damage equal to ${self}'s power to each opponent.`;
        case 'castCreatureMvThresholdCountersDamage':
          return `put ${pluralCount(effect.amount ?? 2, '+1/+1 counter', '+1/+1 counters')} on ${self}. If that spell has mana value ${String(effect.threshold ?? 5)} or greater, ${self} deals damage equal to the number of counters on it to each opponent.`;
        case 'castDealSpellMvDamage':
          return effect.nonCommander === true
            ? `${self} deals damage equal to that spell's mana value to any target that isn't a commander.`
            : `choose another target player. ${self} deals damage equal to that spell's mana value to the chosen player.`;
        case 'castDealDamageIfSpentLessThanMv':
          return `if the amount of mana spent to cast it was less than its mana value, ${self} deals ${String(effect.amount ?? 3)} damage to that player.`;
        case 'castOppLosesLifeIfSameNameInGy':
          return `that player loses ${String(effect.amount ?? 10)} life.`;
        case 'castMillEqualSpellMv':
          return "you may have target player mill X cards, where X is that spell's mana value.";
        case 'castGainLifePerSpellColor':
          return "you may gain 1 life for each of that spell's colors.";
        case 'castBounceNonlandLeqSpellMv':
          return "return up to one target nonland permanent an opponent controls with mana value less than or equal to that spell's mana value to its owner's hand.";
        case 'castSetBasePtAndKeywordUntilEot': {
          const kwName =
            effect.keyword !== undefined ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'wither';
          return `${self} has base power and toughness ${String(effect.power ?? 4)}/${String(effect.toughness ?? 5)} until end of turn and gains ${kwName} until end of turn.`;
        }
        case 'castChooseBasePtUntilEot':
          return `you may have ${self}'s base power and toughness become ${String(effect.power ?? 4)}/${String(effect.toughness ?? 1)} or ${String(effect.toughness ?? 1)}/${String(effect.power ?? 4)} until end of turn.`;
        case 'castAnimateLandWithCounters':
          return `you may put ${pluralCount(effect.amount ?? 3, '+1/+1 counter', '+1/+1 counters')} on target land you control. If you do, that land becomes a 0/0 Elemental creature with haste that's still a land.`;
        case 'castLookTopXPutOneHand':
          return 'look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.';
        case 'castDealDamagePerGySameName':
          return `${self} deals X damage to that player, where X is twice the number of cards in all graveyards with the same name as that spell.`;
        case 'castCreateSquirrelsPerGySameName':
          return 'that player creates X 1/1 green Squirrel creature tokens, where X is the number of cards in all graveyards with the same name as that spell.';
        case 'castDestroyReflectionsCreateToken':
          return 'destroy all Reflections. Then that player creates an X/X white Reflection creature token, where X is the mana value of that spell.';
        case 'castFightOrDealPowerDamageTarget':
          return `${self} deals damage equal to its power to up to one target creature.`;
        case 'castPumpSelfAndRetargetSpell':
          return `${self} gets ${formatSigned(effect.amount ?? 2)}/${formatSigned(effect.amount ?? 2)} until end of turn. You may choose new targets for that spell.`;
        case 'castGainControlSingleTargetUntilEot':
          return "gain control of that creature until end of turn. If it's your turn, untap that creature and it gains haste until end of turn.";
        case 'castGrantTapDealPowerUntilEot':
          return `${self} gains "{T}: ${self} deals damage equal to its power to any other target" until end of turn.`;
        case 'castDrawAndCounterOnSelf':
          return `draw a card and put a +1/+1 counter on ${self}.`;
        case 'castCreatureEntersAdditionalCounter':
          return 'that creature enters with an additional +1/+1 counter on it.';
        case 'castExileTopPlayThisTurn':
          return 'you may exile the top card of your library. Until end of turn, you may play that card.';
        case 'castExileOppTopFaceDownPlayAnyMana':
          return "look at the top card of that player's library, then exile it face down. You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it.";
        case 'castOppExilesTopMayCastFree':
          return "that player exiles the top card of their library. If it's a nonland card, you may cast it without paying its mana cost.";
        case 'castDrawManaSpentDiscard':
          return `you may draw X cards, where X is the amount of mana spent to cast that spell. If you do, discard ${numberWord(effect.amount ?? 2)} cards.`;
        case 'castQuestCounterDrawDiscardUnless':
          return `put a quest counter on ${self}. Draw a card. Then discard a card unless ${self} has ${numberWord(effect.threshold ?? 3)} or more quest counters on it.`;
        case 'castExileResolvingReturnEndStep':
          return 'exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step.';
        case 'castExileResolvingWithCounters':
          return `exile that card with ${pluralCount(effect.amount ?? 1, `${effect.counterName ?? 'dream'} counter`, `${effect.counterName ?? 'dream'} counters`)} on it instead of putting it into your graveyard as it resolves.`;
        case 'castOtherInstantSorceryFromGy':
          return 'you may cast up to one target card of the other type from your graveyard. If a spell cast from your graveyard this way would be put into your graveyard, exile it instead.';
        case 'castPayManaDrawEndStep':
          return `they may pay ${effect.costMana ?? '{1}'}. If the player does, they draw a card at the beginning of the next end step.`;
        case 'castCounterUnlessPaysMv':
          return 'counter that spell unless that player pays {X}, where X is its mana value.';
        case 'castOtherThanHandFreePermanentOrLand':
          return "you may cast a permanent spell with equal or lesser mana value from your hand without paying its mana cost. If you don't, you may put a land card from your hand onto the battlefield.";
        case 'castBottomRevealFreeNonland':
          return "you may put it on the bottom of its owner's library. If you do, reveal cards from the top of your library until you reveal a nonland card. You may cast that card without paying its mana cost. Then put all revealed cards not cast this way on the bottom of your library in a random order.";
        case 'castNonOwnedCreatesTreasure':
          return 'that player creates a Treasure token.';
        case 'castMayTapOrUntapNonland':
          return 'you may tap or untap target nonland permanent.';
        case 'castDealFixedDamageToOppOrPw':
          return `${self} deals ${String(effect.amount ?? 1)} damage to target opponent or planeswalker.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43cTriggerEntersAndDies'),
      mode: z.enum([
        'entersCounterPerEnteredSubtypeThisTurn',
        'entersPayManaCounterExtraForSubtype',
        'entersCounterComparingPower',
        'entersCounterOnSelfIfGreaterPower',
        'entersQuestCounterAndCreatureCounters',
        'entersCounterOnSelfIfFromGraveyard',
        'entersTapAndHoldWhileControlled',
        'entersThreatenUntapHasteSubtype',
        'entersTeamGainsKeywordUntilEot',
        'entersGainLifeAndAnimateAngel',
        'entersEachOpponentBlights',
        'entersPumpAndTransformAtCount',
        'entersPumpAndDrawOnSecondResolution',
        'entersGainLifeAndDrawOnSecondResolution',
        'entersExileSelfReturnEndStep',
        'entersLookTopShareTypeToHand',
        'entersMillAndTakeSubtypeOrLife',
        'entersPutLandIfOpponentHasMoreLands',
        'entersOpponentBouncesLandIfSecond',
        'entersPutPermanentLeqMvFromHand',
        'entersControllerDrawsIfGreatestPower',
        'entersCreateMyrIfUntapped',
        'entersPayManaCreateTokenCopy',
        'entersPayManaEnteringDealsPowerDamage',
        'entersControllerDebuffsTargetCreature',
        'entersExileUntilLeavesIfTwoOthers',
        'entersEachPlayerFlipCoinSacrifice',
        'entersSelfCopiesEnteringSubtype',
        'entersLookTopMvRevealUnsharedType',
        'entersReturnSubtypeFromGyToHand',
        'entersPayManaDrainTargetPlayer',
        'diesReturnCardToBattlefieldUnderYourControl',
        'diesReturnCardToBattlefieldEndStep',
        'diesReturnCardWithCounterFlyingSubtype',
        'diesPayManaReturnAsTreasureArtifact',
        'diesReturnFaceDownAndTurnFaceUp',
        'diesReturnToOwnerAndDraw',
        'diesReturnLandToBattlefield',
        'diesReturnCurseAttachedToYouEndStep',
        'diesReturnGyLesserToughnessOrMv',
        'diesReturnGyCardLeqCounters',
        'diesCastTargetInstantFromGyExile',
        'diesExileInstantOrSorceryPlayNextTurn',
        'diesReturnSelfFromGyToHand',
        'diesCastSelfFromGy',
        'diesReturnSelfFromGyTappedEndStep',
        'diesRevealUntilCreature',
        'diesPayManaRevealTopSubtypeToBattlefield',
        'diesDrainOrDamage',
        'diesDrawAndCounterOnSelf',
        'diesSearchBasicLandTapped',
        'diesQuestCounterAndLoseLife',
        'diesOwnerLosesLifeAndYouGainLife',
        'diesTapOrUntapSharedCreatureType',
        'diesOpponentsSacrificeSharedCardType',
        'diesLoseLifePerCardType',
        'diesPayManaCopyDyingCreature',
        'leavesWithoutDyingPayoff',
        'leavesGraveyardPayoff',
        'leavesMoveCountersToSelf',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      threshold: z.int().min(1).max(20).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      subtype: SubtypeTextSchema.optional(),
      costMana: ManaCostTextSchema.optional(),
      destination: z.enum(['hand', 'battlefield', 'battlefieldIfLandsElseHand']).optional(),
      may: z.literal(true).optional(),
      ownerControl: z.literal(true).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'entersCounterPerEnteredSubtypeThisTurn':
          return `put a +1/+1 counter on it for each other ${effect.subtype ?? 'Zombie'} that entered the battlefield under your control this turn.`;
        case 'entersPayManaCounterExtraForSubtype':
          return `you may pay ${effect.costMana ?? '{G/W}'}. If you do, put a +1/+1 counter on it. If it's a ${effect.subtype ?? 'Unicorn'}, put two +1/+1 counters on it instead.`;
        case 'entersCounterComparingPower':
          return `put a +1/+1 counter on that creature if its power is less than ${self}'s power. Otherwise, put a +1/+1 counter on ${self}.`;
        case 'entersCounterOnSelfIfGreaterPower':
          return `if it has greater power than ${self}, put a +1/+1 counter on ${self}.`;
        case 'entersQuestCounterAndCreatureCounters':
          return `put a quest counter on ${self}. Put a +1/+1 counter on that creature. If ${self} has ${numberWord(effect.threshold ?? 5)} or more quest counters on it, instead put two +1/+1 counters on that creature.`;
        case 'entersCounterOnSelfIfFromGraveyard':
          return `if that creature entered from a graveyard or you cast it from a graveyard, put a +1/+1 counter on ${self}.`;
        case 'entersTapAndHoldWhileControlled':
          return `tap up to one target creature. That creature doesn't untap during its controller's untap step for as long as you control ${self}.`;
        case 'entersThreatenUntapHasteSubtype':
          return `gain control of target creature until end of turn. Untap that creature. Until end of turn, it gains haste and becomes a ${effect.subtype ?? 'Pirate'} in addition to its other types.`;
        case 'entersTeamGainsKeywordUntilEot':
          return `creatures you control gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'lifelink']} until end of turn.`;
        case 'entersGainLifeAndAnimateAngel':
          return `you gain 1 life. If ${self} isn't a creature, it becomes a 3/3 Angel creature with flying in addition to its other types until end of turn.`;
        case 'entersEachOpponentBlights':
          return `each opponent puts ${pluralCount(effect.amount ?? 1, '-1/-1 counter', '-1/-1 counters')} on a creature they control.`;
        case 'entersPumpAndTransformAtCount':
          return `up to one target creature you control gets ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 0)} and gains haste until end of turn. Then transform ${self} if you control ${numberWord(effect.threshold ?? 4)} or more artifacts.`;
        case 'entersPumpAndDrawOnSecondResolution':
          return `target creature you control gets ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn. Then draw a card if this is the second time this ability has resolved this turn.`;
        case 'entersGainLifeAndDrawOnSecondResolution':
          return `you gain ${String(effect.amount ?? 1)} life. If this is the second time this ability has resolved this turn, draw a card.`;
        case 'entersExileSelfReturnEndStep':
          return `exile ${self}. Return ${self} to the battlefield under its owner's control at the beginning of the next end step.`;
        case 'entersLookTopShareTypeToHand':
          return 'look at the top card of your library. If it shares a card type with that permanent, you may reveal that card and put it into your hand.';
        case 'entersMillAndTakeSubtypeOrLife':
          return effect.subtype !== undefined
            ? `mill ${numberWord(effect.amount ?? 3)} cards. Then if there is an ${effect.subtype} card in your graveyard, you gain ${String(effect.secondAmount ?? 2)} life.`
            : `mill ${numberWord(effect.amount ?? 3)} cards. You may put an artifact card from among them into your hand.`;
        case 'entersPutLandIfOpponentHasMoreLands':
          return 'if that player controls more lands than you, you may put a land card from your hand onto the battlefield.';
        case 'entersOpponentBouncesLandIfSecond':
          return "if that player had another land enter the battlefield under their control this turn, they return a land they control to its owner's hand.";
        case 'entersPutPermanentLeqMvFromHand':
          return 'you may put a permanent card with equal or lesser mana value from your hand onto the battlefield.';
        case 'entersControllerDrawsIfGreatestPower':
          return "its controller may draw a card if its power is greater than each other creature's power.";
        case 'entersCreateMyrIfUntapped':
          return `if ${self} is untapped, that creature's controller creates a 1/1 colorless Myr artifact creature token.`;
        case 'entersPayManaCreateTokenCopy':
          return `you may pay ${effect.costMana ?? '{1}{G}'}. If you do, that creature's controller creates a token that's a copy of that creature.`;
        case 'entersPayManaEnteringDealsPowerDamage':
          return `you may pay ${effect.costMana ?? '{2}'}. When you do, that creature deals damage equal to its power to target creature.`;
        case 'entersControllerDebuffsTargetCreature':
          return `that creature's controller may have target creature of their choice get ${formatSigned(effect.powerDelta ?? -3)}/${formatSigned(effect.toughnessDelta ?? -3)} until end of turn.`;
        case 'entersExileUntilLeavesIfTwoOthers':
          return `if there are two or more other creatures on the battlefield, exile that creature. Return that card to the battlefield under its owner's control when ${self} leaves the battlefield.`;
        case 'entersEachPlayerFlipCoinSacrifice':
          return 'each player flips a coin. Each player whose coin comes up tails sacrifices a creature of their choice.';
        case 'entersSelfCopiesEnteringSubtype':
          return `you may have ${self} become a copy of it until end of turn, except its name is ${ctx.cardName} and it's legendary in addition to its other types.`;
        case 'entersLookTopMvRevealUnsharedType':
          return "look at the top X cards of your library, where X is that creature's mana value. You may reveal a creature card that doesn't share a creature type with a creature you control from among those cards and put it into your hand. Put the rest on the bottom of your library in a random order.";
        case 'entersReturnSubtypeFromGyToHand':
          return `return up to one target ${effect.subtype ?? 'Goblin'} card from your graveyard to your hand.`;
        case 'entersPayManaDrainTargetPlayer':
          return `you may pay ${effect.costMana ?? '{1}'}. If you do, target player loses ${String(effect.amount ?? 1)} life and you gain ${String(effect.secondAmount ?? effect.amount ?? 1)} life.`;
        case 'diesReturnCardToBattlefieldUnderYourControl':
          return effect.may === true
            ? 'you may return that card to the battlefield under your control.'
            : 'return that card to the battlefield under your control.';
        case 'diesReturnCardToBattlefieldEndStep':
          return effect.ownerControl === true
            ? "if another creature is on the battlefield, return the first card to the battlefield under its owner's control at the beginning of the next end step."
            : 'return that card to the battlefield under your control at the beginning of the next end step.';
        case 'diesReturnCardWithCounterFlyingSubtype':
          return `return that card to the battlefield under its owner's control with a +1/+1 counter on it. It has flying and is an ${effect.subtype ?? 'Angel'} in addition to its other types.`;
        case 'diesPayManaReturnAsTreasureArtifact':
          return `you may pay ${effect.costMana ?? '{1}'}. If you do, return that card to the battlefield tapped under your control. It's a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color," and it loses all other card types.`;
        case 'diesReturnFaceDownAndTurnFaceUp':
          return "return it to the battlefield face down under its owner's control if it's a permanent card, then turn it face up.";
        case 'diesReturnToOwnerAndDraw':
          return "return it to the battlefield under its owner's control and you draw a card.";
        case 'diesReturnLandToBattlefield':
          return 'return that card to the battlefield.';
        case 'diesReturnCurseAttachedToYouEndStep':
          return 'return it to the battlefield attached to you at the beginning of the next end step.';
        case 'diesReturnGyLesserToughnessOrMv':
          return effect.destination === 'battlefield'
            ? 'return another target creature card with lesser mana value from your graveyard to the battlefield.'
            : 'return up to one other target creature card with lesser toughness from your graveyard to your hand.';
        case 'diesReturnGyCardLeqCounters':
          return 'you may return another target permanent card with mana value less than or equal to the number of counters on that creature from your graveyard to your hand.';
        case 'diesCastTargetInstantFromGyExile':
          return 'you may cast target instant card from your graveyard. If that spell would be put into a graveyard, exile it instead.';
        case 'diesExileInstantOrSorceryPlayNextTurn':
          return "exile it if it's an instant or sorcery card. You may cast that card until the end of your next turn.";
        case 'diesReturnSelfFromGyToHand':
          return 'you may return this card from your graveyard to your hand.';
        case 'diesCastSelfFromGy':
          return 'you may cast this card from your graveyard.';
        case 'diesReturnSelfFromGyTappedEndStep':
          return 'return this card from your graveyard to the battlefield tapped at the beginning of the next end step.';
        case 'diesRevealUntilCreature':
          if (effect.destination === 'battlefield') {
            return 'reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order.';
          }
          if (effect.destination === 'battlefieldIfLandsElseHand') {
            return 'reveal cards from the top of your library until you reveal a creature card. If its mana value is less than or equal to the number of lands you control, put it onto the battlefield. Otherwise, put it into your hand. Put the rest on the bottom of your library in a random order.';
          }
          return 'you may reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.';
        case 'diesPayManaRevealTopSubtypeToBattlefield':
          return `you may pay ${effect.costMana ?? '{2}{R}'}. If you do, reveal the top card of your library. If it's a ${effect.subtype ?? 'Goblin'} permanent card, put it onto the battlefield. Otherwise, put it into your graveyard.`;
        case 'diesDrainOrDamage':
          return effect.target?.kind === 'targetOpponent'
            ? `${self} deals ${String(effect.amount ?? 1)} damage to target opponent and you gain ${String(effect.secondAmount ?? 1)} life.`
            : `each opponent loses ${String(effect.amount ?? 1)} life and you gain ${String(effect.secondAmount ?? 1)} life.`;
        case 'diesDrawAndCounterOnSelf':
          return `draw a card and put a +1/+1 counter on ${self}.`;
        case 'diesSearchBasicLandTapped':
          return 'you may search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.';
        case 'diesQuestCounterAndLoseLife':
          return `put a quest counter on ${self}. Target opponent loses ${String(effect.amount ?? 1)} life. That player loses ${String(effect.secondAmount ?? 2)} life instead if there are ${numberWord(effect.threshold ?? 7)} or more quest counters on ${self}.`;
        case 'diesOwnerLosesLifeAndYouGainLife':
          return `its owner loses ${String(effect.amount ?? 2)} life and you gain ${String(effect.secondAmount ?? 2)} life.`;
        case 'diesTapOrUntapSharedCreatureType':
          return 'tap all untapped creatures that share a creature type with it or untap all tapped creatures that share a creature type with it.';
        case 'diesOpponentsSacrificeSharedCardType':
          return 'each opponent sacrifices a permanent of their choice that shares a card type with it.';
        case 'diesLoseLifePerCardType':
          return 'each opponent loses 1 life for each card type among those cards.';
        case 'diesPayManaCopyDyingCreature':
          return `you may pay ${effect.costMana ?? '{1}'}. If you do, ${self} becomes a copy of that creature, except it has this ability.`;
        case 'leavesWithoutDyingPayoff':
          if (effect.target?.kind === 'targetCreatureYouControl') {
            return 'put a +1/+1 counter on target creature you control.';
          }
          if (effect.amount !== undefined && effect.amount > 1) {
            return `put ${numberWord(effect.amount)} +1/+1 counters on ${self}.`;
          }
          return 'draw a card.';
        case 'leavesGraveyardPayoff':
          return effect.amount !== undefined ? `put a +1/+1 counter on ${self}.` : 'draw a card.';
        case 'leavesMoveCountersToSelf':
          return `if it had counters on it, put those counters on ${self}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43cTriggerInteractionAndState'),
      mode: z.enum([
        'becomesTargetPutCounterOnOtherControlled',
        'becomesTargetReturnToHand',
        'becomesTargetCounterUnlessPayLife',
        'becomesTargetFightTargetCreature',
        'becomesTargetControllerSacrificesLand',
        'becomesTargetPhaseOut',
        'becomesTargetExilePlayableForTwo',
        'countersPlacedDealThatMuchDamage',
        'countersPlacedDealFixedDamage',
        'countersPlacedPutCounterOnTargetOrSelf',
        'countersPlacedMirrorCountersOnSelf',
        'countersPlacedGainThatMuchLife',
        'lifeGainPayManaTeamCountersTrample',
        'lifeGainPayManaPumpEqualLifeGained',
        'lifeLossCounterAndDraw',
        'playerLosesGameGainTurnStartLife',
        'millDrawAndCounterOnSelf',
        'millCountersOnUpToXTargets',
        'millReturnSelfFromGyToHand',
        'millOrDiscardCountersOnSubtype',
        'discardExileCardPlayableThisTurn',
        'discardExileLandReturnTappedEndStep',
        'discardGainLifeAndMayDraw',
        'discardDebuffByDistinctGyMvs',
        'discardBuffAndCombatDraw',
        'cycleBlinkTargetCreature',
        'cycleBecomeCopyTargetPermanent',
        'tapUntapPutCountersEqualPower',
        'tapMillPerSubtypeInGy',
        'tapPutLandBounceEndStep',
        'tapDrawIfSubtypeEntered',
        'tapDealDamageToController',
        'tapAllOpponentLands',
        'tapAddBonusCountersReplacement',
        'extraLandPlayDealDamageToYou',
        'landPlayDamageUnlessMinusCounter',
        'sacAnimateSelfArtifactCreature',
        'sacReturnLesserMvCreatureTapped',
        'sacSearchBasicLandBottomSelf',
        'sacExileTopMvPlayNextEndStep',
        'scryPayLifeReturnSelfFromGy',
        'scryExileSelfFromGy',
        'scryCastTopCardFree',
        'turnedFaceUpFightTarget',
        'dayNightPayManaReturnFromGyTapped',
        'dilemmaPayManaReturnFromGyToHand',
        'clashDrawAndFreeCastMvMax',
        'crimeCounterAndExileCopyGy',
        'crimeExileCopyGyLoseLife',
        'ringTemptsPutKeywordCounter',
        'blockGrantWitherUntilEot',
        'blockPayManaFirstStrikeOrBlockers',
        'blockedDebuffHalfPower',
        'crewAnimateOtherVehicle',
        'crewCopyCrewingCreatureVehicle',
        'crewGrantCombatDamageDrawTwo',
        'crewOrSaddleBuffAndTrample',
        'saddleMillAndPumpByGyCreatures',
        'counterTriggeredAbilityUnlessPays',
        'investigateAdditionalTime',
        'voteScryOrLoseLife',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(30).optional(),
      secondAmount: z.int().min(1).max(30).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      subtype: SubtypeTextSchema.optional(),
      costMana: ManaCostTextSchema.optional(),
      may: z.literal(true).optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'becomesTargetPutCounterOnOtherControlled':
          return 'put a +1/+1 counter on target creature you control other than that creature.';
        case 'becomesTargetReturnToHand':
          return "you may return that permanent to its owner's hand.";
        case 'becomesTargetCounterUnlessPayLife':
          return `counter that spell or ability unless that player pays ${String(effect.amount ?? 4)} life.`;
        case 'becomesTargetFightTargetCreature':
          return `${self} fights up to one target creature you don't control.`;
        case 'becomesTargetControllerSacrificesLand':
          return "that spell or ability's controller sacrifices a land of their choice.";
        case 'becomesTargetPhaseOut':
          return 'it phases out.';
        case 'becomesTargetExilePlayableForTwo':
          return "you may exile that creature. While it's exiled, its owner may cast it for {2} rather than its mana cost.";
        case 'countersPlacedDealThatMuchDamage':
          return `${self} deals that much damage to target opponent, creature an opponent controls, or planeswalker an opponent controls.`;
        case 'countersPlacedDealFixedDamage':
          return `${self} deals ${String(effect.amount ?? 2)} damage to target opponent.`;
        case 'countersPlacedPutCounterOnTargetOrSelf':
          return `put a +1/+1 counter on ${self}.`;
        case 'countersPlacedMirrorCountersOnSelf':
          return `they put the same number and kind of counters on ${self}.`;
        case 'countersPlacedGainThatMuchLife':
          return 'you may gain that much life.';
        case 'lifeGainPayManaTeamCountersTrample':
          return `you may pay ${effect.costMana ?? '{1}'}. If you do, put a +1/+1 counter on each creature you control and those creatures gain trample until end of turn.`;
        case 'lifeGainPayManaPumpEqualLifeGained':
          return `you may pay ${effect.costMana ?? '{G/W}'}. When you do, target creature gets +X/+X until end of turn, where X is the amount of life you gained.`;
        case 'lifeLossCounterAndDraw':
          return `put a +1/+1 counter on ${self} and draw a card.`;
        case 'playerLosesGameGainTurnStartLife':
          return "you gain life equal to that player's life total as the turn began.";
        case 'millDrawAndCounterOnSelf':
          return `draw a card, then put a +1/+1 counter on ${self}.`;
        case 'millCountersOnUpToXTargets':
          return 'put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way.';
        case 'millReturnSelfFromGyToHand':
          return 'you may return it to your hand.';
        case 'millOrDiscardCountersOnSubtype':
          return `put a +1/+1 counter on each ${effect.subtype ?? 'Advisor'} you control.`;
        case 'discardExileCardPlayableThisTurn':
          return 'you may exile one of them from your graveyard. If you do, you may cast it this turn.';
        case 'discardExileLandReturnTappedEndStep':
          return 'you may exile one of them from your graveyard. If you do, put that card onto the battlefield tapped at the beginning of the next end step.';
        case 'discardGainLifeAndMayDraw':
          return `you gain ${String(effect.amount ?? 2)} life and you may draw a card.`;
        case 'discardDebuffByDistinctGyMvs':
          return 'target creature an opponent controls gets -X/-0 until your next turn, where X is the number of different mana values among cards in your graveyard.';
        case 'discardBuffAndCombatDraw':
          return `target creature gets +${String(effect.amount ?? 2)}/+0 until end of turn for each card discarded this way. Whenever that creature deals combat damage to a player this turn, you draw a card.`;
        case 'cycleBlinkTargetCreature':
          return "you may exile target creature. If you do, return that card to the battlefield under its owner's control at the beginning of the next end step.";
        case 'cycleBecomeCopyTargetPermanent':
          return `you may have ${self} become a copy of another target permanent until your next turn, except it has this ability.`;
        case 'tapUntapPutCountersEqualPower':
          return 'put +1/+1 counters on it equal to its power.';
        case 'tapMillPerSubtypeInGy':
          return `target player mills X cards, where X is the number of ${effect.subtype ?? 'Lesson'} cards in your graveyard.`;
        case 'tapPutLandBounceEndStep':
          return "you may put a land card from your hand onto the battlefield. If you do, return a land you control to its owner's hand at the beginning of the next end step.";
        case 'tapDrawIfSubtypeEntered':
          return `if an ${effect.subtype ?? 'Equipment'} entered the battlefield under your control this turn, draw a card.`;
        case 'tapDealDamageToController':
          return `${self} deals ${String(effect.amount ?? 1)} damage to that player.`;
        case 'tapAllOpponentLands':
          return 'tap all lands that player controls that could produce any type of mana that land could produce.';
        case 'tapAddBonusCountersReplacement':
          return 'until end of turn, if one or more counters would be put on a permanent you control, that many plus one of each of those kinds of counters are put on that permanent instead.';
        case 'extraLandPlayDealDamageToYou':
          return `if it wasn't the first land you played this turn, ${self} deals ${String(effect.amount ?? 1)} damage to you.`;
        case 'landPlayDamageUnlessMinusCounter':
          return `${self} deals ${String(effect.amount ?? 3)} damage to that player unless they put a -1/-1 counter on a creature they control.`;
        case 'sacAnimateSelfArtifactCreature':
          return `you may have ${self} become a ${String(effect.power ?? 3)}/${String(effect.toughness ?? 3)} ${effect.subtype ?? 'Vampire'} artifact creature with haste until end of turn.`;
        case 'sacReturnLesserMvCreatureTapped':
          return 'you may return target creature card with lesser mana value from your graveyard to the battlefield tapped.';
        case 'sacSearchBasicLandBottomSelf':
          return `you may search your library for a basic land card and put it onto the battlefield tapped. If you search your library this way, put ${self} on the bottom of its owner's library, then shuffle.`;
        case 'sacExileTopMvPlayNextEndStep':
          return "exile cards equal to its mana value from the top of target player's library. Until your next end step, you may play those cards, and mana of any type can be spent to cast those spells.";
        case 'scryPayLifeReturnSelfFromGy':
          return `if this card is in your graveyard, you may pay ${String(effect.amount ?? 3)} life. If you do, return this card to your hand.`;
        case 'scryExileSelfFromGy':
          return 'if you control an Island, you may exile this card from your graveyard.';
        case 'scryCastTopCardFree':
          return 'look at the top card of your library. You may cast that card without paying its mana cost.';
        case 'turnedFaceUpFightTarget':
          return "if it's a creature, you may have it fight target creature you don't control.";
        case 'dayNightPayManaReturnFromGyTapped':
          return `you may pay ${effect.costMana ?? '{1}{R}'}. If you do, return this card from your graveyard to the battlefield tapped.`;
        case 'dilemmaPayManaReturnFromGyToHand':
          return `you may pay ${effect.costMana ?? '{B}'}. If you do, return this card from your graveyard to your hand.`;
        case 'clashDrawAndFreeCastMvMax':
          return `draw a card. Then you may cast a spell from your hand with mana value ${String(effect.maxManaValue ?? 8)} or less without paying its mana cost.`;
        case 'crimeCounterAndExileCopyGy':
          return `put a +1/+1 counter on ${self}. Then you may exile a card from a graveyard. If a creature card was exiled this way, you may have ${self} become a copy of that card until end of turn.`;
        case 'crimeExileCopyGyLoseLife':
          return `exile up to one target black card from your graveyard and copy it. You may cast the copy. If you do, you lose ${String(effect.amount ?? 2)} life.`;
        case 'ringTemptsPutKeywordCounter':
          return `put your choice of a counter from among first strike, vigilance, deathtouch, and lifelink on ${self}.`;
        case 'blockGrantWitherUntilEot':
          return 'that creature gains wither until end of turn.';
        case 'blockPayManaFirstStrikeOrBlockers':
          return `you may pay ${effect.costMana ?? '{1}{G}'}. If you do, ${self} gains first strike until end of turn. Otherwise, each creature blocking or blocked by ${self} gains first strike until end of turn.`;
        case 'blockedDebuffHalfPower':
          return "that creature gets -X/-0 until end of turn, where X is half the creature's power, rounded down.";
        case 'crewAnimateOtherVehicle':
          return 'up to one other target Vehicle you control becomes an artifact creature until end of turn.';
        case 'crewCopyCrewingCreatureVehicle':
          return `until end of turn, ${self} becomes a copy of target nonlegendary creature that crewed it this turn, except it's 4/3, it's a Vehicle artifact in addition to its other types, and it has flying.`;
        case 'crewGrantCombatDamageDrawTwo':
          return 'if it was crewed by exactly two creatures, it gains "Whenever this creature deals combat damage to a player, draw two cards" until end of turn.';
        case 'crewOrSaddleBuffAndTrample':
          return `that Mount or Vehicle gets +${String(effect.amount ?? 2)}/+0 and gains trample until end of turn.`;
        case 'saddleMillAndPumpByGyCreatures':
          return `mill ${pluralArtCount(effect.amount ?? 2, 'card', 'cards')}, then ${self} gets +X/+X until end of turn, where X is the number of creature cards in your graveyard.`;
        case 'counterTriggeredAbilityUnlessPays':
          return `counter that ability unless its controller pays ${effect.costMana ?? '{2}'}.`;
        case 'investigateAdditionalTime':
          return 'investigate an additional time.';
        case 'voteScryOrLoseLife':
          return effect.may === true
            ? `you and each opponent who voted for a choice you voted for may scry ${String(effect.amount ?? 2)}.`
            : `each opponent who voted for a choice you didn't vote for loses ${String(effect.amount ?? 2)} life.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
