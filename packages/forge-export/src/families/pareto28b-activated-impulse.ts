import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored nontoken orSelf subtypes supertypes token wasDealtDamageThisTurn';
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

export const pareto28bActivatedImpulseForge = {
  fields: {
    adaptSelf: unmappedFields('count kind printedReminder', false),
    upgradeSelfCharacteristics: unmappedFields(
      'basePower baseToughness ifSelfHasSubtype keywords kind protectionFromEachOpponent putPlusOneCounters subtypes',
      false,
    ),
    pumpSelfEitherWayUntilEndOfTurn: unmappedFields('kind powerA powerB toughnessA toughnessB', false),
    becomeChosenCreatureTypeUntilEndOfTurn: unmappedFields('excludeWall kind target', true),
    becomeColorOrColorlessUntilEndOfTurn: unmappedFields('kind mode target', true),
    eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn: unmappedFields('kind', false),
    lookAtTopCardsOfLibrary: unmappedFields('count kind mayPutIntoGraveyard target', true),
    addManaBasePlusRemovedCounters: unmappedFields('color counter kind', false),
    addManaEqualSacrificedArtifactMv: unmappedFields('color kind', false),
    cantBeBlockedExceptByTraitThisTurn: unmappedFields('kind target trait', true),
    animateNoncreatureArtifactUntilEndOfTurn: unmappedFields('kind power target toughness', true),
    drawCardRevealDiscardUnlessLand: unmappedFields('kind', false),
    phaseOutSelf: unmappedFields('kind printedReminder', false),
    exileTopOfTargetLibraryGainLifeIfLand: unmappedFields('kind life target', true),
    dealDamageHalfLifeRoundedDownEachPlayer: unmappedFields('kind', false),
    opponentLosesLifeOrMoreIfPlaneswalker: unmappedFields(
      'baseAmount bonusAmount kind planeswalkerSubtype target',
      true,
    ),
    mayReturnAnotherCreatureGrantIndestructible: unmappedFields('kind', false),
    attachAllControlledEquipmentToSelf: unmappedFields('kind', false),
    dealXDamageToCreatureControllerDrawsX: unmappedFields('kind target', true),
  } satisfies Record<string, ForgeEffectShape>,
  effects: {
    adaptSelf: unmappedEffect('adaptSelf'),
    upgradeSelfCharacteristics: unmappedEffect('upgradeSelfCharacteristics'),
    pumpSelfEitherWayUntilEndOfTurn: unmappedEffect('pumpSelfEitherWayUntilEndOfTurn'),
    becomeChosenCreatureTypeUntilEndOfTurn: unmappedEffect('becomeChosenCreatureTypeUntilEndOfTurn'),
    becomeColorOrColorlessUntilEndOfTurn: unmappedEffect('becomeColorOrColorlessUntilEndOfTurn'),
    eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn: unmappedEffect(
      'eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn',
    ),
    lookAtTopCardsOfLibrary: unmappedEffect('lookAtTopCardsOfLibrary'),
    addManaBasePlusRemovedCounters: unmappedEffect('addManaBasePlusRemovedCounters'),
    addManaEqualSacrificedArtifactMv: unmappedEffect('addManaEqualSacrificedArtifactMv'),
    cantBeBlockedExceptByTraitThisTurn: unmappedEffect('cantBeBlockedExceptByTraitThisTurn'),
    animateNoncreatureArtifactUntilEndOfTurn: unmappedEffect('animateNoncreatureArtifactUntilEndOfTurn'),
    drawCardRevealDiscardUnlessLand: unmappedEffect('drawCardRevealDiscardUnlessLand'),
    phaseOutSelf: unmappedEffect('phaseOutSelf'),
    exileTopOfTargetLibraryGainLifeIfLand: unmappedEffect('exileTopOfTargetLibraryGainLifeIfLand'),
    dealDamageHalfLifeRoundedDownEachPlayer: unmappedEffect('dealDamageHalfLifeRoundedDownEachPlayer'),
    opponentLosesLifeOrMoreIfPlaneswalker: unmappedEffect('opponentLosesLifeOrMoreIfPlaneswalker'),
    mayReturnAnotherCreatureGrantIndestructible: unmappedEffect(
      'mayReturnAnotherCreatureGrantIndestructible',
    ),
    attachAllControlledEquipmentToSelf: unmappedEffect('attachAllControlledEquipmentToSelf'),
    dealXDamageToCreatureControllerDrawsX: unmappedEffect('dealXDamageToCreatureControllerDrawsX'),
  },
};
