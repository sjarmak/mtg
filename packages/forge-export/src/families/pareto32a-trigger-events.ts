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

export const pareto32aTriggerEventsForge = {
  fields: {
    sacrificeSelfUnlessCost: unmappedFields('cost kind sourceNoun', false),
    addBonusManaFromTappedLand: unmappedFields(
      'alsoDamagePlayer damageSource kind mana mode recipient sourceNoun',
      false,
    ),
    triggeringEventScalingAction: unmappedFields(
      'counter kind may mode power sourceNoun subtype target toughness',
      true,
    ),
    triggeringPermanentAction: unmappedFields(
      'amount cost counter keywords kind may mode power sourceNoun toughness',
      false,
    ),
    returnSelfFromGraveyardAction: unmappedFields(
      'destination kind may payLife payMana tappedAndAttacking withCounter',
      false,
    ),
    triggeringPlayerEventAction: unmappedFields(
      'amount cost kind mana may mode permanentKind power sourceNoun toughness',
      false,
    ),
    triggerOptionalCostAction: unmappedFields(
      'amount color cost keyword kind life mana outcome power reflexiveWord sourceNoun tapped target toughness',
      true,
    ),
    winOrLoseGameAction: unmappedFields('kind mode', false),
    conditionalStepOrEventAction: unmappedFields('amount counter kind mana mode sourceNoun target', true),
    selfTransformOrStatChangeAction: unmappedFields('keywords kind mode power sourceNoun toughness', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    sacrificeSelfUnlessCost: unmappedEffect('sacrificeSelfUnlessCost'),
    addBonusManaFromTappedLand: unmappedEffect('addBonusManaFromTappedLand'),
    triggeringEventScalingAction: unmappedEffect('triggeringEventScalingAction'),
    triggeringPermanentAction: unmappedEffect('triggeringPermanentAction'),
    returnSelfFromGraveyardAction: unmappedEffect('returnSelfFromGraveyardAction'),
    triggeringPlayerEventAction: unmappedEffect('triggeringPlayerEventAction'),
    triggerOptionalCostAction: unmappedEffect('triggerOptionalCostAction'),
    winOrLoseGameAction: unmappedEffect('winOrLoseGameAction'),
    conditionalStepOrEventAction: unmappedEffect('conditionalStepOrEventAction'),
    selfTransformOrStatChangeAction: unmappedEffect('selfTransformOrStatChangeAction'),
  },
} as const;
