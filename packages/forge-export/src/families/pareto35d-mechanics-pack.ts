import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(
  rootKeys: string,
  withTarget = false,
  extra?: Record<string, string>,
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(extra ?? {}),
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

export const pareto35dMechanicsPackForge = {
  fields: {
    addActivatedMana: unmappedFields('anyColor fixed kind printedColorlessReminder', false, {
      fixed: 'B C G R U W',
    }),
    backupTargetCreature: unmappedFields(
      'amount grantedAbilityCount grantedAssignsCombatDamageByToughness grantedCantBeBlockedByPowerMax grantedKeywords kind pluralAbilities printedReminder printedReminderEbt target',
      true,
    ),
    kickedDualEntryBonus: unmappedFields(
      'branch costText counters damageLifelink keyword kind regeneratePayLife',
      false,
    ),
  },
  effects: {
    addActivatedMana: unmappedEffect('addActivatedMana'),
    backupTargetCreature: unmappedEffect('backupTargetCreature'),
    kickedDualEntryBonus: unmappedEffect('kickedDualEntryBonus'),
  },
} as const;
