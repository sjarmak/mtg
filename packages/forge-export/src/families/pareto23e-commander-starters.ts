import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, hasTarget: boolean): ForgeEffectShape {
  return hasTarget
    ? {
        '': rootKeys,
        target: TARGET_FIELDS,
        'target.filter': TARGET_FILTER_FIELDS,
        'target.restriction': TARGET_RESTRICTION_FIELDS,
      }
    : { '': rootKeys };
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

export const pareto23eCommanderStartersForge = {
  fields: {
    chooseCreatureTypeBoardEffect: unmappedFields(
      'action affected count keyword kind lifePer power singleCard toughness',
      false,
    ),
    chooseCreatureTypeTargetedEffect: unmappedFields('action kind powerPer target toughnessPer', true),
    victimizeReanimate: unmappedFields('kind tapped target', true),
    searchZonesForAuraAttachedToSelf: unmappedFields('kind', false),
    amassKeywordAction: unmappedFields('count kind printedReminder subtype', false),
    sacrificeSelfUnlessRemoveCounter: unmappedFields('count counter kind', false),
    eachCreatureDealsDamageToController: unmappedFields('amount kind', false),
    pumpFilteredCombatCreaturesUntilEndOfTurn: unmappedFields(
      'affected combat keyword kind power toughness',
      false,
    ),
    grantKeywordToTriggeringCreatureUntilEndOfTurn: unmappedFields('keyword kind', false),
    destroyTargetAndLoseLifeEqualManaValue: unmappedFields('kind target', true),
    eachOpponentSacrificesAndControllerCreatesTokens: unmappedFields(
      'kind mode sacrificeCount tokenCount whose',
      false,
    ),
    eachOpponentDiscardsAndControllerDraws: unmappedFields('count kind', false),
    eachOpponentSacrificesGreatestManaValue: unmappedFields('kind', false),
    destroyAllCreaturesEachPlayerLosesLifePerDestroyed: unmappedFields('kind', false),
    doubleTargetCreaturePowerUntilEndOfTurn: unmappedFields('kind target', true),
    addManaPerOpponentTappedLand: unmappedFields('color kind', false),
    dealDamageAndIfCreaturePump: unmappedFields('amount kind power target toughness', true),
    returnOwnCreatureThenDestroyAllCreatures: unmappedFields('kind', false),
    eachPlayerGainsControlOfOwnedCreatures: unmappedFields('kind', false),
    drawCardsPerOpponent: unmappedFields('kind onlyFewerCreatures', false),
    targetOpponentDrawsAndYouDraw: unmappedFields('controllerCount kind opponentCount target', true),
    drawCardsForCreaturesDiedUnderYourControlThisTurn: unmappedFields('kind', false),
    dealDamageUnlessSacrificeCreature: unmappedFields('amount kind target', true),
    dealDamageToOpponentFlyersAndTap: unmappedFields('amount kind', false),
    pumpTargetPlayerCreaturesAndUntap: unmappedFields('kind power target toughness', true),
    destroyTargetCreateSaprolingsEqualMv: unmappedFields('kind target', true),
    chaosWarpShuffleAndRevealPermanent: unmappedFields('kind target', true),
    pumpXAndFightUpToOneOpponentCreature: unmappedFields('kind target', true),
    fieryConfluenceChooseThree: unmappedFields('kind', false),
    exileTopChooseOnePlayUntilNextTurn: unmappedFields('count kind thisTurn', false),
    addManaAndRetainUntilEndOfTurn: unmappedFields('kind mana', false),
    dealDamageToTargetAndUpToTwoOtherTargets: unmappedFields(
      'kind primaryAmount secondaryAmount target',
      true,
    ),
    dredgeTheMireEachOpponentChoosesGraveyardCreature: unmappedFields('kind', false),
    archfiendKeepUpToTwoSacrificeRest: unmappedFields('keepCount kind', false),
    dealDamageEqualToSourceDamageReceivedToTargetOpponent: unmappedFields('kind target', true),
    opponentsCantGainLifeThisTurn: unmappedFields('kind', false),
    putLandFromHandOntoBattlefieldOptional: unmappedFields('kind', false),
    sacrificePermanentThenDraw: unmappedFields('count kind', false),
    exileAllOpponentsGraveyards: unmappedFields('kind', false),
    targetPlayerDrawsAndDiscards: unmappedFields('discardCount drawCount kind target', true),
    shamanicRevelationFerociousLife: unmappedFields('ferociousWord kind lifePer minPower', false),
    youAndPermanentsGainHexproofUntilEndOfTurn: unmappedFields('kind', false),
    dealDamageToCreatureAndGainEqualLife: unmappedFields('amount kind target', true),
    returnOwnCreatureToHandAndSearchBasicLandTapped: unmappedFields('basicLandType kind', false),
    returnSelfFromGraveyardToHand: unmappedFields('kind', false),
    destroyAllNontokenCreatures: unmappedFields('kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    chooseCreatureTypeBoardEffect: unmappedEffect('chooseCreatureTypeBoardEffect'),
    chooseCreatureTypeTargetedEffect: unmappedEffect('chooseCreatureTypeTargetedEffect'),
    victimizeReanimate: unmappedEffect('victimizeReanimate'),
    searchZonesForAuraAttachedToSelf: unmappedEffect('searchZonesForAuraAttachedToSelf'),
    amassKeywordAction: unmappedEffect('amassKeywordAction'),
    sacrificeSelfUnlessRemoveCounter: unmappedEffect('sacrificeSelfUnlessRemoveCounter'),
    eachCreatureDealsDamageToController: unmappedEffect('eachCreatureDealsDamageToController'),
    pumpFilteredCombatCreaturesUntilEndOfTurn: unmappedEffect('pumpFilteredCombatCreaturesUntilEndOfTurn'),
    grantKeywordToTriggeringCreatureUntilEndOfTurn: unmappedEffect(
      'grantKeywordToTriggeringCreatureUntilEndOfTurn',
    ),
    destroyTargetAndLoseLifeEqualManaValue: unmappedEffect('destroyTargetAndLoseLifeEqualManaValue'),
    eachOpponentSacrificesAndControllerCreatesTokens: unmappedEffect(
      'eachOpponentSacrificesAndControllerCreatesTokens',
    ),
    eachOpponentDiscardsAndControllerDraws: unmappedEffect('eachOpponentDiscardsAndControllerDraws'),
    eachOpponentSacrificesGreatestManaValue: unmappedEffect('eachOpponentSacrificesGreatestManaValue'),
    destroyAllCreaturesEachPlayerLosesLifePerDestroyed: unmappedEffect(
      'destroyAllCreaturesEachPlayerLosesLifePerDestroyed',
    ),
    doubleTargetCreaturePowerUntilEndOfTurn: unmappedEffect('doubleTargetCreaturePowerUntilEndOfTurn'),
    addManaPerOpponentTappedLand: unmappedEffect('addManaPerOpponentTappedLand'),
    dealDamageAndIfCreaturePump: unmappedEffect('dealDamageAndIfCreaturePump'),
    returnOwnCreatureThenDestroyAllCreatures: unmappedEffect('returnOwnCreatureThenDestroyAllCreatures'),
    eachPlayerGainsControlOfOwnedCreatures: unmappedEffect('eachPlayerGainsControlOfOwnedCreatures'),
    drawCardsPerOpponent: unmappedEffect('drawCardsPerOpponent'),
    targetOpponentDrawsAndYouDraw: unmappedEffect('targetOpponentDrawsAndYouDraw'),
    drawCardsForCreaturesDiedUnderYourControlThisTurn: unmappedEffect(
      'drawCardsForCreaturesDiedUnderYourControlThisTurn',
    ),
    dealDamageUnlessSacrificeCreature: unmappedEffect('dealDamageUnlessSacrificeCreature'),
    dealDamageToOpponentFlyersAndTap: unmappedEffect('dealDamageToOpponentFlyersAndTap'),
    pumpTargetPlayerCreaturesAndUntap: unmappedEffect('pumpTargetPlayerCreaturesAndUntap'),
    destroyTargetCreateSaprolingsEqualMv: unmappedEffect('destroyTargetCreateSaprolingsEqualMv'),
    chaosWarpShuffleAndRevealPermanent: unmappedEffect('chaosWarpShuffleAndRevealPermanent'),
    pumpXAndFightUpToOneOpponentCreature: unmappedEffect('pumpXAndFightUpToOneOpponentCreature'),
    fieryConfluenceChooseThree: unmappedEffect('fieryConfluenceChooseThree'),
    exileTopChooseOnePlayUntilNextTurn: unmappedEffect('exileTopChooseOnePlayUntilNextTurn'),
    addManaAndRetainUntilEndOfTurn: unmappedEffect('addManaAndRetainUntilEndOfTurn'),
    dealDamageToTargetAndUpToTwoOtherTargets: unmappedEffect('dealDamageToTargetAndUpToTwoOtherTargets'),
    dredgeTheMireEachOpponentChoosesGraveyardCreature: unmappedEffect(
      'dredgeTheMireEachOpponentChoosesGraveyardCreature',
    ),
    archfiendKeepUpToTwoSacrificeRest: unmappedEffect('archfiendKeepUpToTwoSacrificeRest'),
    dealDamageEqualToSourceDamageReceivedToTargetOpponent: unmappedEffect(
      'dealDamageEqualToSourceDamageReceivedToTargetOpponent',
    ),
    opponentsCantGainLifeThisTurn: unmappedEffect('opponentsCantGainLifeThisTurn'),
    putLandFromHandOntoBattlefieldOptional: unmappedEffect('putLandFromHandOntoBattlefieldOptional'),
    sacrificePermanentThenDraw: unmappedEffect('sacrificePermanentThenDraw'),
    exileAllOpponentsGraveyards: unmappedEffect('exileAllOpponentsGraveyards'),
    targetPlayerDrawsAndDiscards: unmappedEffect('targetPlayerDrawsAndDiscards'),
    shamanicRevelationFerociousLife: unmappedEffect('shamanicRevelationFerociousLife'),
    youAndPermanentsGainHexproofUntilEndOfTurn: unmappedEffect('youAndPermanentsGainHexproofUntilEndOfTurn'),
    dealDamageToCreatureAndGainEqualLife: unmappedEffect('dealDamageToCreatureAndGainEqualLife'),
    returnOwnCreatureToHandAndSearchBasicLandTapped: unmappedEffect(
      'returnOwnCreatureToHandAndSearchBasicLandTapped',
    ),
    returnSelfFromGraveyardToHand: unmappedEffect('returnSelfFromGraveyardToHand'),
    destroyAllNontokenCreatures: unmappedEffect('destroyAllNontokenCreatures'),
  },
} as const;
