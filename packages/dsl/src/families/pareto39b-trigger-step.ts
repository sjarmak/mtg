/**
 * Pareto 39B general CR-faithful effect families for top `trigger.step` clusters
 * (upkeep, draw, first main, begin combat, postcombat/second main, end step,
 * ability-word step triggers like Kinship / Coven / Delirium / Celebration /
 * Void / Disappear / Morbid / Infusion / Survival / Vivid / Formidable / Raid /
 * Domain / Corrupted / Lieutenant / Will of the council, graveyard step triggers,
 * and delayed step triggers):
 *
 * 1. `pareto39bStepCombatCountersAndBoard` — CR 122 / 506 / 508 / 509 / 613 / 701
 *    step-triggered combat buffs, multi-keyword grants, base P/T setting,
 *    permanent animation, copying, Equipment attachment, counter placement /
 *    transfer / removal / proliferate / bolster / threshold sweeps, tap / untap /
 *    goad / phase-out / control change / combat-pile & step-skip rules.
 * 2. `pareto39bStepLibraryCardFlowAndKinship` — CR 121 / 207.2c / 401 / 701
 *    Kinship top-card reveal payoffs, top-of-library look / reveal / impulse
 *    exile / discover / manifest / cloak / linked-exile casting, step draw /
 *    discard / mill / surveil / scry / explore / connive / forage / venture,
 *    library search, and hand-to-battlefield puts.
 * 3. `pareto39bStepGraveyardRemovalAndBlink` — CR 400 / 404 / 406 / 701
 *    graveyard recursion and reanimation (including graveyard-zone step triggers),
 *    upkeep / end-step sacrifice-or-penalty unless-pay costs, opponent choice
 *    tribute / sacrifice-or-discard, blink / flicker / extra end step, bounce,
 *    exile, destroy, tuck, and council voting.
 * 4. `pareto39bStepDamageLifeManaAndDelayed` — CR 106 / 119 / 120 / 603.7
 *    direct, scaled, conditional, and choice-based step damage and life gain /
 *    loss / drain / set / double / win-game thresholds, step mana & energy
 *    generation, and delayed step triggers / inline step-trigger grants.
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

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

function sourceLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'permanent' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

const ALL_PARETO39B_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPermanentYouDontControl',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

const SourceNounSchema = z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']);

const StepInterveningCheckSchema = z.enum([
  'coven',
  'delirium',
  'celebration',
  'void',
  'disappear',
  'morbid',
  'gainedLifeThisTurn',
  'gainedOrLostLifeThisTurn',
  'opponentLostLifeThisTurn',
  'opponentDealtDamageAtLeast3ThisTurn',
  'attackedThisTurn',
  'didntAttackThisTurn',
  'didntAttackOrEnterThisTurn',
  'didntEnterThisTurn',
  'enteredThisTurn',
  'selfTapped',
  'selfUntapped',
  'castNoncreatureThisTurn',
  'castCreatureAndNoncreatureThisTurn',
  'castInstantOrSorceryAtLeast3ThisTurn',
  'didntCastFromHandThisTurn',
  'drewTwoOrMoreThisTurn',
  'otherCreatureEnteredThisTurn',
  'faceDownEnteredThisTurn',
  'landEnteredThisTurn',
  'descendedThisTurn',
  'sacrificedPermanentThisTurn',
  'sacrificedFoodThisTurn',
  'sacrificedCluesAtLeast3ThisTurn',
  'artifactOrCreatureDiedThisTurn',
  'creatureDiedUnderYourControlThisTurn',
  'twoOrMoreCreaturesDiedThisTurn',
  'phyrexianDiedUnderYourControlThisTurn',
  'permanentLeftUnderYourControlThisTurn',
  'noPermanentLeftThisTurn',
  'creatureLeftYourGraveyardThisTurn',
  'permanentReturnedToHandThisTurn',
  'landPutIntoGraveyardFromBattlefieldThisTurn',
  'threeCardsPutIntoGyNotFromBfThisTurn',
  'cycledAtLeast2ThisTurn',
  'tappedCreaturesAtLeast2',
  'controlThreeOrMoreCreatures',
  'controlTwoOrMoreOtherCreatures',
  'controlOtherPower4OrGreater',
  'controlPower5OrGreater',
  'controlPower7OrGreater',
  'totalPowerAtLeast8',
  'totalToughnessAtLeast10',
  'controlGreatestPower',
  'controlGreatestToughness',
  'controlPlaneswalkerSubtype',
  'controlSubtype',
  'dontControlSubtype',
  'dontControlNamed',
  'controlAnotherColorless',
  'dontControlAnotherColorless',
  'allNonlandWhite',
  'controlMulticoloredAtLeast2',
  'controlArtifactsAtLeast4',
  'controlArtifactsAtLeast30',
  'controlEquipment',
  'gyCreaturesAtLeast3',
  'gyCreaturesAtLeast4',
  'gyDistinctManaValuesAtLeast5',
  'gyHasSubtype',
  'gyOnlyCreatureSelf',
  'gyAtLeast20',
  'isMonarch',
  'hasInitiative',
  'controlCommander',
  'opponentHasPoison3',
  'handExactly13',
  'handAtLeast1',
  'handLessThan10',
  'moreCardsInHandThanEachOpponent',
  'opponentHandEmpty',
  'opponentHandAtMost1',
  'controlPermanentsAtLeast7',
  'controlLandsAtMost3',
  'controlAnotherNonland',
  'selfCountersAtLeast',
  'selfHasAnyCounter',
  'selfHasChargeCounter',
  'selfHasNoCounter',
  'selfDealtDamageToCreatureThisTurn',
  'dealtDamageToYouAtLeast4',
  'allLandsAreIslands',
  'playerControlsNoCreatures',
  'inGraveyard',
  'inGraveyardOrBattlefield',
  'inGraveyardOrControlSubtype',
  'onBattlefield',
  'scriedOrSurveilledThisTurn',
  'facedDilemmaThisTurn',
  'exiledCardsAtLeast3',
  'exiledCardsAtLeast4',
  'exiledHasAnyCard',
  'activePlayerControlsMoreLandsThanYou',
  'activePlayerControlsMoreCreaturesThanYou',
  'opponentsTurn',
  'zombieDealtCombatDamageThisTurn',
  'lifeAtLeastNoted',
  'happilyEverAfter',
  'allCommandersRevealed',
  'isSuspended',
  'inCommandZoneFirstUpkeep',
]);

const StepDynamicScaleSchema = z.enum([
  'selfPower',
  'selfCounters',
  'selfPlusOneCounters',
  'controlledSubtype',
  'controlledColors',
  'controlledPlaneswalkers',
  'controlledArtifacts',
  'controlledTreasures',
  'controlledTapped',
  'controlledTappedSubtype',
  'controlledDistinctArtifactTokens',
  'opponentArtifacts',
  'opponentHandSize',
  'opponentHandMinus4',
  'threeMinusOpponentHand',
  'targetPower',
  'targetToughness',
  'gyCreatures',
  'gyCardTypes',
  'gyInstantSorcery',
  'lifeGainedThisTurn',
  'lifeLostThisTurn',
  'damageDealtToYouThisTurn',
  'opponentsDealtDamageThisTurn',
  'permanentsSacrificedThisTurn',
  'cardTypesCastThisTurn',
  'cardTypesOtherNonland',
  'activePlayerUntappedLands',
  'activePlayerNonAttackingCreatures',
  'activePlayerBasicLandTypes',
  'activePlayerGraveyardSize',
  'yourHandSize',
  'exiledCount',
  'cursesOnEnchantedPlayer',
  'goadedCreatures',
  'nonBorgCreatureTypesDiv5',
  'maxSimultaneousStack',
  'chosenCreatureToxic',
]);

const StepScopeSchema = z.enum([
  'self',
  'target',
  'otherTarget',
  'targetYouControl',
  'otherTargetYouControl',
  'targetSubtypeYouControl',
  'targetArtifactCreatureYouControl',
  'targetArtifactOrCreature',
  'targetNoncreatureArtifactYouControl',
  'targetNonEquipmentArtifactYouControl',
  'targetLandYouControl',
  'targetVehicleYouControl',
  'targetEnchantedOrEnchantmentCreatureYouControl',
  'targetWithPlusOneCounterYouControl',
  'targetActivePlayerControls',
  'allCreatures',
  'allCreaturesYouControl',
  'allOtherCreaturesYouControl',
  'allOtherSubtypeYouControl',
  'allSubtypeYouControl',
  'allCreaturesOpponentsControl',
  'allNonblackCreatures',
  'allCreaturesWithPowerAtLeast4YouControl',
  'allCreaturesWithDefenderYouControl',
  'allCreaturesWithCounterYouControl',
  'allCreaturesWithModularYouControl',
  'allTappedCreaturesYouControl',
  'allDidntAttackOrEnterYouControl',
  'allLandCreaturesYouControl',
  'allTokensYouControl',
  'allOtherArtifactCreaturesYouControl',
  'allLandsYouControl',
  'allTreasuresYouControl',
  'allOtherCreatures',
  'allPermanentsWithCounterYouControl',
]);

export const pareto39bTriggerStepFamily = [
  // 1. Combat buffs, keyword grants, animation, copy, counters, tap/untap, goad, phase, control
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39bStepCombatCountersAndBoard'),
      mode: z.enum(['pumpGrantOrAnimate', 'countersAndProliferate', 'tapUntapGoadPhaseOrControl']),
      combatOp: z
        .enum([
          'pumpAndGrant',
          'chooseOneKeyword',
          'grantCantBeBlocked',
          'grantCantBeBlockedByPowerAtMost2',
          'grantExalted',
          'grantMelee',
          'grantFirebending',
          'animateLandOrArtifact',
          'animateTreasures',
          'animateVehicle',
          'setBasePtDynamic',
          'copyTarget',
          'exploreThenMayCopy',
          'millAndAttackRandomPump',
          'attachEquipment',
          'preventCombatDamageAndVigilance',
          'johanVigilance',
          'progressiveLineBuff',
          'goblinFlotilla',
          'doublePowerAndMustBeBlocked',
          'toxicConditionalPump',
          'scryConditionalCounter',
          'putCounterAndTargetTrigger',
          'putCounterAndTapAndMayCopy',
          'putCounterAndDrawIfCoven',
          'putCounterAndUnblockablePair',
        ])
        .optional(),
      counterOp: z
        .enum([
          'put',
          'putDynamic',
          'putEqualToEachToughness',
          'putAndMinusOpponentHand',
          'putIfNoCounter',
          'putAndCheckOddDraw',
          'putAndMillByCounters',
          'putAndDrawLoseByCounters',
          'putAndDrawSacAtThreshold',
          'putAndDestroyAtThreshold',
          'putAndDestroyEqualMv',
          'putAndPhaseOut',
          'putAndGoad',
          'putAndUntap',
          'putAndHaste',
          'putAndDraw',
          'putAndWinAtThreshold',
          'putAndAnimate',
          'putAndBecomeSubtypeCheckDraw',
          'putFloodAndMakeIsland',
          'putBountyWithDeathTrigger',
          'eachPlayerMayPutAndAttackLock',
          'eachPlayerMayPutAndGoad',
          'bolster',
          'moveOne',
          'moveAllFromSelf',
          'moveBetweenControlled',
          'moveXFromSelf',
          'removeOne',
          'removeAll',
          'removeAllIfAllLandsIslands',
          'removeOneDrawAndSacIfZero',
          'removeOneWinHighestLifeIfZero',
          'removeAllAndAddColorless',
          'removeOneAndGrantChoice',
          'removeThreeAndTeamPumpVigilance',
          'proliferate',
          'winAtThreshold',
          'destroyEqualToCounters',
          'exileMvAtMostCounters',
          'corrosionRustSweep',
          'frayingLineRopeCycle',
          'tapForEachFadeCounter',
        ])
        .optional(),
      boardOp: z
        .enum([
          'tap',
          'untap',
          'activePlayerUntapsOneLand',
          'activePlayerMayPayToUntapColor',
          'activePlayerUntapsByGraveyard',
          'sandsOfTimeSwapTap',
          'untapAllLandsCantCast',
          'untapEquippedCreature',
          'goadEnchantedAndCounterSelf',
          'investigatePerGoadedAndUngoad',
          'phaseOutSelf',
          'phaseOutSelfUnlessPay',
          'phaseOutExcessPermanents',
          'highestCountPlayerGainsControl',
          'lowestLifePlayerGainsControl',
          'activePlayerGainsControl',
          'activePlayerGainsControlUntapCounterHaste',
          'activePlayerUntapsAndGainsControl',
          'opponentMayGainControlUntapGoad',
          'targetOpponentGainsControlAndCounter',
          'threatenTargetCreature',
          'leftPlayerGainsControl',
          'detainTarget',
          'twoPileAttackRestriction',
          'twoPileBlockRestriction',
          'skipChosenPhase',
          'chaosMoonOddEven',
          'chaosDragonRollD20',
          'flipCoinTurnFaceDown',
          'flipCoinBounceSelf',
          'flipCoinFuseCounter',
          'jacePayOrCantAttackSubtype',
          'peaceInOurTimeCombatDraw',
        ])
        .optional(),
      stepScope: StepScopeSchema.optional(),
      interveningCheck: StepInterveningCheckSchema.optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      scaleBy: StepDynamicScaleSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(6).optional(),
      counter: CounterKindSchema.optional(),
      counterName: z.string().min(1).max(24).optional(),
      counterCount: z.int().min(1).max(20).optional(),
      thresholdCount: z.int().min(1).max(120).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      secondSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      color: ColorSchema.optional(),
      excludeColor: ColorSchema.optional(),
      namedCard: z.string().min(1).max(40).optional(),
      optionalManaCost: ManaCostSchema.optional(),
      optionalEnergyCost: z.int().min(1).max(10).optional(),
      optionalSacrificeToken: z.literal(true).optional(),
      may: z.literal(true).optional(),
      onceOnly: z.literal(true).optional(),
      permanentDuration: z.literal(true).optional(),
      untilNextTurn: z.literal(true).optional(),
      upToOne: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      const prefix =
        effect.optionalManaCost !== undefined
          ? `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, `
          : effect.optionalEnergyCost !== undefined
            ? `You may pay ${'{E}'.repeat(effect.optionalEnergyCost)}. If you do, `
            : '';

      if (effect.mode === 'pumpGrantOrAnimate') {
        const pt =
          effect.scaleBy !== undefined
            ? '+X/+X'
            : effect.powerDelta !== undefined || effect.toughnessDelta !== undefined
              ? `${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)}`
              : '';
        const kws = (effect.keywords ?? []).map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(', ');
        const subject = effect.stepScope === 'self' ? self : who;
        if (effect.combatOp === 'animateLandOrArtifact' || effect.combatOp === 'animateTreasures') {
          return `${cap(`${prefix}${subject} becomes a ${String(effect.basePower ?? 3)}/${String(effect.baseToughness ?? 3)} creature`)}.`;
        }
        if (effect.combatOp === 'copyTarget') {
          return `${cap(`${prefix}${self} becomes a copy of ${who}`)}.`;
        }
        const parts: string[] = [];
        if (pt.length > 0) parts.push(`gets ${pt}`);
        if (kws.length > 0) parts.push(`gains ${kws}`);
        if (parts.length === 0) parts.push('gains an advantage');
        return `${cap(`${prefix}${subject} ${parts.join(' and ')} until end of turn`)}.`;
      }

      if (effect.mode === 'countersAndProliferate') {
        const cname =
          effect.counterName ?? COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
        const cnt =
          effect.counterOp === 'putDynamic' || effect.scaleBy !== undefined
            ? 'X'
            : numberWord(effect.counterCount ?? 1);
        if (effect.counterOp === 'proliferate') return 'Proliferate.';
        if (effect.counterOp === 'bolster') return 'Bolster X.';
        if (effect.counterOp === 'moveOne' || effect.counterOp === 'moveBetweenControlled') {
          return `Move a ${cname} counter onto ${who}.`;
        }
        if (effect.counterOp === 'moveAllFromSelf') {
          return `You may move all counters from ${self} onto ${who}.`;
        }
        if (effect.counterOp === 'removeOne' || effect.counterOp === 'removeAll') {
          return `Remove ${effect.counterOp === 'removeAll' ? 'all' : 'a'} ${cname} counter from ${self}.`;
        }
        if (effect.counterOp === 'winAtThreshold') {
          return `If ${self} has ${String(effect.thresholdCount ?? 10)} or more ${cname} counters on it, you win the game.`;
        }
        return `${cap(`${prefix}${effect.may === true ? 'you may ' : ''}put ${cnt} ${cname} counter on ${effect.stepScope === 'self' ? self : who}`)}.`;
      }

      switch (effect.boardOp) {
        case 'untap':
        case 'activePlayerUntapsOneLand':
        case 'untapEquippedCreature':
          return `${cap(`${prefix}untap ${effect.stepScope === 'self' ? self : who}`)}.`;
        case 'phaseOutSelf':
        case 'phaseOutSelfUnlessPay':
          return `${cap(`${self} phases out`)}.`;
        case 'activePlayerGainsControl':
        case 'activePlayerGainsControlUntapCounterHaste':
        case 'highestCountPlayerGainsControl':
        case 'lowestLifePlayerGainsControl':
          return `That player gains control of ${self}.`;
        case 'skipChosenPhase':
          return 'That player chooses draw step, main phase, or combat phase and skips it this turn.';
        case 'detainTarget':
          return `Detain ${who}.`;
        default:
          return `${cap(`${prefix}tap ${effect.stepScope === 'self' ? self : who}`)}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39B_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. Library look/reveal/impulse/Kinship, draw/discard/mill/surveil/scry/explore/connive, search/put-from-hand
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39bStepLibraryCardFlowAndKinship'),
      mode: z.enum(['kinship', 'lookRevealOrImpulseExile', 'drawDiscardMillSurveil', 'searchOrPutFromHand']),
      kinshipOutcome: z
        .enum([
          'damageEachCreature',
          'putCounterSelf',
          'wheelDiscardDraw4',
          'teamFlying',
          'freeCastOrPlay',
          'eachOpponentMills',
          'pumpSelf',
          'pumpAndKeywordsSelf',
          'eachOpponentDiscards',
          'gainLife',
          'eachOpponentLosesLife',
        ])
        .optional(),
      libraryOp: z
        .enum([
          'heraldsHornTopChosenType',
          'countrysideCrusherMillLands',
          'sinProdderRevealOrDamage',
          'impulseExileTopX',
          'impulseExileTopFaceDown',
          'impulseExileTopUntilNextCombat',
          'scryThenImpulseExileAndPump',
          'lookTopXPutPermanentMvAtMost3',
          'lookTop4RevealCreaturePowerAtMost3',
          'revealUntilLandToHand',
          'revealUntilTwoLandsToBfSacEndStep',
          'revealTopXDistinctPowerCreaturesVehicles',
          'revealTop5ByCastNoncreatureTypes',
          'revealTop4SubtypeToHand',
          'exileUntilNonlandCastIfMvAtMostLifeGained',
          'exileUntilNonlandOppCastFree',
          'eachPlayerExilesUntilNonlandCastTwo',
          'discoverN',
          'vividExileTopPerColor',
          'omnathLookTopThreePips',
          'partyThrasherDiscardExileTwoChooseOne',
          'corruptedOpponentsExileTopFaceDown',
          'duplicitySwapHandWithExiled',
          'exileTopFaceDown',
          'putRandomExiledOntoBfTapped',
          'castRandomExiledFree',
          'copyAndCastExiledFree',
          'flipCoinSacReturnRandomExiled',
          'fightRiggingCounterAndPlayExiled',
          'cemeteryTamperingMillAndPlayExiled',
          'valakutExplorationDumpExiledDamage',
          'keenDuelistRevealAndLoseMvLife',
          'parleyRevealDrawCounterSelf',
          'manifestTopYourLibrary',
          'manifestTopActivePlayerLibrary',
          'cloakTopYourLibrary',
          'mysteriousSphereCopyExiled',
        ])
        .optional(),
      cardFlowOp: z
        .enum([
          'draw',
          'drawDynamic',
          'drawAndLoseLife',
          'drawAndLoseLifeDynamic',
          'drawAndBlight',
          'drawAndRemoveCounters',
          'drawThenDiscard',
          'drawThenDiscardUnless5DistinctLands',
          'drawToTen',
          'discard',
          'discardHandDrawN',
          'mill',
          'millDynamic',
          'surveil',
          'surveilDynamic',
          'surveilLifeGainedToHand',
          'scry',
          'connive',
          'forage',
          'venture',
          'drawIfInitiativeAndDungeon',
          'tallymanMorbidDrawLose',
          'betorToughnessTiers',
          'secondDoctorEachPlayerMayDraw',
          'kynaiosDrawAndLandDrop',
          'activePlayerLosesLifeAndDiscards',
          'discardLoseLifeAndSacCreature',
          'activePlayerDraws',
          'eachPlayerOtherThanActiveDrawsPerCurse',
          'payAnyLifeDrawThatMany',
          'exileCardFromYourGraveyard',
          'sarekFederationDrawAndPump',
          'goliathHatcheryToxicDraw',
          'sigardasSplendorNoteLifeDraw',
          'wondrousCrucibleMillExileCopyCast',
          'kefkaExileRandomOppGyCastFree',
          'amplifireRevealCreatureDoublePt',
          'keeperOfDarkPactsDoublingDrawLose',
        ])
        .optional(),
      searchOp: z
        .enum([
          'activePlayerLose3SearchToHand',
          'payLifeSearchToTop',
          'searchLibraryOrGySubtypeToBf',
          'searchBasicLandToBfTapped',
          'putSubtypeFromHandToBfAndWinCheck',
          'putCreatureFromHandToBf',
          'kynaiosLandDrop',
        ])
        .optional(),
      interveningCheck: StepInterveningCheckSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      scaleBy: StepDynamicScaleSchema.optional(),
      powerDelta: z.int().min(-10).max(10).optional(),
      toughnessDelta: z.int().min(-10).max(10).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      counter: CounterKindSchema.optional(),
      counterName: z.string().min(1).max(24).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      thresholdCount: z.int().min(1).max(30).optional(),
      optionalManaCost: ManaCostSchema.optional(),
      optionalLifeCost: z.int().min(1).max(10).optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      if (effect.mode === 'kinship') {
        return `You may look at the top card of your library. If it shares a creature type with ${self}, you may reveal it.`;
      }
      if (effect.mode === 'lookRevealOrImpulseExile') {
        const n = effect.scaleBy !== undefined ? 'X' : numberWord(effect.amount ?? 1);
        return `Exile or reveal the top ${n} card(s) of your library.`;
      }
      if (effect.mode === 'searchOrPutFromHand') {
        return effect.searchOp === 'putCreatureFromHandToBf' ||
          effect.searchOp === 'putSubtypeFromHandToBfAndWinCheck'
          ? 'You may put a creature card from your hand onto the battlefield.'
          : 'Search your library for a card, then shuffle.';
      }
      const amt = effect.scaleBy !== undefined ? 'X' : numberWord(effect.amount ?? 1);
      switch (effect.cardFlowOp) {
        case 'surveil':
        case 'surveilDynamic':
          return `Surveil ${effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1)}.`;
        case 'scry':
          return `Scry ${String(effect.amount ?? 1)}.`;
        case 'mill':
        case 'millDynamic':
          return `Mill ${amt} cards.`;
        case 'discard':
          return `Discard ${amt} card(s).`;
        case 'venture':
          return 'Venture into the dungeon.';
        case 'forage':
          return 'You may forage.';
        case 'connive':
          return `${cap(effect.target !== undefined ? ctx.who(effect.target) : self)} connives.`;
        default:
          return `Draw ${amt} card(s).`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39B_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 3. Graveyard recursion/reanimation, upkeep/end-step sacrifice-unless costs, blink/bounce/exile/destroy/vote
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39bStepGraveyardRemovalAndBlink'),
      mode: z.enum(['graveyardRecursion', 'sacrificeOrUpkeepUnless', 'exileBlinkBounceOrDestroy']),
      gyOp: z
        .enum([
          'returnSelfFromGyToHand',
          'returnSelfFromGyToBf',
          'returnSelfFromGyToBfRollD4',
          'returnTargetCreatureToHand',
          'returnTargetCreatureToHandAndDrainIfArtifacts8',
          'returnTargetCreatureToBf',
          'returnTargetCreatureToBfWithFinality',
          'returnTargetCreatureMvAtMostScaleToBf',
          'returnTargetCreatureHandOrBfByLifeGained',
          'returnTargetVehicleToBfHasteBounceNextEnd',
          'returnTargetSubtypeToBf',
          'returnRandomCreatureToHand',
          'eachPlayerReturnsAllNamedSelfToBf',
          'millAndReturnUpToTwoSubtypeToHand',
          'millAndMayReturnCreatureToHand',
          'winterExileGy4TypesPutPermanentFinality',
          'sotheraSacPutExiledWith2Counters',
          'witchOfTheMoorsOppSacAndReturnGy',
          'betorCountersAndReanimateByLifeLost',
          'halanaGisaMill4CastZombieWithCounters',
        ])
        .optional(),
      unlessOp: z
        .enum([
          'sacrificeSelfUnlessPayMana',
          'sacrificeSelfUnlessPayManaPerCounter',
          'sacrificeSelfUnlessPayManaPerHand',
          'sacrificeSelfUnlessPayEnergy',
          'sacrificeSelfUnlessDiscard',
          'sacrificeSelfUnlessDiscardDestroyOp',
          'sacrificeSelfUnlessSacrificeLand',
          'sacrificeSelfUnlessSacrificeEnchantment',
          'sacrificeSelfUnlessSacrificeCreature',
          'sacrificeSelfUnlessReturnUntappedSubtype',
          'sacrificeSelfUnlessExileTopCreatureFromGy',
          'sacrificeSelfUnlessBottomGyCard',
          'sacrificeSelfUnlessRemoveCounter',
          'sacrificeSelfAndDamageUnlessSacrificeSubtype',
          'sacrificeOtherOrTapAndLoseLife',
          'sacrificeOtherOrDealDamageToYou',
          'sacrificeSelf',
          'sacrificeCreature',
          'sacrificeNonlandPermanent',
          'sacrificePermanentUnlessGainedLife',
          'sacrificeCreatureGainToughnessLife',
          'sacrificeSubtypeDrawCard',
          'discardOrSacrificeSelfAndDraw',
          'sacrificeTwoSubtypesToUntapSelf',
          'sacrificeSelfGrantUnblockable',
          'tapSelfUnlessPayMana',
          'tapSelfUnlessPayLife',
          'putCounterPayOrTapAndDamageSelf',
          'exileCreatureFromGyForCounterOrSacSelf',
          'eachPlayerSacPermanentUnlessDiscard',
          'eachPlayerLoseLifeUnlessSacNontokenCreature',
          'eachOpponentMaySacOrDiscardElseDamage',
          'eachOpponentMaySacNontokenElseLoseLifePerGy',
          'targetOpponentLoseLifeUnlessSacOrDiscard',
          'targetOpponentMaySacTwoElseDrawTwo',
          'anyOpponentMaySacCreatureToTapGainDraw',
          'anyPlayerSacTwoLandsOrTake5DestroySelf',
          'removeDelayCountersLoseUnlessPay',
          'infernalDenizenSacTwoSwampsOrTapSteal',
        ])
        .optional(),
      boardOp: z
        .enum([
          'blinkTargetUnderYourControl',
          'blinkTargetUnderOwnersControl',
          'blinkTargetAndExtraEndStep',
          'blinkArtifactAndCreature',
          'bounceTarget',
          'bounceSelf',
          'bounceOtherCreatureForPowerCountersOrSelf',
          'exileSelf',
          'exileTargetFromGyWithMemoryCounter',
          'tuckOpponentRejectionCreatures',
          'destroyCreaturesMvEqualSelfCounters',
          'sirensCallDestroyNonAttackingNonWalls',
          'coercivePortalVote',
          'galadrielVote',
          'felotharVote',
          'payLifeReturnSelfToHand',
          'attachCurseToOpponentDrawTwo',
        ])
        .optional(),
      interveningCheck: StepInterveningCheckSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      scaleBy: StepDynamicScaleSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      color: ColorSchema.optional(),
      optionalManaCost: ManaCostSchema.optional(),
      optionalLifeCost: z.int().min(1).max(10).optional(),
      optionalEnergyCost: z.int().min(1).max(10).optional(),
      optionalDiscardCount: z.int().min(1).max(5).optional(),
      optionalSacrificeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      optionalExileColorCreatureFromGy: ColorSchema.optional(),
      chosenCreatureType: z.literal(true).optional(),
      may: z.literal(true).optional(),
      upToOne: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target card';
      if (effect.mode === 'graveyardRecursion') {
        if (effect.gyOp === 'returnSelfFromGyToHand')
          return `Return ${self} from your graveyard to your hand.`;
        if (effect.gyOp === 'returnSelfFromGyToBf')
          return `Return ${self} from your graveyard to the battlefield.`;
        return `Return ${who} from your graveyard to the battlefield.`;
      }
      if (effect.mode === 'sacrificeOrUpkeepUnless') {
        if (effect.unlessOp === 'tapSelfUnlessPayMana' || effect.unlessOp === 'tapSelfUnlessPayLife') {
          return `Tap ${self} unless you pay the cost.`;
        }
        return `Sacrifice ${self} unless you pay the cost.`;
      }
      if (effect.boardOp === 'bounceSelf') return `Return ${self} to its owner's hand.`;
      if (effect.boardOp === 'exileSelf') return `Exile ${self}.`;
      return `Exile ${who}, then return it to the battlefield.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39B_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. Step damage, life gain/loss/set/double/win, mana/energy, and delayed step triggers / inline grants
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39bStepDamageLifeManaAndDelayed'),
      mode: z.enum(['damageOrLife', 'manaOrEnergy', 'delayedStepAction']),
      damageLifeOp: z
        .enum([
          'dealDamage',
          'dealDamageAndGainLifeDealt',
          'dealDamageToEachOtherControlledCreature',
          'dealDamageToYouUnlessEnteredThisTurn',
          'dealDamageAndAttackIfAble',
          'deal15ToOppCreatureAndPowerToYou',
          'tapNonAttackingAndDamageCount',
          'domainGainLifeAndTake3',
          'sphinxSovereignUntappedGainElseDrain',
          'gainLife',
          'gainLifeDynamic',
          'gainLifeEqualToTargetPower',
          'loseLife',
          'loseLifeDynamic',
          'loseLifeUnlessControlAnotherColorless',
          'eachOpponentLosesLife',
          'eachOpponentLosesLifeDynamic',
          'damagedOpponentsLoseLifeGained',
          'activePlayerLosesLifeDynamic',
          'activePlayerTakesDamageDynamic',
          'activePlayerTakesDamageUnlessPayPerCounter',
          'setLifeTotal',
          'doubleLifeTotalLoseAt1000',
          'winGame',
          'targetPhoenixDealsPowerDamage',
          'pumpSelfAndGainLife',
        ])
        .optional(),
      manaOp: z
        .enum([
          'addColorlessPerArtifact',
          'getEnergyEqualSelfPowerAndMayPayForCounters',
          'addManaOnNextMainEqualSpent',
        ])
        .optional(),
      delayedOp: z
        .enum([
          'sacrificeTargetAtNextEndStep',
          'sacrificeSelfAtNextEndStep',
          'destroyTargetAtNextEndStep',
          'destroySelfAtNextEndStep',
          'discardAtNextEndStep',
          'exileAndReturnAtNextEndStep',
          'exileXAndReturnAtNextEndStep',
          'returnSelfToHandAtNextEndStep',
          'returnSelfFromGyToBfWithCounterAtNextEndStep',
          'gainLifeAndReturnSelfFromGyAtNextEndStep',
          'loseLifeAndReturnSelfFromGyAtNextEndStep',
          'additionalDamageAtNextUpkeepUnlessPay',
          'twoAdditionalCombatPhasesUntapAttackers',
          'drawPerDamagedPlayerNextMain',
          'grantAllCreaturesUpkeepSacUnlessPay',
          'grantAllEnchantmentsUpkeepSacUnlessPay',
          'grantSubtypeUpkeepDamage',
          'grantControlledCreaturesPumpAndUpkeepDamage',
          'thresholdGrantUpkeepEffect',
        ])
        .optional(),
      recipient: z
        .enum([
          'you',
          'activePlayer',
          'eachOpponent',
          'target',
          'targetPlayerOrPlaneswalker',
          'anyTarget',
          'chosenPlayer',
        ])
        .optional(),
      interveningCheck: StepInterveningCheckSchema.optional(),
      amount: z.int().min(1).max(30).optional(),
      secondAmount: z.int().min(1).max(30).optional(),
      scaleBy: StepDynamicScaleSchema.optional(),
      multiplier: z.int().min(1).max(5).optional(),
      counter: CounterKindSchema.optional(),
      counterName: z.string().min(1).max(24).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      namedCard: z.string().min(1).max(40).optional(),
      manaCost: ManaCostSchema.optional(),
      powerDelta: z.int().min(-10).max(10).optional(),
      toughnessDelta: z.int().min(-10).max(10).optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'each opponent';
      const amt = effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1);
      if (effect.mode === 'manaOrEnergy') {
        if (effect.manaOp === 'getEnergyEqualSelfPowerAndMayPayForCounters') {
          return `You get an amount of {E} equal to ${self}'s power.`;
        }
        return 'Add {C} for each artifact you control.';
      }
      if (effect.mode === 'delayedStepAction') {
        switch (effect.delayedOp) {
          case 'discardAtNextEndStep':
            return `Discard ${numberWord(effect.amount ?? 1)} cards at the beginning of the next end step.`;
          case 'destroySelfAtNextEndStep':
            return `Destroy ${self} at the beginning of the next end step.`;
          case 'sacrificeSelfAtNextEndStep':
            return `Sacrifice ${self} at the beginning of the next end step.`;
          case 'sacrificeTargetAtNextEndStep':
            return `Sacrifice ${who} at the beginning of the next end step.`;
          case 'destroyTargetAtNextEndStep':
            return `Destroy ${who} at the beginning of the next end step.`;
          case 'exileAndReturnAtNextEndStep':
            return `Exile ${who}. Return it to the battlefield under its owner's control at the beginning of the next end step.`;
          case 'exileXAndReturnAtNextEndStep':
            return "Exile up to X target creatures. Return them to the battlefield under their owners' control at the beginning of the next end step.";
          case 'returnSelfToHandAtNextEndStep':
            return `Return ${self} to its owner's hand at the beginning of the next end step.`;
          case 'returnSelfFromGyToBfWithCounterAtNextEndStep':
            return `Return ${self} from your graveyard to the battlefield with a +1/+1 counter on it at the beginning of the next end step.`;
          case 'gainLifeAndReturnSelfFromGyAtNextEndStep':
            return `You gain ${amt} life. Return ${self} from your graveyard to your hand at the beginning of the next end step.`;
          case 'loseLifeAndReturnSelfFromGyAtNextEndStep':
            return `You lose ${amt} life. Return ${self} from your graveyard to your hand at the beginning of the next end step.`;
          case 'additionalDamageAtNextUpkeepUnlessPay':
            return `At the beginning of that player's next upkeep, ${self} deals ${amt} damage to them unless they pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{2}'}.`;
          case 'twoAdditionalCombatPhasesUntapAttackers':
            return 'Untap all attacking creatures. After this phase, there are two additional combat phases.';
          case 'drawPerDamagedPlayerNextMain':
            return 'At the beginning of your next main phase, draw a card for each player dealt combat damage this turn.';
          case 'grantAllCreaturesUpkeepSacUnlessPay':
            return `Each creature gains "At the beginning of your upkeep, sacrifice this creature unless you pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}'}."`;
          case 'grantAllEnchantmentsUpkeepSacUnlessPay':
            return `Each enchantment gains "At the beginning of your upkeep, sacrifice this enchantment unless you pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}'}."`;
          case 'grantSubtypeUpkeepDamage':
            return `Each ${effect.subtype ?? 'creature'} deals ${amt} damage to its controller at the beginning of their upkeep.`;
          case 'grantControlledCreaturesPumpAndUpkeepDamage':
            return `Creatures you control get +${String(effect.powerDelta ?? 1)}/+${String(effect.toughnessDelta ?? 0)} and deal ${amt} damage to you at the beginning of your upkeep.`;
          case 'thresholdGrantUpkeepEffect':
          default:
            return `Sacrifice ${self} at the beginning of the next end step.`;
        }
      }
      switch (effect.damageLifeOp) {
        case 'winGame':
          return 'You win the game.';
        case 'setLifeTotal':
          return `Your life total becomes ${String(effect.amount ?? 5)}.`;
        case 'doubleLifeTotalLoseAt1000':
          return 'Double your life total.';
        case 'gainLife':
        case 'gainLifeDynamic':
        case 'gainLifeEqualToTargetPower':
          return `You gain ${amt} life.`;
        case 'loseLife':
        case 'loseLifeDynamic':
        case 'loseLifeUnlessControlAnotherColorless':
          return `You lose ${amt} life.`;
        case 'eachOpponentLosesLife':
        case 'eachOpponentLosesLifeDynamic':
        case 'damagedOpponentsLoseLifeGained':
          return `Each opponent loses ${amt} life.`;
        case 'activePlayerLosesLifeDynamic':
          return `That player loses ${amt} life.`;
        default: {
          const dest =
            effect.recipient === 'you'
              ? 'you'
              : effect.recipient === 'activePlayer' || effect.recipient === 'chosenPlayer'
                ? 'that player'
                : effect.recipient === 'eachOpponent'
                  ? 'each opponent'
                  : who;
          return `${cap(`${self} deals ${amt} damage to ${dest}`)}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39B_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
