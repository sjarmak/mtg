import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS =
  'artifact cantAttackOrBlockAlone colors defender keywords legendary name power predefined protectionFromRed subtypes tapped tappedAndAttacking toughness';

function unmappedFields(rootKeys: string, hasTarget: boolean, hasToken: boolean): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(hasTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(hasToken ? { token: TOKEN_FIELDS } : {}),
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

export const pareto43dTokenActivatedForge = {
  fields: {
    pareto43dCounterActivation: unmappedFields(
      'action amount count counter keyword keywords kind maxMv power sourceNoun stage target token toughness',
      true,
      true,
    ),
    pareto43dSacrificeAndScaledActivation: unmappedFields(
      'action amount basicLand discardCount keywords kind otherOnly payLife power subtype sweep target token toughness toughnessSign transferCountersAndEquipment withFlying',
      true,
      true,
    ),
    pareto43dPermanentAndCombatActivation: unmappedFields(
      'action amount copies count enchantmentOnly fromGraveyardUpkeep keywords kind power sorceryOnly subtype target toughness',
      true,
      false,
    ),
    pareto43dTokenAndSagaAction: unmappedFields(
      'action chapterAction copySource count countMode kind planMode target token',
      true,
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto43dCounterActivation: unmappedEffect('pareto43dCounterActivation'),
    pareto43dSacrificeAndScaledActivation: unmappedEffect('pareto43dSacrificeAndScaledActivation'),
    pareto43dPermanentAndCombatActivation: unmappedEffect('pareto43dPermanentAndCombatActivation'),
    pareto43dTokenAndSagaAction: unmappedEffect('pareto43dTokenAndSagaAction'),
  },
} as const;
