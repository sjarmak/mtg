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

export const pareto25bTransformForge = {
  fields: {
    putCounterAndGrantKeywordToCreatureOrVehicle: unmappedFields('count keyword kind target', true),
    eachPlayerGainsControlOfOwnedPermanents: unmappedFields('kind', false),
    putUpToOneTargetCardFromGraveyardOnTopOfLibrary: unmappedFields('cardType kind target', true),
    pumpTargetPerControlledTypesUntilEndOfTurn: unmappedFields('cardTypes kind power target toughness', true),
    pumpAndGrantTwoKeywordsUntilEndOfTurn: unmappedFields('keywords kind power target toughness', true),
    putCounterOnTargetThenTransformIfToughnessAtLeast: unmappedFields(
      'count kind minToughness printedSourceReference target',
      true,
    ),
    returnSelfTransformedFromGraveyard: unmappedFields('kind printedSubject underYourControl', false),
    dealDamageAndDamagedCreatureCantBlockThisTurn: unmappedFields('amount kind target', true),
    millAndTransformIfMilledMatches: unmappedFields('cardTypes count kind printedReminder', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    putCounterAndGrantKeywordToCreatureOrVehicle: unmappedEffect(
      'putCounterAndGrantKeywordToCreatureOrVehicle',
    ),
    eachPlayerGainsControlOfOwnedPermanents: unmappedEffect('eachPlayerGainsControlOfOwnedPermanents'),
    putUpToOneTargetCardFromGraveyardOnTopOfLibrary: unmappedEffect(
      'putUpToOneTargetCardFromGraveyardOnTopOfLibrary',
    ),
    pumpTargetPerControlledTypesUntilEndOfTurn: unmappedEffect('pumpTargetPerControlledTypesUntilEndOfTurn'),
    pumpAndGrantTwoKeywordsUntilEndOfTurn: unmappedEffect('pumpAndGrantTwoKeywordsUntilEndOfTurn'),
    putCounterOnTargetThenTransformIfToughnessAtLeast: unmappedEffect(
      'putCounterOnTargetThenTransformIfToughnessAtLeast',
    ),
    returnSelfTransformedFromGraveyard: unmappedEffect('returnSelfTransformedFromGraveyard'),
    dealDamageAndDamagedCreatureCantBlockThisTurn: unmappedEffect(
      'dealDamageAndDamagedCreatureCantBlockThisTurn',
    ),
    millAndTransformIfMilledMatches: unmappedEffect('millAndTransformIfMilledMatches'),
  },
} as const;
