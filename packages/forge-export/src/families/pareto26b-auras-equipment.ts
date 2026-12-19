import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'changeling colors keywords power subtypes toughness';
const MANA_FIELDS = 'B C G R U W generic hasX hybrid phyrexian';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; token?: boolean; payMana?: boolean } = {},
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
    ...(opts.payMana ? { payMana: MANA_FIELDS } : {}),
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

export const pareto26bAurasEquipmentForge = {
  fields: {
    redirectControllerAndPermanentsDamageToEnchantedThisTurn: unmappedFields('kind'),
    putCountersEqualToLifeGainedOnSelf: unmappedFields('kind'),
    createTokenAndAttachSelf: unmappedFields('kind payMana token', { token: true, payMana: true }),
    attachSelfToTriggeringCreature: unmappedFields('fromGraveyard kind'),
    attachTriggeringEquipmentToTargetCreature: unmappedFields('kind target', { target: true }),
    sacrificeUnattachedHost: unmappedFields('kind'),
    enchantedPlayerSacrificeOrLoseLife: unmappedFields('cardTypes kind lifeLoss'),
    enchantedPlayerTorment: unmappedFields('kind lifeLoss'),
    millEnchantedPlayerForGraveyardThisTurn: unmappedFields('kind'),
    enchantedPlayerRevealUntilCreatureToYourBattlefield: unmappedFields('kind'),
    curseAttackedSharedReward: unmappedFields('kind reward'),
    curseAttackingPlayerMayAction: unmappedFields('action kind target', { target: true }),
    curseCreatureAttackedReward: unmappedFields('kind reward'),
    cursePlayerLosesReward: unmappedFields('kind'),
    curseCreateDecayedZombie: unmappedFields('kind'),
    enchantedPlayerLosesLifeAndYouGainLife: unmappedFields('amount kind pronoun'),
    returnEnchantedCreatureToBattlefieldUnderYourControl: unmappedFields('kind'),
    enchantedControllerLosesLifeEqualToHostToughness: unmappedFields('kind'),
    returnEnchantedCreatureAndAurasToHand: unmappedFields('allAuras kind'),
    createTokenCopyOfAttachmentOrHost: unmappedFields('kind subject'),
    createTokensEqualToCombatDamage: unmappedFields('kind token', { token: true }),
    equippedCreatureDealsPowerDamageToTarget: unmappedFields('kind target', { target: true }),
    exileHostAndAurasUntilEndStep: unmappedFields('kind'),
    returnAuraToBattlefieldAtNextEndStep: unmappedFields('kind'),
    sacrificeSelfOrReturnLand: unmappedFields('kind'),
    enchantedCreatureAttacksThisTurnIfAble: unmappedFields('kind'),
    gainControlAndUntapEnchantedUntilEndOfTurn: unmappedFields('kind'),
    enchantedPlayerDrawsAdditionalCards: unmappedFields('count kind'),
    enchantedPlayerDiscardsHand: unmappedFields('kind'),
    exileDyingHostAndCreateToken: unmappedFields('kind token', { token: true }),
    dealDamageToEnchantedPlayer: unmappedFields('amount kind'),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    redirectControllerAndPermanentsDamageToEnchantedThisTurn: unmappedEffect(
      'redirectControllerAndPermanentsDamageToEnchantedThisTurn',
    ),
    putCountersEqualToLifeGainedOnSelf: unmappedEffect('putCountersEqualToLifeGainedOnSelf'),
    createTokenAndAttachSelf: unmappedEffect('createTokenAndAttachSelf'),
    attachSelfToTriggeringCreature: unmappedEffect('attachSelfToTriggeringCreature'),
    attachTriggeringEquipmentToTargetCreature: unmappedEffect('attachTriggeringEquipmentToTargetCreature'),
    sacrificeUnattachedHost: unmappedEffect('sacrificeUnattachedHost'),
    enchantedPlayerSacrificeOrLoseLife: unmappedEffect('enchantedPlayerSacrificeOrLoseLife'),
    enchantedPlayerTorment: unmappedEffect('enchantedPlayerTorment'),
    millEnchantedPlayerForGraveyardThisTurn: unmappedEffect('millEnchantedPlayerForGraveyardThisTurn'),
    enchantedPlayerRevealUntilCreatureToYourBattlefield: unmappedEffect(
      'enchantedPlayerRevealUntilCreatureToYourBattlefield',
    ),
    curseAttackedSharedReward: unmappedEffect('curseAttackedSharedReward'),
    curseAttackingPlayerMayAction: unmappedEffect('curseAttackingPlayerMayAction'),
    curseCreatureAttackedReward: unmappedEffect('curseCreatureAttackedReward'),
    cursePlayerLosesReward: unmappedEffect('cursePlayerLosesReward'),
    curseCreateDecayedZombie: unmappedEffect('curseCreateDecayedZombie'),
    enchantedPlayerLosesLifeAndYouGainLife: unmappedEffect('enchantedPlayerLosesLifeAndYouGainLife'),
    returnEnchantedCreatureToBattlefieldUnderYourControl: unmappedEffect(
      'returnEnchantedCreatureToBattlefieldUnderYourControl',
    ),
    enchantedControllerLosesLifeEqualToHostToughness: unmappedEffect(
      'enchantedControllerLosesLifeEqualToHostToughness',
    ),
    returnEnchantedCreatureAndAurasToHand: unmappedEffect('returnEnchantedCreatureAndAurasToHand'),
    createTokenCopyOfAttachmentOrHost: unmappedEffect('createTokenCopyOfAttachmentOrHost'),
    createTokensEqualToCombatDamage: unmappedEffect('createTokensEqualToCombatDamage'),
    equippedCreatureDealsPowerDamageToTarget: unmappedEffect('equippedCreatureDealsPowerDamageToTarget'),
    exileHostAndAurasUntilEndStep: unmappedEffect('exileHostAndAurasUntilEndStep'),
    returnAuraToBattlefieldAtNextEndStep: unmappedEffect('returnAuraToBattlefieldAtNextEndStep'),
    sacrificeSelfOrReturnLand: unmappedEffect('sacrificeSelfOrReturnLand'),
    enchantedCreatureAttacksThisTurnIfAble: unmappedEffect('enchantedCreatureAttacksThisTurnIfAble'),
    gainControlAndUntapEnchantedUntilEndOfTurn: unmappedEffect('gainControlAndUntapEnchantedUntilEndOfTurn'),
    enchantedPlayerDrawsAdditionalCards: unmappedEffect('enchantedPlayerDrawsAdditionalCards'),
    enchantedPlayerDiscardsHand: unmappedEffect('enchantedPlayerDiscardsHand'),
    exileDyingHostAndCreateToken: unmappedEffect('exileDyingHostAndCreateToken'),
    dealDamageToEnchantedPlayer: unmappedEffect('dealDamageToEnchantedPlayer'),
  },
} as const;
