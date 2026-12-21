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

export const wave19bNphLimitedForge = {
  fields: {
    grantProtectionFromArtifactOrChosenColorUntilEndOfTurn: unmappedFields('kind target', true),
    returnEquipmentFromGraveyardMayAttachToSelf: unmappedFields('kind target', true),
    dealDamageToBlockedCreaturesThisCombat: unmappedFields('amount kind', false),
    permanentsEnterTappedThisTurn: unmappedFields('kind', false),
    becomesArtifactInAdditionUntilEndOfTurn: unmappedFields('kind target', true),
    creaturesGainBounceOnDamageToOpponentUntilEndOfTurn: unmappedFields('kind', false),
    castOpponentGraveyardInstantOrSorceryFree: unmappedFields('kind target', true),
    lookAtTopXPutOneHandRestBottom: unmappedFields('counter kind', false),
    lookAtTopTwoOpponentMayExileOneRestTop: unmappedFields('kind', false),
    exileCardFromHandLinked: unmappedFields('kind target', true),
    restartGameLeavingLinkedExile: unmappedFields('kind printedShortName', false),
    searchOpponentLibraryPutIntoGraveyard: unmappedFields('cardType kind target upTo', true),
    searchOpponentLibraryExileFaceDownPlayable: unmappedFields('kind target', true),
    exileMatchingNameFromOwnerZones: unmappedFields('kind target', true),
    searchLibraryBySacrificedManaValuePlusOne: unmappedFields('kind', false),
    searchLibraryPutOnTopAfterShuffle: unmappedFields('cardType kind', false),
    putOnBottomOfOwnersLibrary: unmappedFields('kind target', true),
    exileTopCardLandToBattlefieldOrCastFree: unmappedFields('kind', false),
    addManaMatchingTappedLand: unmappedFields('kind', false),
    addManaOfChosenColor: unmappedFields('kind', false),
    addManaSpendOnlyCardTypes: unmappedFields('cardTypes kind produces', false),
    nonartifactCreaturesCantBlockThisTurn: unmappedFields('kind', false),
    removeUpToXCountersAndPumpSelf: unmappedFields('kind target', true),
    removeUpToNCountersFromNoncreatureArtifact: unmappedFields('counter kind max target', true),
    tapCreatureAndExileIfMetalcraft: unmappedFields('kind target', true),
    returnCreatureWithManaValueXHasteExileEndStep: unmappedFields('kind target', true),
    sacrificeEnchantedPermanent: unmappedFields('kind', false),
    enchantedPermanentDealsDamageToOwner: unmappedFields('amount kind', false),
    thatLandDoesNotUntapNextStep: unmappedFields('kind', false),
    counterTriggeringSpellUnlessPays: unmappedFields('generic kind', false),
    triggeringPlayerLosesLifeUnlessPays: unmappedFields('amount generic kind', false),
    sacrificePermanentsEqualToTriggeringDamage: unmappedFields('kind', false),
    lookAtTargetPlayerHand: unmappedFields('kind target', true),
    destroyTargetPermanentControllerLosesLife: unmappedFields('kind lifeLoss target', true),
    destroyTargetCreatureTriggeringPlayerControls: unmappedFields('kind target', true),
    triggeringPlayerDiscardsPerPoison: unmappedFields('kind', false),
    dealDamageToTriggeringPlayer: unmappedFields('amount kind', false),
    addManaForEachSourceCounter: unmappedFields('counter kind produces', false),
    dealDamageEqualToSourceCounters: unmappedFields('counter kind target', true),
    discardPerSourceCounter: unmappedFields('counter kind target', true),
    createMyrTokensPerSourceCounter: unmappedFields('counter kind', false),
    triggeringPlayerMillsEqualToLifeLost: unmappedFields('kind', false),
    dealDamageEqualToTriggeringSpellManaValue: unmappedFields('kind target', true),
    targetPlayerLosesLifeEqualToSourcePower: unmappedFields('kind target', true),
    gainLifeEqualToCreaturesPlusArtifacts: unmappedFields('kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    grantProtectionFromArtifactOrChosenColorUntilEndOfTurn: unmappedEffect(
      'grantProtectionFromArtifactOrChosenColorUntilEndOfTurn',
    ),
    returnEquipmentFromGraveyardMayAttachToSelf: unmappedEffect(
      'returnEquipmentFromGraveyardMayAttachToSelf',
    ),
    dealDamageToBlockedCreaturesThisCombat: unmappedEffect('dealDamageToBlockedCreaturesThisCombat'),
    permanentsEnterTappedThisTurn: unmappedEffect('permanentsEnterTappedThisTurn'),
    becomesArtifactInAdditionUntilEndOfTurn: unmappedEffect('becomesArtifactInAdditionUntilEndOfTurn'),
    creaturesGainBounceOnDamageToOpponentUntilEndOfTurn: unmappedEffect(
      'creaturesGainBounceOnDamageToOpponentUntilEndOfTurn',
    ),
    castOpponentGraveyardInstantOrSorceryFree: unmappedEffect('castOpponentGraveyardInstantOrSorceryFree'),
    lookAtTopXPutOneHandRestBottom: unmappedEffect('lookAtTopXPutOneHandRestBottom'),
    lookAtTopTwoOpponentMayExileOneRestTop: unmappedEffect('lookAtTopTwoOpponentMayExileOneRestTop'),
    exileCardFromHandLinked: unmappedEffect('exileCardFromHandLinked'),
    restartGameLeavingLinkedExile: unmappedEffect('restartGameLeavingLinkedExile'),
    searchOpponentLibraryPutIntoGraveyard: unmappedEffect('searchOpponentLibraryPutIntoGraveyard'),
    searchOpponentLibraryExileFaceDownPlayable: unmappedEffect('searchOpponentLibraryExileFaceDownPlayable'),
    exileMatchingNameFromOwnerZones: unmappedEffect('exileMatchingNameFromOwnerZones'),
    searchLibraryBySacrificedManaValuePlusOne: unmappedEffect('searchLibraryBySacrificedManaValuePlusOne'),
    searchLibraryPutOnTopAfterShuffle: unmappedEffect('searchLibraryPutOnTopAfterShuffle'),
    putOnBottomOfOwnersLibrary: unmappedEffect('putOnBottomOfOwnersLibrary'),
    exileTopCardLandToBattlefieldOrCastFree: unmappedEffect('exileTopCardLandToBattlefieldOrCastFree'),
    addManaMatchingTappedLand: unmappedEffect('addManaMatchingTappedLand'),
    addManaOfChosenColor: unmappedEffect('addManaOfChosenColor'),
    addManaSpendOnlyCardTypes: unmappedEffect('addManaSpendOnlyCardTypes'),
    nonartifactCreaturesCantBlockThisTurn: unmappedEffect('nonartifactCreaturesCantBlockThisTurn'),
    removeUpToXCountersAndPumpSelf: unmappedEffect('removeUpToXCountersAndPumpSelf'),
    removeUpToNCountersFromNoncreatureArtifact: unmappedEffect('removeUpToNCountersFromNoncreatureArtifact'),
    tapCreatureAndExileIfMetalcraft: unmappedEffect('tapCreatureAndExileIfMetalcraft'),
    returnCreatureWithManaValueXHasteExileEndStep: unmappedEffect(
      'returnCreatureWithManaValueXHasteExileEndStep',
    ),
    sacrificeEnchantedPermanent: unmappedEffect('sacrificeEnchantedPermanent'),
    enchantedPermanentDealsDamageToOwner: unmappedEffect('enchantedPermanentDealsDamageToOwner'),
    thatLandDoesNotUntapNextStep: unmappedEffect('thatLandDoesNotUntapNextStep'),
    counterTriggeringSpellUnlessPays: unmappedEffect('counterTriggeringSpellUnlessPays'),
    triggeringPlayerLosesLifeUnlessPays: unmappedEffect('triggeringPlayerLosesLifeUnlessPays'),
    sacrificePermanentsEqualToTriggeringDamage: unmappedEffect('sacrificePermanentsEqualToTriggeringDamage'),
    lookAtTargetPlayerHand: unmappedEffect('lookAtTargetPlayerHand'),
    destroyTargetPermanentControllerLosesLife: unmappedEffect('destroyTargetPermanentControllerLosesLife'),
    destroyTargetCreatureTriggeringPlayerControls: unmappedEffect(
      'destroyTargetCreatureTriggeringPlayerControls',
    ),
    triggeringPlayerDiscardsPerPoison: unmappedEffect('triggeringPlayerDiscardsPerPoison'),
    dealDamageToTriggeringPlayer: unmappedEffect('dealDamageToTriggeringPlayer'),
    addManaForEachSourceCounter: unmappedEffect('addManaForEachSourceCounter'),
    dealDamageEqualToSourceCounters: unmappedEffect('dealDamageEqualToSourceCounters'),
    discardPerSourceCounter: unmappedEffect('discardPerSourceCounter'),
    createMyrTokensPerSourceCounter: unmappedEffect('createMyrTokensPerSourceCounter'),
    triggeringPlayerMillsEqualToLifeLost: unmappedEffect('triggeringPlayerMillsEqualToLifeLost'),
    dealDamageEqualToTriggeringSpellManaValue: unmappedEffect('dealDamageEqualToTriggeringSpellManaValue'),
    targetPlayerLosesLifeEqualToSourcePower: unmappedEffect('targetPlayerLosesLifeEqualToSourcePower'),
    gainLifeEqualToCreaturesPlusArtifacts: unmappedEffect('gainLifeEqualToCreaturesPlusArtifacts'),
  },
} as const;
