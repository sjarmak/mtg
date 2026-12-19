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

export const pareto28cSuspendRingLandsForge = {
  fields: {
    ringTemptsYou: unmappedFields('kind leadThen', false),
    ringTemptsYouThenEachPlayerMillsRingBearerPower: unmappedFields('kind', false),
    revealLandsPerLegendaryOntoBattlefieldTapped: unmappedFields('kind', false),
    opponentRevealsUntilLandOntoYourBattlefieldTapped: unmappedFields('kind target', true),
    counterSpellAndIfLegendaryRingTemptsYou: unmappedFields('kind', false),
    targetOpponentCreatureDealsPowerDamageToAnother: unmappedFields('kind target', true),
    searchLibraryCardSharingColorWithLegendaryCreature: unmappedFields('kind', false),
    ifSelfIsRingBearerAndTemptedAtLeastDraw: unmappedFields('count kind', false),
    eachPlayerDiscardsHandDrawsFixed: unmappedFields('count kind', false),
    livingEndSwapGraveyardAndBattlefieldCreatures: unmappedFields('kind', false),
    searchOpponentLibraryCreatureOntoYourBattlefield: unmappedFields('kind target', true),
    restoreBalanceEqualizeResources: unmappedFields('kind', false),
    playLandsAndCastSpellsFromGraveyardUntilEot: unmappedFields('exileToGraveyardThisTurn kind', false),
    shuffleOwnedPermanentsRevealPutOntoBattlefield: unmappedFields('kind', false),
    repeatEachPlayerMayPutPermanentFromHand: unmappedFields('kind', false),
    targetCreatureDealsDamageToItself: unmappedFields('amount kind target', true),
    discover: unmappedFields('kind printedReminder value', false),
    putSelfFromHandOntoBattlefield: unmappedFields('kind', false),
    phaseOutUpToOneTargetCreature: unmappedFields('kind target', true),
    putCounterOnEachCreatureEnteredThisTurn: unmappedFields('count counter kind subtypes', false),
    putCounterOnTargetCreatureEnteredThisTurn: unmappedFields('count counter filter kind target', true),
    opponentsCreaturesLoseHexproofAndShroudUntilEot: unmappedFields(
      'hexproofOnly includeOpponents kind',
      false,
    ),
    targetLegendaryBecomesGodAndGetsCounter: unmappedFields('kind target', true),
    destroyOpponentPermanentMaySearchBasicLand: unmappedFields(
      'allowArtifactEnchantment basicLandType createTreasure kind target',
      true,
    ),
    putCommanderFromCommandZoneIntoHand: unmappedFields('kind', false),
    mayCastCreatureSpellsWithFlashThisTurn: unmappedFields('kind', false),
    drawCardIfArtifactAndIfEnchantment: unmappedFields('kind', false),
    becomeCopyOfGraveyardPermanentUntilEot: unmappedFields('kind target', true),
    returnSelfFromGraveyardToBattlefieldTapped: unmappedFields('kind', false),
    addManaForEachMonocoloredPermanentColor: unmappedFields('kind', false),
    addManaAnyTypeControlledSubtypeCouldProduce: unmappedFields('anyColorOnly kind sourceScope', false),
    addManaColorOfControlledPermanent: unmappedFields('kind legendaryOnly', false),
    addManaAndGainLifeForX: unmappedFields('kind', false),
    addManaAndReturnSelfNextUntap: unmappedFields('kind', false),
    addManaAndEachOpponentGainsLife: unmappedFields('kind life produces', false),
    addManaAndPutCounterOnSelf: unmappedFields('counter kind produces', false),
    addManaAndGetPoisonCounter: unmappedFields('kind produces', false),
    addManaCommanderIdentityWithCounterRider: unmappedFields('kind rider', false),
    addManaPerControlledSubtype: unmappedFields('kind landWord produces subtype', false),
    earthbend: unmappedFields('kind printedReminder target value', true),
    targetCreatureOwnerShufflesIntoLibrary: unmappedFields('kind target', true),
    moveCounterBetweenTargetPermanents: unmappedFields('kind target', true),
    exileTargetCreatureLinkedToSource: unmappedFields('kind target', true),
    returnAllLinkedExiledCreaturesToOwners: unmappedFields('creatureWord kind', false),
    createPilotTokenForRoads: unmappedFields('kind', false),
    createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn: unmappedFields('kind', false),
    targetCreatureCantBeBlockedByMostLifePlayerThisTurn: unmappedFields('kind target', true),
    exileTopMayCastInstantOrSorceryUntilNextTurn: unmappedFields('kind', false),
    targetVehicleBecomesArtifactCreatureUntilEot: unmappedFields('kind target', true),
    scryOneMayRevealBasicLandOntoBattlefieldTapped: unmappedFields('kind', false),
    lookTopMayRevealSubtypeToHandOrBottom: unmappedFields('kind subtype', false),
    targetCreaturesSharingTypeCantBeBlockedThisTurn: unmappedFields('kind target', true),
    untapTargetSubtypeAndIfCreaturePump: unmappedFields('kind power subtype target toughness', true),
    putCountersOnUpToTwoTargetsAndGrantKeywords: unmappedFields('keywords kind maxTargets target', true),
    searchLibraryForAuraAndOrEquipmentToHand: unmappedFields('kind', false),
    lookTopRevealBasicLandToTopRestBottom: unmappedFields('kind lookCount', false),
    lookTopRevealHistoricToHandRestBottom: unmappedFields('kind lookCount', false),
    millThenReturnCreatureOrPlaneswalkerFromGraveyard: unmappedFields('kind millCount', false),
    searchLibraryAnyNumberOfSubtypeOntoBattlefield: unmappedFields('kind subtype', false),
    nextSpellHasImproviseThisTurn: unmappedFields('kind', false),
    targetCreatureConnivesX: unmappedFields('countMode kind target', true),
    moveCounterFromSelfToTargetCreature: unmappedFields('counter kind target', true),
    returnAdventureCardFromGraveyardToHand: unmappedFields('kind target', true),
    returnHistoricCardFromGraveyardAndExileAllGraveyards: unmappedFields('kind target', true),
    createTokensWithHasteUntilEot: unmappedFields('colors count kind power subtypes toughness', false),
    returnLandYouControlToHandIfSubtypeSurveil: unmappedFields('kind subtype surveilCount', false),
    putShadowCounterMakeWraith: unmappedFields('kind target', true),
    counterTriggeringSpell: unmappedFields('kind', false),
    amassChosenX: unmappedFields('kind subtype', false),
    putLandFromHandOntoBattlefieldTappedOptional: unmappedFields('kind', false),
    optionalPayLifeAndDraw: unmappedFields('drawCount kind life', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    ringTemptsYou: unmappedEffect('ringTemptsYou'),
    ringTemptsYouThenEachPlayerMillsRingBearerPower: unmappedEffect(
      'ringTemptsYouThenEachPlayerMillsRingBearerPower',
    ),
    revealLandsPerLegendaryOntoBattlefieldTapped: unmappedEffect(
      'revealLandsPerLegendaryOntoBattlefieldTapped',
    ),
    opponentRevealsUntilLandOntoYourBattlefieldTapped: unmappedEffect(
      'opponentRevealsUntilLandOntoYourBattlefieldTapped',
    ),
    counterSpellAndIfLegendaryRingTemptsYou: unmappedEffect('counterSpellAndIfLegendaryRingTemptsYou'),
    targetOpponentCreatureDealsPowerDamageToAnother: unmappedEffect(
      'targetOpponentCreatureDealsPowerDamageToAnother',
    ),
    searchLibraryCardSharingColorWithLegendaryCreature: unmappedEffect(
      'searchLibraryCardSharingColorWithLegendaryCreature',
    ),
    ifSelfIsRingBearerAndTemptedAtLeastDraw: unmappedEffect('ifSelfIsRingBearerAndTemptedAtLeastDraw'),
    eachPlayerDiscardsHandDrawsFixed: unmappedEffect('eachPlayerDiscardsHandDrawsFixed'),
    livingEndSwapGraveyardAndBattlefieldCreatures: unmappedEffect(
      'livingEndSwapGraveyardAndBattlefieldCreatures',
    ),
    searchOpponentLibraryCreatureOntoYourBattlefield: unmappedEffect(
      'searchOpponentLibraryCreatureOntoYourBattlefield',
    ),
    restoreBalanceEqualizeResources: unmappedEffect('restoreBalanceEqualizeResources'),
    playLandsAndCastSpellsFromGraveyardUntilEot: unmappedEffect(
      'playLandsAndCastSpellsFromGraveyardUntilEot',
    ),
    shuffleOwnedPermanentsRevealPutOntoBattlefield: unmappedEffect(
      'shuffleOwnedPermanentsRevealPutOntoBattlefield',
    ),
    repeatEachPlayerMayPutPermanentFromHand: unmappedEffect('repeatEachPlayerMayPutPermanentFromHand'),
    targetCreatureDealsDamageToItself: unmappedEffect('targetCreatureDealsDamageToItself'),
    discover: unmappedEffect('discover'),
    putSelfFromHandOntoBattlefield: unmappedEffect('putSelfFromHandOntoBattlefield'),
    phaseOutUpToOneTargetCreature: unmappedEffect('phaseOutUpToOneTargetCreature'),
    putCounterOnEachCreatureEnteredThisTurn: unmappedEffect('putCounterOnEachCreatureEnteredThisTurn'),
    putCounterOnTargetCreatureEnteredThisTurn: unmappedEffect('putCounterOnTargetCreatureEnteredThisTurn'),
    opponentsCreaturesLoseHexproofAndShroudUntilEot: unmappedEffect(
      'opponentsCreaturesLoseHexproofAndShroudUntilEot',
    ),
    targetLegendaryBecomesGodAndGetsCounter: unmappedEffect('targetLegendaryBecomesGodAndGetsCounter'),
    destroyOpponentPermanentMaySearchBasicLand: unmappedEffect('destroyOpponentPermanentMaySearchBasicLand'),
    putCommanderFromCommandZoneIntoHand: unmappedEffect('putCommanderFromCommandZoneIntoHand'),
    mayCastCreatureSpellsWithFlashThisTurn: unmappedEffect('mayCastCreatureSpellsWithFlashThisTurn'),
    drawCardIfArtifactAndIfEnchantment: unmappedEffect('drawCardIfArtifactAndIfEnchantment'),
    becomeCopyOfGraveyardPermanentUntilEot: unmappedEffect('becomeCopyOfGraveyardPermanentUntilEot'),
    returnSelfFromGraveyardToBattlefieldTapped: unmappedEffect('returnSelfFromGraveyardToBattlefieldTapped'),
    addManaForEachMonocoloredPermanentColor: unmappedEffect('addManaForEachMonocoloredPermanentColor'),
    addManaAnyTypeControlledSubtypeCouldProduce: unmappedEffect(
      'addManaAnyTypeControlledSubtypeCouldProduce',
    ),
    addManaColorOfControlledPermanent: unmappedEffect('addManaColorOfControlledPermanent'),
    addManaAndGainLifeForX: unmappedEffect('addManaAndGainLifeForX'),
    addManaAndReturnSelfNextUntap: unmappedEffect('addManaAndReturnSelfNextUntap'),
    addManaAndEachOpponentGainsLife: unmappedEffect('addManaAndEachOpponentGainsLife'),
    addManaAndPutCounterOnSelf: unmappedEffect('addManaAndPutCounterOnSelf'),
    addManaAndGetPoisonCounter: unmappedEffect('addManaAndGetPoisonCounter'),
    addManaCommanderIdentityWithCounterRider: unmappedEffect('addManaCommanderIdentityWithCounterRider'),
    addManaPerControlledSubtype: unmappedEffect('addManaPerControlledSubtype'),
    earthbend: unmappedEffect('earthbend'),
    targetCreatureOwnerShufflesIntoLibrary: unmappedEffect('targetCreatureOwnerShufflesIntoLibrary'),
    moveCounterBetweenTargetPermanents: unmappedEffect('moveCounterBetweenTargetPermanents'),
    exileTargetCreatureLinkedToSource: unmappedEffect('exileTargetCreatureLinkedToSource'),
    returnAllLinkedExiledCreaturesToOwners: unmappedEffect('returnAllLinkedExiledCreaturesToOwners'),
    createPilotTokenForRoads: unmappedEffect('createPilotTokenForRoads'),
    createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn: unmappedEffect(
      'createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn',
    ),
    targetCreatureCantBeBlockedByMostLifePlayerThisTurn: unmappedEffect(
      'targetCreatureCantBeBlockedByMostLifePlayerThisTurn',
    ),
    exileTopMayCastInstantOrSorceryUntilNextTurn: unmappedEffect(
      'exileTopMayCastInstantOrSorceryUntilNextTurn',
    ),
    targetVehicleBecomesArtifactCreatureUntilEot: unmappedEffect(
      'targetVehicleBecomesArtifactCreatureUntilEot',
    ),
    scryOneMayRevealBasicLandOntoBattlefieldTapped: unmappedEffect(
      'scryOneMayRevealBasicLandOntoBattlefieldTapped',
    ),
    lookTopMayRevealSubtypeToHandOrBottom: unmappedEffect('lookTopMayRevealSubtypeToHandOrBottom'),
    targetCreaturesSharingTypeCantBeBlockedThisTurn: unmappedEffect(
      'targetCreaturesSharingTypeCantBeBlockedThisTurn',
    ),
    untapTargetSubtypeAndIfCreaturePump: unmappedEffect('untapTargetSubtypeAndIfCreaturePump'),
    putCountersOnUpToTwoTargetsAndGrantKeywords: unmappedEffect(
      'putCountersOnUpToTwoTargetsAndGrantKeywords',
    ),
    searchLibraryForAuraAndOrEquipmentToHand: unmappedEffect('searchLibraryForAuraAndOrEquipmentToHand'),
    lookTopRevealBasicLandToTopRestBottom: unmappedEffect('lookTopRevealBasicLandToTopRestBottom'),
    lookTopRevealHistoricToHandRestBottom: unmappedEffect('lookTopRevealHistoricToHandRestBottom'),
    millThenReturnCreatureOrPlaneswalkerFromGraveyard: unmappedEffect(
      'millThenReturnCreatureOrPlaneswalkerFromGraveyard',
    ),
    searchLibraryAnyNumberOfSubtypeOntoBattlefield: unmappedEffect(
      'searchLibraryAnyNumberOfSubtypeOntoBattlefield',
    ),
    nextSpellHasImproviseThisTurn: unmappedEffect('nextSpellHasImproviseThisTurn'),
    targetCreatureConnivesX: unmappedEffect('targetCreatureConnivesX'),
    moveCounterFromSelfToTargetCreature: unmappedEffect('moveCounterFromSelfToTargetCreature'),
    returnAdventureCardFromGraveyardToHand: unmappedEffect('returnAdventureCardFromGraveyardToHand'),
    returnHistoricCardFromGraveyardAndExileAllGraveyards: unmappedEffect(
      'returnHistoricCardFromGraveyardAndExileAllGraveyards',
    ),
    createTokensWithHasteUntilEot: unmappedEffect('createTokensWithHasteUntilEot'),
    returnLandYouControlToHandIfSubtypeSurveil: unmappedEffect('returnLandYouControlToHandIfSubtypeSurveil'),
    putShadowCounterMakeWraith: unmappedEffect('putShadowCounterMakeWraith'),
    counterTriggeringSpell: unmappedEffect('counterTriggeringSpell'),
    amassChosenX: unmappedEffect('amassChosenX'),
    putLandFromHandOntoBattlefieldTappedOptional: unmappedEffect(
      'putLandFromHandOntoBattlefieldTappedOptional',
    ),
    optionalPayLifeAndDraw: unmappedEffect('optionalPayLifeAndDraw'),
  },
};
