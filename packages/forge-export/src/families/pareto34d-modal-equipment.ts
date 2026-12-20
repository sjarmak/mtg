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

export const pareto34dModalEquipmentForge = {
  fields: {
    budgetedModalAction: {
      '': 'allowRepeat budget exactBudget kind options',
      'options[]': 'action amount cost',
    },
    equipmentTokenAndAttach: unmappedFields(
      'amount artifact colors keywords kind may mode power subtypes target toughness',
      true,
    ),
    equipmentHostAction: unmappedFields(
      'action amount cardName countFrom counter keyword kind may power subtype target toughness',
      true,
    ),
    equipmentCombatPayoff: unmappedFields('amount kind payoff subtype target tokenKind', true),
    modalBodyAction: unmappedFields(
      'action amount countFrom counter keyword kind power subtype target toughness twiceX',
      true,
    ),
    chooseTargetSpellAction: unmappedFields('action amount kind target', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    budgetedModalAction: unmappedEffect('budgetedModalAction'),
    equipmentTokenAndAttach: unmappedEffect('equipmentTokenAndAttach'),
    equipmentHostAction: unmappedEffect('equipmentHostAction'),
    equipmentCombatPayoff: unmappedEffect('equipmentCombatPayoff'),
    modalBodyAction: unmappedEffect('modalBodyAction'),
    chooseTargetSpellAction: unmappedEffect('chooseTargetSpellAction'),
  },
} as const;
