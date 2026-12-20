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

export const pareto35aTriggerEventsForge = {
  fields: {
    triggerOptionalSacrificeOrCostAction: unmappedFields(
      'amount bonusSubtype cost costAmount costCounter costMana costSubtype counter keywords kind mayOutcome outcome power reflexiveWord sourceNoun target toughness',
      true,
    ),
    triggerCompoundSelfAction: unmappedFields(
      'amount cards counter keywords kind life mana mode other power scry sourceNoun subtypes target toughness',
      true,
    ),
    triggerEventRefAction: unmappedFields(
      'amount cardType counter destination kind life mana may mode modifiedOnly power sourceNoun subtype tapAction tapped target toughness',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    triggerOptionalSacrificeOrCostAction: unmappedEffect('triggerOptionalSacrificeOrCostAction'),
    triggerCompoundSelfAction: unmappedEffect('triggerCompoundSelfAction'),
    triggerEventRefAction: unmappedEffect('triggerEventRefAction'),
  },
} as const;
