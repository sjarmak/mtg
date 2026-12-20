import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'cantBeBlocked colors keywords name power subtypes toughness';
const MANA_FIELDS = 'colored colorless generic hasX hybrid phyrexian snow twobrid';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; token?: boolean; createToken?: boolean; mana?: boolean } = {},
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(opts.target
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(opts.token ? { token: TOKEN_FIELDS } : {}),
    ...(opts.createToken ? { createToken: TOKEN_FIELDS } : {}),
    ...(opts.mana ? { optionalPayMana: MANA_FIELDS } : {}),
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

export const pareto34bAttachmentAuraForge = {
  fields: {
    auraTapHostAndSecondary: unmappedFields(
      'createToken drawPerTappedHostControllerCreature hostWord investigate kind onlyIfControlToken onlyIfHostColor optionalPayMana removeAllCounters removeFromCombat scry unattachIfEquipment',
      { createToken: true, mana: true },
    ),
    auraHostTriggerAction: unmappedFields(
      'action amount amountSource cantRegenerate counterName drawIfPowerAtLeast gainHostToughnessLife kind maxPower optional subtypes target unlessAmount unlessKind',
      { target: true },
    ),
    auraBreathOfFury: unmappedFields('kind'),
    auraShiftingShadow: unmappedFields('kind'),
    auraAddManaEqualToHostManaCost: unmappedFields('kind'),
    auraReturnSelfAndPutCountersOnHost: unmappedFields('count kind target', { target: true }),
    auraEnchantedPlayerAction: unmappedFields('action amount kind'),
    auraHostCombatOrUtilityAction: unmappedFields(
      'action color keyword opponentsOnly optional perCountKind power subtype target token toughness untap',
      { target: true, token: true },
    ),
    auraModalHostAction: unmappedFields('amount kind target variant', { target: true }),
    auraGraveyardOrZoneReturnAction: unmappedFields('createToken destination kind', { createToken: true }),
  },
  effects: {
    auraTapHostAndSecondary: unmappedEffect('auraTapHostAndSecondary'),
    auraHostTriggerAction: unmappedEffect('auraHostTriggerAction'),
    auraBreathOfFury: unmappedEffect('auraBreathOfFury'),
    auraShiftingShadow: unmappedEffect('auraShiftingShadow'),
    auraAddManaEqualToHostManaCost: unmappedEffect('auraAddManaEqualToHostManaCost'),
    auraReturnSelfAndPutCountersOnHost: unmappedEffect('auraReturnSelfAndPutCountersOnHost'),
    auraEnchantedPlayerAction: unmappedEffect('auraEnchantedPlayerAction'),
    auraHostCombatOrUtilityAction: unmappedEffect('auraHostCombatOrUtilityAction'),
    auraModalHostAction: unmappedEffect('auraModalHostAction'),
    auraGraveyardOrZoneReturnAction: unmappedEffect('auraGraveyardOrZoneReturnAction'),
  },
} as const;
