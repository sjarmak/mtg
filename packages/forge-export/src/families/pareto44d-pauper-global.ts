import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string): ForgeEffectShape {
  return {
    '': rootKeys,
    target: TARGET_FIELDS,
    'target.filter': TARGET_FILTER_FIELDS,
    'target.restriction': TARGET_RESTRICTION_FIELDS,
  };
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

export const pareto44dPauperGlobalForge = {
  fields: {
    pareto44dPauperSpellAction: unmappedFields(
      'amount cardFilter color1 color2 conjunction controlledOnly countFrom counterIfNot firstSpellOnly fromPhrase keyword kind manaCode mode powerDelta secondAmount secondKeyword secondSubtype sourceNoun squirrelFood subtype suspect tapped target thirdKeyword toughnessDelta verb withPlusOneCounter',
    ),
    pareto44dTriggerEventAction: unmappedFields(
      'amount counterName excludeSubtype kind manaCode may mode powerDelta secondAmount secondSubtype sourceNoun subtype target toughnessDelta',
    ),
    pareto44dActivatedAbilityAction: unmappedFields(
      'amount countFrom kind mode secondAmount sourceNoun subtype target tokenArtifact tokenColors tokenKeywords tokenName tokenPower tokenSubtypes tokenToughness',
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto44dPauperSpellAction: unmappedEffect('pareto44dPauperSpellAction'),
    pareto44dTriggerEventAction: unmappedEffect('pareto44dTriggerEventAction'),
    pareto44dActivatedAbilityAction: unmappedEffect('pareto44dActivatedAbilityAction'),
  },
} as const;
