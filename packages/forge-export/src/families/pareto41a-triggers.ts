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

export const pareto41aTriggerForge = {
  fields: {
    pareto41aTriggerAttackAndCombat: unmappedFields(
      'amount anyColorCast becomesZombie filterKind gainLifeToo keyword kind landPronoun manaCost may mode otherNoun powerDelta printedColorOrder putCounterIfCast secondAmount secondKeyword sourceNoun subtype target toughnessDelta',
      true,
    ),
    pareto41aTriggerCastAndFlow: unmappedFields(
      'amount chooseNewTargets copyPronoun counter counterName delayedKind destination devotionColors eachOpponent grantHasteEndStepSac kind manaCost may mode nonlegendary printedCopyReminder scryOp secondAmount sourceNoun stormPreviousInstantSorcery subtype target unlessMana',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto41aTriggerAttackAndCombat: unmappedEffect('pareto41aTriggerAttackAndCombat'),
    pareto41aTriggerCastAndFlow: unmappedEffect('pareto41aTriggerCastAndFlow'),
  },
} as const;
