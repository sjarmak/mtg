import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS =
  'anyNumber count countDevotion distinct filter kind minimum printedDevotionReminder restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const CARD_FILTER_FIELDS =
  'anyOf cardTypes colorless colors excludeCardTypes excludeSupertypes historic keywords manaValue maxManaValue maxPower minManaValue minPower subtypes supertypes';

function unmapped<K extends (Parameters<ForgeEffectMapping<never>['script']> extends never ? never : string)>(
  kind: K,
  api: ForgeEffectMapping<never>['api'],
) {
  return {
    api,
    targets: [],
    deckHas: null,
    script: (_effect: unknown, ctx: { cardId: string; path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const wave20aDkaEffectsForge = {
  fields: {
    selfDamageEqualToPower: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    discardHandThenDrawThatMany: {
      '': 'kind',
    },
    returnRandomCardFromGraveyardToHand: {
      '': 'kind filter',
      filter: CARD_FILTER_FIELDS,
    },
    removeFromCombat: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    revealTopIfMatchingRemoveFromCombat: {
      '': 'kind filter target',
      filter: CARD_FILTER_FIELDS,
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    exileControlledNonlandsReturnAtNextEndStep: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    returnAllMatchingFromGraveyardTapped: {
      '': 'kind filter thenDestroySubtype',
      filter: CARD_FILTER_FIELDS,
    },
    creatureBrawlWithControllerOthers: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    dealDamageToAttackedPlayerOrPlaneswalker: {
      '': 'kind amount target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    triggeringCreatureDealsTriggeringDamageToController: {
      '': 'kind amount target',
      amount: 'kind',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    discardOrChooseFromRevealedHandIf: {
      '': 'kind count target insteadIf',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
      insteadIf: 'abilityWord condition',
      'insteadIf.condition': 'kind',
    },
    lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield: {
      '': 'kind count',
    },
    dealDamageToEnchantedPlayerPerCurse: { '': 'kind' },
    eachOtherPlayerMayCopyTriggeringSpell: { '': 'kind' },
    searchLibraryForDistinctCurseAttachToEnchantedPlayer: { '': 'kind' },
    sacrificeSubtypeOrTapAndDamageYou: { '': 'kind subtype damage' },
    destroyTargetArtifactAndDamageControllerIfPutInGraveyard: {
      '': 'kind damage target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    triggeringCreatureDealsPowerDamage: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    lookTopRemovedCountersPutOneHandRestBottom: { '': 'kind counter' },
    returnLinkedExileToBattlefieldUnderOwnersControl: {
      '': 'creaturesOnly kind printedSourceReference',
    },
    sacrificeNontokenCreatureCreateTokensEqualToToughness: {
      '': 'kind token',
      token: 'colors keywords name power subtypes toughness',
    },
    destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl: {
      '': 'kind maxTargets target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    counterSpellMayCastSharingCardTypeFromHandFree: { '': 'kind' },
    triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled: { '': 'kind' },
    mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
    exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep: {
      '': 'kind target addedSubtype',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    selfDamageEqualToPower: unmapped(
      'selfDamageEqualToPower',
      'DealDamage',
    ) as ForgeEffectMapping<'selfDamageEqualToPower'>,
    discardHandThenDrawThatMany: unmapped(
      'discardHandThenDrawThatMany',
      'Discard',
    ) as ForgeEffectMapping<'discardHandThenDrawThatMany'>,
    returnRandomCardFromGraveyardToHand: unmapped(
      'returnRandomCardFromGraveyardToHand',
      'ChangeZone',
    ) as ForgeEffectMapping<'returnRandomCardFromGraveyardToHand'>,
    removeFromCombat: unmapped(
      'removeFromCombat',
      'RemoveFromCombat',
    ) as ForgeEffectMapping<'removeFromCombat'>,
    revealTopIfMatchingRemoveFromCombat: unmapped(
      'revealTopIfMatchingRemoveFromCombat',
      'Dig',
    ) as ForgeEffectMapping<'revealTopIfMatchingRemoveFromCombat'>,
    exileControlledNonlandsReturnAtNextEndStep: unmapped(
      'exileControlledNonlandsReturnAtNextEndStep',
      'ChangeZoneAll',
    ) as ForgeEffectMapping<'exileControlledNonlandsReturnAtNextEndStep'>,
    returnAllMatchingFromGraveyardTapped: unmapped(
      'returnAllMatchingFromGraveyardTapped',
      'ChangeZoneAll',
    ) as ForgeEffectMapping<'returnAllMatchingFromGraveyardTapped'>,
    creatureBrawlWithControllerOthers: unmapped(
      'creatureBrawlWithControllerOthers',
      'DealDamage',
    ) as ForgeEffectMapping<'creatureBrawlWithControllerOthers'>,
    dealDamageToAttackedPlayerOrPlaneswalker: unmapped(
      'dealDamageToAttackedPlayerOrPlaneswalker',
      'DealDamage',
    ) as ForgeEffectMapping<'dealDamageToAttackedPlayerOrPlaneswalker'>,
    triggeringCreatureDealsTriggeringDamageToController: unmapped(
      'triggeringCreatureDealsTriggeringDamageToController',
      'DealDamage',
    ) as ForgeEffectMapping<'triggeringCreatureDealsTriggeringDamageToController'>,
    discardOrChooseFromRevealedHandIf: unmapped(
      'discardOrChooseFromRevealedHandIf',
      'Discard',
    ) as ForgeEffectMapping<'discardOrChooseFromRevealedHandIf'>,
    lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield: unmapped(
      'lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield',
      'Dig',
    ) as ForgeEffectMapping<'lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield'>,
    dealDamageToEnchantedPlayerPerCurse: unmapped(
      'dealDamageToEnchantedPlayerPerCurse',
      'DealDamage',
    ) as ForgeEffectMapping<'dealDamageToEnchantedPlayerPerCurse'>,
    eachOtherPlayerMayCopyTriggeringSpell: unmapped(
      'eachOtherPlayerMayCopyTriggeringSpell',
      'CopySpellAbility',
    ) as ForgeEffectMapping<'eachOtherPlayerMayCopyTriggeringSpell'>,
    searchLibraryForDistinctCurseAttachToEnchantedPlayer: unmapped(
      'searchLibraryForDistinctCurseAttachToEnchantedPlayer',
      'ChangeZone',
    ) as ForgeEffectMapping<'searchLibraryForDistinctCurseAttachToEnchantedPlayer'>,
    sacrificeSubtypeOrTapAndDamageYou: unmapped(
      'sacrificeSubtypeOrTapAndDamageYou',
      'Sacrifice',
    ) as ForgeEffectMapping<'sacrificeSubtypeOrTapAndDamageYou'>,
    destroyTargetArtifactAndDamageControllerIfPutInGraveyard: unmapped(
      'destroyTargetArtifactAndDamageControllerIfPutInGraveyard',
      'Destroy',
    ) as ForgeEffectMapping<'destroyTargetArtifactAndDamageControllerIfPutInGraveyard'>,
    transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer: unmapped(
      'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer',
      'SetState',
    ) as ForgeEffectMapping<'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer'>,
    triggeringCreatureDealsPowerDamage: unmapped(
      'triggeringCreatureDealsPowerDamage',
      'DealDamage',
    ) as ForgeEffectMapping<'triggeringCreatureDealsPowerDamage'>,
    lookTopRemovedCountersPutOneHandRestBottom: unmapped(
      'lookTopRemovedCountersPutOneHandRestBottom',
      'Dig',
    ) as ForgeEffectMapping<'lookTopRemovedCountersPutOneHandRestBottom'>,
    returnLinkedExileToBattlefieldUnderOwnersControl: unmapped(
      'returnLinkedExileToBattlefieldUnderOwnersControl',
      'ChangeZoneAll',
    ) as ForgeEffectMapping<'returnLinkedExileToBattlefieldUnderOwnersControl'>,
    sacrificeNontokenCreatureCreateTokensEqualToToughness: unmapped(
      'sacrificeNontokenCreatureCreateTokensEqualToToughness',
      'Token',
    ) as ForgeEffectMapping<'sacrificeNontokenCreatureCreateTokensEqualToToughness'>,
    destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl: unmapped(
      'destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl',
      'Destroy',
    ) as ForgeEffectMapping<'destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl'>,
    counterSpellMayCastSharingCardTypeFromHandFree: unmapped(
      'counterSpellMayCastSharingCardTypeFromHandFree',
      'Counter',
    ) as ForgeEffectMapping<'counterSpellMayCastSharingCardTypeFromHandFree'>,
    triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled: unmapped(
      'triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled',
      'ChangeZone',
    ) as ForgeEffectMapping<'triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled'>,
    mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn: unmapped(
      'mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn',
      'Effect',
    ) as ForgeEffectMapping<'mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn'>,
    exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep: unmapped(
      'exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep',
      'CopyPermanent',
    ) as ForgeEffectMapping<'exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep'>,
  },
} as const;
