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

export const pareto36dAuraStepEntryForge = {
  fields: {
    pareto36dAuraHostAction: unmappedFields(
      'amount anyColor cantRegenerate chosenColor colors counter grantableKeywords keywords kind life manaColor manaCost maxToughness may mode power pumpActivatedMana scry subtypes tapped target toughness underYourControl withPlusOneCounter',
      true,
    ),
    pareto36dStepTriggerAction: unmappedFields(
      'amount colorA colorB copyVariant counter courtKind fromGraveyard keywords kind manaColor manaCost mode oathKind power sanctuaryKind secondaryAmount subtype subtypes target toughness',
      true,
    ),
    pareto36dModalOrChoiceAction: unmappedFields(
      'amount colors counter keywords kind mode power subtype subtypes target toughness',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto36dAuraHostAction: unmappedEffect('pareto36dAuraHostAction'),
    pareto36dStepTriggerAction: unmappedEffect('pareto36dStepTriggerAction'),
    pareto36dModalOrChoiceAction: unmappedEffect('pareto36dModalOrChoiceAction'),
  },
} as const;
