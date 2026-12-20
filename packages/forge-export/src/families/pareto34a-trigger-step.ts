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

export const pareto34aTriggerStepForge = {
  fields: {
    stepConditionalAction: unmappedFields(
      'action fallbackAction kind placement predicate sourceNoun target',
      true,
    ),
    stepActivePlayerAction: unmappedFields(
      'alsoGainLife amount color countKind counter kind mana manaAlt may mode monarchEnhanced power recipient sacrificeFilter secondaryAmount sourceNoun subtype target toughness unlessKind',
      true,
    ),
    stepOptionalCostAction: unmappedFields(
      'amount anyGraveyard costKind counter graveyardFilter ifDoKind ifDontKind kind life mana outcomeAmount outcomeCounter outcomeKeyword outcomeSubtype reflexive sacrificeFilter sourceNoun target',
      true,
    ),
    stepBoardAndResourceAction: unmappedFields(
      'all alsoDraw amount anyOneColor attachKind countKind counter destination kind life mana manaAlt may mode onEachControlled oppPower oppToughness power sourceNoun spendRestriction subtype subtypes target toughness',
      true,
    ),
    delayedStepTriggerAction: unmappedFields('amount anyColor kind mode target withCounter', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    stepConditionalAction: unmappedEffect('stepConditionalAction'),
    stepActivePlayerAction: unmappedEffect('stepActivePlayerAction'),
    stepOptionalCostAction: unmappedEffect('stepOptionalCostAction'),
    stepBoardAndResourceAction: unmappedEffect('stepBoardAndResourceAction'),
    delayedStepTriggerAction: unmappedEffect('delayedStepTriggerAction'),
  },
} as const;
