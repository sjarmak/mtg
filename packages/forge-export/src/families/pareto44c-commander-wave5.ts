import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS =
  'anyNumber count countChosenX countDevotion distinct excludeSource filter kind minimum printedDevotionReminder restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors colorless combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes hasCounter hasFlashback keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypeOrCardType subtypes supertypes token wasDealtDamageThisTurn';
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

export const pareto44cCommanderWave5Forge = {
  fields: {
    pareto44cCommanderWave5Action: unmappedFields('count kind mode subtype target', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto44cCommanderWave5Action: unmappedEffect('pareto44cCommanderWave5Action'),
  },
} as const;
