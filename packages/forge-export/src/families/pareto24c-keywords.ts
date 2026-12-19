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

export const pareto24cKeywordsForge = {
  fields: {
    blinkPermanentWithCounter: unmappedFields('count counter kind returnController target', true),
    doubleTargetPowerUntilEndOfTurn: unmappedFields('kind target', true),
    conditionalCastFromGraveyardDraw: unmappedFields('baseCount bonusCount conditionMode kind', false),
    investigateIfCastFromGraveyard: unmappedFields('baseCount bonusCount kind printedReminder', false),
    putCounterOnTargetAndOthersIfCastFromGraveyard: unmappedFields('count kind target', true),
    colorsCantBlockThisTurn: unmappedFields('colors kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    blinkPermanentWithCounter: unmappedEffect('blinkPermanentWithCounter'),
    doubleTargetPowerUntilEndOfTurn: unmappedEffect('doubleTargetPowerUntilEndOfTurn'),
    conditionalCastFromGraveyardDraw: unmappedEffect('conditionalCastFromGraveyardDraw'),
    investigateIfCastFromGraveyard: unmappedEffect('investigateIfCastFromGraveyard'),
    putCounterOnTargetAndOthersIfCastFromGraveyard: unmappedEffect(
      'putCounterOnTargetAndOthersIfCastFromGraveyard',
    ),
    colorsCantBlockThisTurn: unmappedEffect('colorsCantBlockThisTurn'),
  },
} as const;
