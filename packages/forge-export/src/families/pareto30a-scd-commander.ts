import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, withTarget = false): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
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

export const pareto30aScdCommanderForge = {
  fields: {
    goadTargetPlayersCreatures: unmappedFields('kind printedReminder target', true),
    dealDamageEnhancedIfTriggeringPermanentSubtype: unmappedFields(
      'amount enhancedAmount kind sourceNoun subtype target',
      true,
    ),
    exileTopEqualToDamageAndCastUntilEndOfTurn: unmappedFields('allowPlayLands kind'),
    millCardsAndDrainIfSubtypeMilled: unmappedFields('count kind life subtype'),
    grantCastSubtypeFromGraveyardThisTurn: unmappedFields('kind subtype'),
    putCountersOnTriggeringCreatureAtNextEndStep: unmappedFields('count counter kind'),
    targetPlayerShufflesGraveyardCardsIntoLibrary: unmappedFields('kind target', true),
    destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf: unmappedFields('color kind subtype'),
    reanimateTargetCreatureFromDefendingPlayerGraveyard: unmappedFields('kind target', true),
    eachOpponentDiscardsGreatestMvLosesLife: unmappedFields('kind'),
    drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw: unmappedFields('damage kind'),
    randomPlayerExilesInstantOrSorceryCopyCastFree: unmappedFields('kind'),
    triggeringPlayerDrawsGainsControlAndUntapsSelf: unmappedFields('drawCount kind sourceNoun'),
  },
  effects: {
    goadTargetPlayersCreatures: unmappedEffect('goadTargetPlayersCreatures'),
    dealDamageEnhancedIfTriggeringPermanentSubtype: unmappedEffect(
      'dealDamageEnhancedIfTriggeringPermanentSubtype',
    ),
    exileTopEqualToDamageAndCastUntilEndOfTurn: unmappedEffect('exileTopEqualToDamageAndCastUntilEndOfTurn'),
    millCardsAndDrainIfSubtypeMilled: unmappedEffect('millCardsAndDrainIfSubtypeMilled'),
    grantCastSubtypeFromGraveyardThisTurn: unmappedEffect('grantCastSubtypeFromGraveyardThisTurn'),
    putCountersOnTriggeringCreatureAtNextEndStep: unmappedEffect(
      'putCountersOnTriggeringCreatureAtNextEndStep',
    ),
    targetPlayerShufflesGraveyardCardsIntoLibrary: unmappedEffect(
      'targetPlayerShufflesGraveyardCardsIntoLibrary',
    ),
    destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf: unmappedEffect(
      'destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf',
    ),
    reanimateTargetCreatureFromDefendingPlayerGraveyard: unmappedEffect(
      'reanimateTargetCreatureFromDefendingPlayerGraveyard',
    ),
    eachOpponentDiscardsGreatestMvLosesLife: unmappedEffect('eachOpponentDiscardsGreatestMvLosesLife'),
    drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw: unmappedEffect(
      'drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw',
    ),
    randomPlayerExilesInstantOrSorceryCopyCastFree: unmappedEffect(
      'randomPlayerExilesInstantOrSorceryCopyCastFree',
    ),
    triggeringPlayerDrawsGainsControlAndUntapsSelf: unmappedEffect(
      'triggeringPlayerDrawsGainsControlAndUntapsSelf',
    ),
  },
} as const;
