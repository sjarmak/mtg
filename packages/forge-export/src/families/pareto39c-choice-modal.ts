import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const MANA_FIELDS = 'colored colorless generic hasX hybrid phyrexian snow twobrid';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; manaKeys?: readonly string[] } = {},
): ForgeEffectShape {
  const manaEntries: Record<string, string> = {};
  for (const key of opts.manaKeys ?? []) {
    manaEntries[key] = MANA_FIELDS;
  }
  return {
    '': rootKeys,
    ...(opts.target
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...manaEntries,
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

export const pareto39cChoiceModalForge = {
  fields: {
    pareto39cModalChoiceSpell: unmappedFields(
      'altManaCost amount budget casualtyPower colors countFrom keywords kind mode power subOp target teamworkPower threshold toughness',
      { target: true, manaKeys: ['altManaCost'] },
    ),
    pareto39cModalPermanentAndTrigger: unmappedFields(
      'altManaCost amount countFrom kind mode secondaryManaCost subOp target',
      { target: true, manaKeys: ['altManaCost', 'secondaryManaCost'] },
    ),
    pareto39cEquipmentAction: unmappedFields('altManaCost amount countFrom kind mode subOp target', {
      target: true,
      manaKeys: ['altManaCost'],
    }),
    pareto39cEquipmentStaticRule: unmappedFields('amount kind mode partnerKind'),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto39cModalChoiceSpell: unmappedEffect('pareto39cModalChoiceSpell'),
    pareto39cModalPermanentAndTrigger: unmappedEffect('pareto39cModalPermanentAndTrigger'),
    pareto39cEquipmentAction: unmappedEffect('pareto39cEquipmentAction'),
    pareto39cEquipmentStaticRule: unmappedEffect('pareto39cEquipmentStaticRule'),
  },
} as const;
