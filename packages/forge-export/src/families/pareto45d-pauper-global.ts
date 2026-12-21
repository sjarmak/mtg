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

export const pareto45dPauperGlobalForge = {
  fields: {
    pareto45dPauperGlobalAction: unmappedFields(
      'amount craftMaterial exchangeType exileIfWouldDie keyword keyword1 keyword2 keyword3 kind manaCode mayChooseNewTargets mode opponentOnly otherCreaturesOnly powerDelta printedReminder pronoun scryIfBargained secondAmount secondPowerDelta secondToughnessDelta sourceNoun target targetIncludesArtifact threshold toughnessDelta',
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto45dPauperGlobalAction: unmappedEffect('pareto45dPauperGlobalAction'),
  },
} as const;
