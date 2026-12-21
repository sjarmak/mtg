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

export const pareto43cTriggerEventForge = {
  fields: {
    pareto43cTriggerAttackAction: unmappedFields(
      'amount anyColorMana costMana counterName duration freeCast includePlaneswalker keyword kind maxManaValue may mode powerDelta secondAmount sourceNoun subtype target toughnessDelta',
      true,
    ),
    pareto43cTriggerCastAction: unmappedFields(
      'amount chooseNewTargets costMana counterName keyword kind may mode nonCommander power secondAmount secondThreshold sourceNoun subtype target threshold toughness',
      true,
    ),
    pareto43cTriggerEntersAndDies: unmappedFields(
      'amount costMana destination keyword kind may mode ownerControl powerDelta secondAmount sourceNoun subtype target threshold toughnessDelta',
      true,
    ),
    pareto43cTriggerInteractionAndState: unmappedFields(
      'amount costMana kind maxManaValue may mode power secondAmount sourceNoun subtype target toughness',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto43cTriggerAttackAction: unmappedEffect('pareto43cTriggerAttackAction'),
    pareto43cTriggerCastAction: unmappedEffect('pareto43cTriggerCastAction'),
    pareto43cTriggerEntersAndDies: unmappedEffect('pareto43cTriggerEntersAndDies'),
    pareto43cTriggerInteractionAndState: unmappedEffect('pareto43cTriggerInteractionAndState'),
  },
} as const;
