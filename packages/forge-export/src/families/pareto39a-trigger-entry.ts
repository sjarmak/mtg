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

export const pareto39aTriggerEntryForge = {
  fields: {
    pareto39aEntryRemovalAndControl: unmappedFields(
      'amount basePower baseToughness color condition counter counterName kind manaCost may mode op optionalCost scaleBy secondAmount sourceNoun subtype target thirdAmount upToCount',
      true,
    ),
    pareto39aEntryDamageLifeAndStats: unmappedFields(
      'amount cantBecomeMonarchThisTurn color condition counter counterName keyword kind manaCost may mode op powerDelta scaleBy scalePowerOnly scaleSign secondAmount sourceNoun subtype target thirdAmount toughnessDelta upToCount',
      true,
    ),
    pareto39aEntryLibraryAndCardFlow: unmappedFields(
      'amount cardCategory cardNameOne cardNameTwo condition destination kind maxManaValue may minManaValue mode op scaleBy secondAmount sourceNoun subtype target',
      true,
    ),
    pareto39aEntryGraveyardAndExile: unmappedFields(
      'amount condition counterName kind maxManaValue may mode op secondAmount sourceNoun tapped target',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto39aEntryRemovalAndControl: unmappedEffect('pareto39aEntryRemovalAndControl'),
    pareto39aEntryDamageLifeAndStats: unmappedEffect('pareto39aEntryDamageLifeAndStats'),
    pareto39aEntryLibraryAndCardFlow: unmappedEffect('pareto39aEntryLibraryAndCardFlow'),
    pareto39aEntryGraveyardAndExile: unmappedEffect('pareto39aEntryGraveyardAndExile'),
  },
} as const;
