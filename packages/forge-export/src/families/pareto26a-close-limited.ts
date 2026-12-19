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

export const pareto26aCloseLimitedForge = {
  fields: {
    gainLifeIfPaidSacrificeSubtype: unmappedFields('amount kind subtype', false),
    grantChosenCreatureIndestructibleUntilEndOfTurn: unmappedFields('kind', false),
    setTargetPlayerLifeToHalfStarting: unmappedFields('kind target', true),
    drawCardsEqualToLifeGained: unmappedFields('kind', false),
    exileResourcesForLifeLost: unmappedFields('kind', false),
    returnSelfFromGraveyardTappedAndAttacking: unmappedFields('kind', false),
    destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat: unmappedFields('kind', false),
    destroyTargetCreatureWithPowerAtMostX: unmappedFields('kind target', true),
    removeCounterAndReturnFromExileIfNone: unmappedFields('counter kind', false),
    exileTargetHistoricFromGraveyardLinked: unmappedFields('kind printedReminder target', true),
    exileTopLibraryLinked: unmappedFields('kind', false),
    mayReturnTriggeringCardToHandAtNextEndStep: unmappedFields('kind', false),
    dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers: unmappedFields('amount kind target', true),
    returnTargetCreatureFromGraveyardIndestructible: unmappedFields('kind target', true),
    destroyTargetIfSubtype: unmappedFields('kind subtype target', true),
    tapXTargetCreatures: unmappedFields('kind', false),
    grantProtectionFromOpponentsCreaturesUntilEndOfTurn: unmappedFields('kind target', true),
    dealDamageUnlessOpponentSacrificesCreature: unmappedFields('amount kind', false),
    pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn: unmappedFields('kind power target toughness', true),
    createAttackingToken: unmappedFields('kind token', false),
    createBlockingToken: unmappedFields('kind token', false),
    returnXTargetCreaturesFromGraveyard: unmappedFields('kind maxManaValue', false),
    putSelfFromGraveyardOnTopOfLibrary: unmappedFields('kind', false),
    grantHasteAndDeathReturnToHand: unmappedFields('kind', false),
    mayCastInstantOrSorceryFromHandFree: unmappedFields('kind', false),
    grantTapAbilityUntilEndOfTurn: unmappedFields('abilityKind kind recipient target', true),
    putCountersEqualToLifeGained: unmappedFields('counter kind', false),
    drawThenDiscardIfControlColoredCreature: unmappedFields('color kind', false),
    sacrificeSelfUnlessReturnAnotherCreature: unmappedFields('kind', false),
    exileTargetCreatureFromGraveyardAndGainItsToughnessLife: unmappedFields('kind target', true),
    returnSelfTappedAtOwnersNextUpkeep: unmappedFields('kind', false),
    drawCardPerColorAmongControlledPermanents: unmappedFields('kind', false),
    dealDamageToPlayerOrPlaneswalkerAndTheirCreature: unmappedFields('amount kind pronoun target', true),
    putSubtypeCreatureFromHandTappedAndAttacking: unmappedFields('kind subtype', false),
    drawUnlessOpponentSacrificesCreatureOrPaysLife: unmappedFields('kind life target', true),
    polymorphNonlegendaryCreature: unmappedFields('kind', false),
    searchLibraryCreatureWithMvEqualToCounters: unmappedFields('counter kind', false),
    dealDamageToOpponentNonFlyingCreatures: unmappedFields('amount kind', false),
    lookTopTwoOneToGraveyardRestTop: unmappedFields('kind', false),
    eachPlayerShufflesHandAndGraveyardDrawN: unmappedFields('drawCount kind', false),
    untapUpToNTargetSubtypes: unmappedFields('count kind subtype', false),
    searchBasicLandsAndAnimate: unmappedFields('kind power toughness', false),
    counterTriggeringSpellOrAbilityUnlessGeneric: unmappedFields('generic kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    gainLifeIfPaidSacrificeSubtype: unmappedEffect('gainLifeIfPaidSacrificeSubtype'),
    grantChosenCreatureIndestructibleUntilEndOfTurn: unmappedEffect(
      'grantChosenCreatureIndestructibleUntilEndOfTurn',
    ),
    setTargetPlayerLifeToHalfStarting: unmappedEffect('setTargetPlayerLifeToHalfStarting'),
    drawCardsEqualToLifeGained: unmappedEffect('drawCardsEqualToLifeGained'),
    exileResourcesForLifeLost: unmappedEffect('exileResourcesForLifeLost'),
    returnSelfFromGraveyardTappedAndAttacking: unmappedEffect('returnSelfFromGraveyardTappedAndAttacking'),
    destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat: unmappedEffect(
      'destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat',
    ),
    destroyTargetCreatureWithPowerAtMostX: unmappedEffect('destroyTargetCreatureWithPowerAtMostX'),
    removeCounterAndReturnFromExileIfNone: unmappedEffect('removeCounterAndReturnFromExileIfNone'),
    exileTargetHistoricFromGraveyardLinked: unmappedEffect('exileTargetHistoricFromGraveyardLinked'),
    exileTopLibraryLinked: unmappedEffect('exileTopLibraryLinked'),
    mayReturnTriggeringCardToHandAtNextEndStep: unmappedEffect('mayReturnTriggeringCardToHandAtNextEndStep'),
    dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers: unmappedEffect(
      'dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers',
    ),
    returnTargetCreatureFromGraveyardIndestructible: unmappedEffect(
      'returnTargetCreatureFromGraveyardIndestructible',
    ),
    destroyTargetIfSubtype: unmappedEffect('destroyTargetIfSubtype'),
    tapXTargetCreatures: unmappedEffect('tapXTargetCreatures'),
    grantProtectionFromOpponentsCreaturesUntilEndOfTurn: unmappedEffect(
      'grantProtectionFromOpponentsCreaturesUntilEndOfTurn',
    ),
    dealDamageUnlessOpponentSacrificesCreature: unmappedEffect('dealDamageUnlessOpponentSacrificesCreature'),
    pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn: unmappedEffect(
      'pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn',
    ),
    createAttackingToken: unmappedEffect('createAttackingToken'),
    createBlockingToken: unmappedEffect('createBlockingToken'),
    returnXTargetCreaturesFromGraveyard: unmappedEffect('returnXTargetCreaturesFromGraveyard'),
    putSelfFromGraveyardOnTopOfLibrary: unmappedEffect('putSelfFromGraveyardOnTopOfLibrary'),
    grantHasteAndDeathReturnToHand: unmappedEffect('grantHasteAndDeathReturnToHand'),
    mayCastInstantOrSorceryFromHandFree: unmappedEffect('mayCastInstantOrSorceryFromHandFree'),
    grantTapAbilityUntilEndOfTurn: unmappedEffect('grantTapAbilityUntilEndOfTurn'),
    putCountersEqualToLifeGained: unmappedEffect('putCountersEqualToLifeGained'),
    drawThenDiscardIfControlColoredCreature: unmappedEffect('drawThenDiscardIfControlColoredCreature'),
    sacrificeSelfUnlessReturnAnotherCreature: unmappedEffect('sacrificeSelfUnlessReturnAnotherCreature'),
    exileTargetCreatureFromGraveyardAndGainItsToughnessLife: unmappedEffect(
      'exileTargetCreatureFromGraveyardAndGainItsToughnessLife',
    ),
    returnSelfTappedAtOwnersNextUpkeep: unmappedEffect('returnSelfTappedAtOwnersNextUpkeep'),
    drawCardPerColorAmongControlledPermanents: unmappedEffect('drawCardPerColorAmongControlledPermanents'),
    dealDamageToPlayerOrPlaneswalkerAndTheirCreature: unmappedEffect(
      'dealDamageToPlayerOrPlaneswalkerAndTheirCreature',
    ),
    putSubtypeCreatureFromHandTappedAndAttacking: unmappedEffect(
      'putSubtypeCreatureFromHandTappedAndAttacking',
    ),
    drawUnlessOpponentSacrificesCreatureOrPaysLife: unmappedEffect(
      'drawUnlessOpponentSacrificesCreatureOrPaysLife',
    ),
    polymorphNonlegendaryCreature: unmappedEffect('polymorphNonlegendaryCreature'),
    searchLibraryCreatureWithMvEqualToCounters: unmappedEffect('searchLibraryCreatureWithMvEqualToCounters'),
    dealDamageToOpponentNonFlyingCreatures: unmappedEffect('dealDamageToOpponentNonFlyingCreatures'),
    lookTopTwoOneToGraveyardRestTop: unmappedEffect('lookTopTwoOneToGraveyardRestTop'),
    eachPlayerShufflesHandAndGraveyardDrawN: unmappedEffect('eachPlayerShufflesHandAndGraveyardDrawN'),
    untapUpToNTargetSubtypes: unmappedEffect('untapUpToNTargetSubtypes'),
    searchBasicLandsAndAnimate: unmappedEffect('searchBasicLandsAndAnimate'),
    counterTriggeringSpellOrAbilityUnlessGeneric: unmappedEffect(
      'counterTriggeringSpellOrAbilityUnlessGeneric',
    ),
  },
} as const;
