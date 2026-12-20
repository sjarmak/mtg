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

export const pareto36aTriggerEventForge = {
  fields: {
    pareto36aTriggerCombatAction: unmappedFields(
      'amount combatScope countSource countSubtype counter dealSelfPowerDamageToTarget drawCards dynamicPt excludeSourceTarget filterKeyword filterModified filterSubtype keywords kind life may mode power recipient restriction scryCount sourceNoun target toughness',
      true,
    ),
    pareto36aTriggerEventResponse: unmappedFields(
      'amount anyOneColor kind life mana may mode secondaryAmount sourceNoun target',
      true,
    ),
    pareto36aTriggerOptionalCostAndChoice: unmappedFields(
      'amount cost costAmount costExcludeSubtype costLife costMana costSubtype countSource counter extraCounter keywords kind maxManaValue outcome power reflexiveWord sourceNoun target toughness withFinalityCounter',
      true,
    ),
    pareto36aTriggerZoneAndCardFlow: unmappedFields(
      'amount color counter fromAnyGraveyard fromHandOrGraveyard keyword kind life maxManaValue may millCount mode sourceNoun subtype surveilCount tapped target',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto36aTriggerCombatAction: unmappedEffect('pareto36aTriggerCombatAction'),
    pareto36aTriggerEventResponse: unmappedEffect('pareto36aTriggerEventResponse'),
    pareto36aTriggerOptionalCostAndChoice: unmappedEffect('pareto36aTriggerOptionalCostAndChoice'),
    pareto36aTriggerZoneAndCardFlow: unmappedEffect('pareto36aTriggerZoneAndCardFlow'),
  },
} as const;
