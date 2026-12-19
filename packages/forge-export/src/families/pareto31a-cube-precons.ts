import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'artifact colors keywords name power predefined subtypes toughness';

function unmappedFields(
  rootKeys: string,
  withTarget = false,
  withToken = false,
  withFilter = false,
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(withToken ? { token: TOKEN_FIELDS } : {}),
    ...(withFilter ? { filter: TARGET_FILTER_FIELDS } : {}),
  };
}

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Pump',
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  } as ForgeEffectMapping<K>;
}

export const pareto31aCubePreconsForge = {
  fields: {
    drawAndPutFromHandOnTopOfLibrary: unmappedFields('drawCount kind putCount'),
    lookAtTopOfTargetPlayersLibraryMayPutOnBottom: unmappedFields('kind target', true),
    exileTargetPlayersLibraryAndShuffleHandIn: unmappedFields('kind target', true),
    targetPlayerExilesCardFromGraveyard: unmappedFields('count kind target', true),
    destroyAllPermanentsTargetPlayerControls: unmappedFields('filter kind target', true, false, true),
    grantCastSorceriesAsThoughFlashUntilNextTurn: unmappedFields('kind'),
    putFromHandOntoBattlefieldWithHasteAndDelayedLeave: unmappedFields(
      'delayedAction kind optional tappedAndAttacking',
    ),
    reanimateFromAnyGraveyardAndLoseLifeEqualToMv: unmappedFields('kind target', true),
    eachPlayerReturnsCreatureFromGraveyardToBattlefield: unmappedFields('kind'),
    livingDeathSwapGraveyardsAndBattlefield: unmappedFields('kind'),
    eachPlayerMayPutCardFromHandOntoBattlefield: unmappedFields('cardTypes kind'),
    targetPlayerCreatesToken: unmappedFields('count kind target token', true, true),
    putTargetsOnTopOfOwnersLibraries: unmappedFields('beneathTopX kind target', true),
    exileTopAndPlayUntilEndOfNextTurn: unmappedFields('count kind untilEndOfNextTurnLead'),
    exileNonlandAndOtherPlayersCreateTokenCopy: unmappedFields('kind target', true),
    destroyAllExceptCommanders: unmappedFields('cardTypes kind'),
    mayPutCardFromHandOnBottomThenDraw: unmappedFields('count kind'),
    eachOpponentGetsUpkeepDamageEmblem: unmappedFields('amount kind'),
    dealDamageExileIfDiesThisTurn: unmappedFields('amount kind sourceName target', true),
    putLoyaltyCounterOnEachMatchingPlaneswalker: unmappedFields('color count kind'),
    createHastySacEndStepTokens: unmappedFields('count kind token', false, true),
    castTargetInstantOrSorceryFromGraveyardExileInstead: unmappedFields('kind maxManaValue target', true),
    createEndStepDynamicZombieEmblem: unmappedFields('baseCount kind'),
    createSpellTargetStealEmblem: unmappedFields('kind'),
    searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep: unmappedFields('cardTypes kind'),
    maySacrificeMatchingIfYouDoDestroyTarget: unmappedFields('kind reflexiveWhen sacrificeType target', true),
    createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact: unmappedFields('count kind target', true),
    turnTargetIntoBaseCreatureLosingAbilities: unmappedFields(
      'color kind power subtype target toughness',
      true,
    ),
    putPermanentFromHandOrGraveyardOntoBattlefield: unmappedFields('cardType kind'),
    swordBlinkAndRampBasicLand: unmappedFields('kind target', true),
    exileTargetAndControllerGainsLifeEqualToPower: unmappedFields('kind target', true),
    targetPlayerDrawsAndDiscardsEnhancedIfMainPhase: unmappedFields(
      'discardCount drawCount kind mainPhaseDiscardCount target',
      true,
    ),
    exileTargetAndOptionalSecondIfMainPhase: unmappedFields('kind target', true),
    dealDamageEnhancedIfDelirium: unmappedFields('amount enhancedAmount kind sourceName target', true),
    animateLandWithCountersAndKeywordsPermanently: unmappedFields(
      'counters keywords kind subtype target',
      true,
    ),
    createLandsIndestructibleEmblemAndSearchSubtypesTapped: unmappedFields('kind subtype'),
    createCombatDamageLifeFloorEmblem: unmappedFields('floor kind'),
    artifactBecomesCopyOfAnotherControlledUntilEot: unmappedFields('kind target', true),
    drawEqualToGreatestPowerNonSubtype: unmappedFields('excludedSubtype kind'),
    eachOtherPlayerSacrificesAndCreateTokensPerSacrificed: unmappedFields('kind token', false, true),
    monarchUpkeepPutLandOrCreatureFromHand: unmappedFields('kind'),
    banefireVariableDamage: unmappedFields('kind sourceName target threshold', true),
    nonSubtypeCreaturesGainIndestructibleUntilNextTurn: unmappedFields('excludedSubtype kind'),
    createTokenWithHasteAttacksIfAble: unmappedFields('kind token', false, true),
    millAndMayReturnCreatureFromGraveyardToHand: unmappedFields('count kind'),
    exileEnchantmentOrTappedArtifactOrCreature: unmappedFields('kind target', true),
    exchangeControlOfOwnPermanentAndOpponentSmallCreature: unmappedFields('kind maxPower target', true),
    putDepartedSourceIntoOwnerLibraryThirdFromTop: unmappedFields('kind'),
    setSubtypeCreaturesBasePtAndAddSubtypeUntilEot: unmappedFields(
      'addedSubtype kind power subtype toughness',
    ),
    pumpOtherControlledCreaturesAndGrantKeywordUntilEot: unmappedFields('keyword kind power toughness'),
  },
  effects: {
    drawAndPutFromHandOnTopOfLibrary: unmappedEffect('drawAndPutFromHandOnTopOfLibrary'),
    lookAtTopOfTargetPlayersLibraryMayPutOnBottom: unmappedEffect(
      'lookAtTopOfTargetPlayersLibraryMayPutOnBottom',
    ),
    exileTargetPlayersLibraryAndShuffleHandIn: unmappedEffect('exileTargetPlayersLibraryAndShuffleHandIn'),
    targetPlayerExilesCardFromGraveyard: unmappedEffect('targetPlayerExilesCardFromGraveyard'),
    destroyAllPermanentsTargetPlayerControls: unmappedEffect('destroyAllPermanentsTargetPlayerControls'),
    grantCastSorceriesAsThoughFlashUntilNextTurn: unmappedEffect(
      'grantCastSorceriesAsThoughFlashUntilNextTurn',
    ),
    putFromHandOntoBattlefieldWithHasteAndDelayedLeave: unmappedEffect(
      'putFromHandOntoBattlefieldWithHasteAndDelayedLeave',
    ),
    reanimateFromAnyGraveyardAndLoseLifeEqualToMv: unmappedEffect(
      'reanimateFromAnyGraveyardAndLoseLifeEqualToMv',
    ),
    eachPlayerReturnsCreatureFromGraveyardToBattlefield: unmappedEffect(
      'eachPlayerReturnsCreatureFromGraveyardToBattlefield',
    ),
    livingDeathSwapGraveyardsAndBattlefield: unmappedEffect('livingDeathSwapGraveyardsAndBattlefield'),
    eachPlayerMayPutCardFromHandOntoBattlefield: unmappedEffect(
      'eachPlayerMayPutCardFromHandOntoBattlefield',
    ),
    targetPlayerCreatesToken: unmappedEffect('targetPlayerCreatesToken'),
    putTargetsOnTopOfOwnersLibraries: unmappedEffect('putTargetsOnTopOfOwnersLibraries'),
    exileTopAndPlayUntilEndOfNextTurn: unmappedEffect('exileTopAndPlayUntilEndOfNextTurn'),
    exileNonlandAndOtherPlayersCreateTokenCopy: unmappedEffect('exileNonlandAndOtherPlayersCreateTokenCopy'),
    destroyAllExceptCommanders: unmappedEffect('destroyAllExceptCommanders'),
    mayPutCardFromHandOnBottomThenDraw: unmappedEffect('mayPutCardFromHandOnBottomThenDraw'),
    eachOpponentGetsUpkeepDamageEmblem: unmappedEffect('eachOpponentGetsUpkeepDamageEmblem'),
    dealDamageExileIfDiesThisTurn: unmappedEffect('dealDamageExileIfDiesThisTurn'),
    putLoyaltyCounterOnEachMatchingPlaneswalker: unmappedEffect(
      'putLoyaltyCounterOnEachMatchingPlaneswalker',
    ),
    createHastySacEndStepTokens: unmappedEffect('createHastySacEndStepTokens'),
    castTargetInstantOrSorceryFromGraveyardExileInstead: unmappedEffect(
      'castTargetInstantOrSorceryFromGraveyardExileInstead',
    ),
    createEndStepDynamicZombieEmblem: unmappedEffect('createEndStepDynamicZombieEmblem'),
    createSpellTargetStealEmblem: unmappedEffect('createSpellTargetStealEmblem'),
    searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep: unmappedEffect(
      'searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep',
    ),
    maySacrificeMatchingIfYouDoDestroyTarget: unmappedEffect('maySacrificeMatchingIfYouDoDestroyTarget'),
    createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact: unmappedEffect(
      'createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact',
    ),
    turnTargetIntoBaseCreatureLosingAbilities: unmappedEffect('turnTargetIntoBaseCreatureLosingAbilities'),
    putPermanentFromHandOrGraveyardOntoBattlefield: unmappedEffect(
      'putPermanentFromHandOrGraveyardOntoBattlefield',
    ),
    swordBlinkAndRampBasicLand: unmappedEffect('swordBlinkAndRampBasicLand'),
    exileTargetAndControllerGainsLifeEqualToPower: unmappedEffect(
      'exileTargetAndControllerGainsLifeEqualToPower',
    ),
    targetPlayerDrawsAndDiscardsEnhancedIfMainPhase: unmappedEffect(
      'targetPlayerDrawsAndDiscardsEnhancedIfMainPhase',
    ),
    exileTargetAndOptionalSecondIfMainPhase: unmappedEffect('exileTargetAndOptionalSecondIfMainPhase'),
    dealDamageEnhancedIfDelirium: unmappedEffect('dealDamageEnhancedIfDelirium'),
    animateLandWithCountersAndKeywordsPermanently: unmappedEffect(
      'animateLandWithCountersAndKeywordsPermanently',
    ),
    createLandsIndestructibleEmblemAndSearchSubtypesTapped: unmappedEffect(
      'createLandsIndestructibleEmblemAndSearchSubtypesTapped',
    ),
    createCombatDamageLifeFloorEmblem: unmappedEffect('createCombatDamageLifeFloorEmblem'),
    artifactBecomesCopyOfAnotherControlledUntilEot: unmappedEffect(
      'artifactBecomesCopyOfAnotherControlledUntilEot',
    ),
    drawEqualToGreatestPowerNonSubtype: unmappedEffect('drawEqualToGreatestPowerNonSubtype'),
    eachOtherPlayerSacrificesAndCreateTokensPerSacrificed: unmappedEffect(
      'eachOtherPlayerSacrificesAndCreateTokensPerSacrificed',
    ),
    monarchUpkeepPutLandOrCreatureFromHand: unmappedEffect('monarchUpkeepPutLandOrCreatureFromHand'),
    banefireVariableDamage: unmappedEffect('banefireVariableDamage'),
    nonSubtypeCreaturesGainIndestructibleUntilNextTurn: unmappedEffect(
      'nonSubtypeCreaturesGainIndestructibleUntilNextTurn',
    ),
    createTokenWithHasteAttacksIfAble: unmappedEffect('createTokenWithHasteAttacksIfAble'),
    millAndMayReturnCreatureFromGraveyardToHand: unmappedEffect(
      'millAndMayReturnCreatureFromGraveyardToHand',
    ),
    exileEnchantmentOrTappedArtifactOrCreature: unmappedEffect('exileEnchantmentOrTappedArtifactOrCreature'),
    exchangeControlOfOwnPermanentAndOpponentSmallCreature: unmappedEffect(
      'exchangeControlOfOwnPermanentAndOpponentSmallCreature',
    ),
    putDepartedSourceIntoOwnerLibraryThirdFromTop: unmappedEffect(
      'putDepartedSourceIntoOwnerLibraryThirdFromTop',
    ),
    setSubtypeCreaturesBasePtAndAddSubtypeUntilEot: unmappedEffect(
      'setSubtypeCreaturesBasePtAndAddSubtypeUntilEot',
    ),
    pumpOtherControlledCreaturesAndGrantKeywordUntilEot: unmappedEffect(
      'pumpOtherControlledCreaturesAndGrantKeywordUntilEot',
    ),
  },
} as const;
