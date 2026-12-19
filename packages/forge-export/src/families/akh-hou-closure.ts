import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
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
    api: 'Effect',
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

export const akhHouClosureForge = {
  fields: {
    winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife: unmappedFields(
      'kind libraryPositionFromTop lifeGain',
    ),
    preventAllDamageFromTargetPermanentUntilNextTurn: unmappedFields('kind target', true),
    counterTriggeringSpellOrAbility: unmappedFields('kind'),
    returnTargetCreatureFromGraveyardAsColorSubtype: unmappedFields('color kind subtype target', true),
    lookTopPutLandOrCreatureWithinSourceCounters: unmappedFields('counter kind'),
    tapSelfUnlessSacrificeMatching: unmappedFields('filter kind other'),
    opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn: unmappedFields('kind target', true),
    eachOpponentExilesFromHand: unmappedFields('count kind'),
    dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker: unmappedFields('amount kind target', true),
    revealTopAndCounterTriggeringSpellIfSameManaValue: unmappedFields('kind'),
    dealDamageTargetMayPayToCopySpell: unmappedFields('amount copyCost kind target', true),
    destroyAllYourMatchingOrAllIfKicked: unmappedFields('filter kind'),
  },
  effects: {
    winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife: unmappedEffect(
      'winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife',
    ),
    preventAllDamageFromTargetPermanentUntilNextTurn: unmappedEffect(
      'preventAllDamageFromTargetPermanentUntilNextTurn',
    ),
    counterTriggeringSpellOrAbility: unmappedEffect('counterTriggeringSpellOrAbility'),
    returnTargetCreatureFromGraveyardAsColorSubtype: unmappedEffect(
      'returnTargetCreatureFromGraveyardAsColorSubtype',
    ),
    lookTopPutLandOrCreatureWithinSourceCounters: unmappedEffect(
      'lookTopPutLandOrCreatureWithinSourceCounters',
    ),
    tapSelfUnlessSacrificeMatching: unmappedEffect('tapSelfUnlessSacrificeMatching'),
    opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn: unmappedEffect(
      'opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn',
    ),
    eachOpponentExilesFromHand: unmappedEffect('eachOpponentExilesFromHand'),
    dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker: unmappedEffect(
      'dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker',
    ),
    revealTopAndCounterTriggeringSpellIfSameManaValue: unmappedEffect(
      'revealTopAndCounterTriggeringSpellIfSameManaValue',
    ),
    dealDamageTargetMayPayToCopySpell: unmappedEffect('dealDamageTargetMayPayToCopySpell'),
    destroyAllYourMatchingOrAllIfKicked: unmappedEffect('destroyAllYourMatchingOrAllIfKicked'),
  },
} as const;
