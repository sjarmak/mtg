import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'artifact colors keywords power subtypes toughness';
const BASE_PT_FIELDS = 'power toughness';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; token?: boolean; overrideBasePt?: boolean } = {},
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
    ...(opts.overrideBasePt ? { overrideBasePt: BASE_PT_FIELDS } : {}),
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

export const pareto29bAurasEquipmentForge = {
  fields: {
    createSpiritTokensForDyingCreaturePower: unmappedFields('kind'),
    returnSelfFromGraveyardAttachedToTriggeringCreature: unmappedFields('kind'),
    returnSelfFromGraveyardAttachedToTarget: unmappedFields('kind shareSubtypeWithTriggering target', {
      target: true,
    }),
    doubleEquippedCreaturePowerUntilEndOfTurn: unmappedFields('kind'),
    microsizerUnblockableAndBasePtUntilEndOfTurn: unmappedFields('kind power target toughness', {
      target: true,
    }),
    attachEquipmentAndBonus: unmappedFields(
      'grantKeywordsUntilEot grantWitherUntilEot ifSubtypeGrantDeathtouch kind mustBeBlockedUntilEot optionalAttach reanimateFromGraveyard secondaryAction target',
      { target: true },
    ),
    manifestDreadAndAttachSelf: unmappedFields('kind'),
    createArtifactAndCreatureTokenAndAttachSelf: unmappedFields('kind predefinedArtifactToken token', {
      token: true,
    }),
    attachAuraToTargetCreature: unmappedFields('excludeCurrentHost kind target', { target: true }),
    createModifiedTokenCopyOfEnchantedCreature: unmappedFields('kind overrideBasePt overrideColor', {
      overrideBasePt: true,
    }),
    attachmentHostDealsPowerDamageOrFights: unmappedFields(
      'amountKind fight fixedAmount hostKind kind recipient target',
      { target: true },
    ),
    gainLifeEqualToTriggeringDamage: unmappedFields('kind'),
    putCountersEqualToTriggeringDamageOnHost: unmappedFields('kind onSelf'),
    hostControllerLosesTriggeringDamageLife: unmappedFields('kind'),
    drawCardsEqualToTriggeringDamage: unmappedFields('kind'),
    gainLifeAndDrawEqualToHostToughness: unmappedFields('kind'),
    drawForEachModifiedOrEquipmentYouControl: unmappedFields('countKind kind'),
    enchantedCreatureAndSharedTypeBonusUntilEndOfTurn: unmappedFields(
      'keyword kind power protectionColors toughness',
    ),
    destroyAttachmentRelatedCreatures: unmappedFields('kind mode'),
    unattachAttachmentAndEffect: unmappedFields('action kind target', { target: true }),
    tapAndModifyEnchantedHost: unmappedFields(
      'kind loseLifeEqualToHostPower proliferate removeAllCounters stunCounters',
    ),
    addManaEqualToTriggeringCreaturePower: unmappedFields('color kind'),
    goadAllCreaturesDefendingPlayerControls: unmappedFields('kind'),
    sacrificeAttachmentOrHostForCardDraw: unmappedFields('kind mode'),
    becomeCopyOfTargetWhileAttached: unmappedFields('kind target', { target: true }),
    enchantedHostAction: unmappedFields('action kind power toughness'),
    attachmentHostDoesNotUntapNextTurn: unmappedFields('kind subject'),
    exileGraveyardCardAndGrowSelf: unmappedFields('kind target', { target: true }),
    delayedNextUpkeepDraw: unmappedFields('kind'),
    optionalReturnLandToPumpEquipped: unmappedFields('kind power toughness'),
    tapDefendingCreatureWithEquipmentBonus: unmappedFields(
      'damageEachOpponentPerTappedCreature kind putPlusCounterOnEquipped putStunCounter target',
      { target: true },
    ),
    drawDiscardAndOpponentLosesDiscardedMvLife: unmappedFields('kind'),
    reconfigureOrEquipmentPump: unmappedFields('kind mode power toughness'),
    putSoulCounterPerLifeLossPlayer: unmappedFields('kind'),
    createAttackingTokenOnEquippedAttack: unmappedFields('kind onlyIfAttackingMostLife token', {
      token: true,
    }),
    triggeringPlayerSacrificesLand: unmappedFields('kind'),
    sacrificeAttachmentOrHostUnlessCondition: unmappedFields('condition kind'),
    sacrificeSelfEquipmentToDealDamage: unmappedFields('amount kind target', { target: true }),
    drawIfThreeOrMoreAttackers: unmappedFields('kind'),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    createSpiritTokensForDyingCreaturePower: unmappedEffect('createSpiritTokensForDyingCreaturePower'),
    returnSelfFromGraveyardAttachedToTriggeringCreature: unmappedEffect(
      'returnSelfFromGraveyardAttachedToTriggeringCreature',
    ),
    returnSelfFromGraveyardAttachedToTarget: unmappedEffect('returnSelfFromGraveyardAttachedToTarget'),
    doubleEquippedCreaturePowerUntilEndOfTurn: unmappedEffect('doubleEquippedCreaturePowerUntilEndOfTurn'),
    microsizerUnblockableAndBasePtUntilEndOfTurn: unmappedEffect(
      'microsizerUnblockableAndBasePtUntilEndOfTurn',
    ),
    attachEquipmentAndBonus: unmappedEffect('attachEquipmentAndBonus'),
    manifestDreadAndAttachSelf: unmappedEffect('manifestDreadAndAttachSelf'),
    createArtifactAndCreatureTokenAndAttachSelf: unmappedEffect(
      'createArtifactAndCreatureTokenAndAttachSelf',
    ),
    attachAuraToTargetCreature: unmappedEffect('attachAuraToTargetCreature'),
    createModifiedTokenCopyOfEnchantedCreature: unmappedEffect('createModifiedTokenCopyOfEnchantedCreature'),
    attachmentHostDealsPowerDamageOrFights: unmappedEffect('attachmentHostDealsPowerDamageOrFights'),
    gainLifeEqualToTriggeringDamage: unmappedEffect('gainLifeEqualToTriggeringDamage'),
    putCountersEqualToTriggeringDamageOnHost: unmappedEffect('putCountersEqualToTriggeringDamageOnHost'),
    hostControllerLosesTriggeringDamageLife: unmappedEffect('hostControllerLosesTriggeringDamageLife'),
    drawCardsEqualToTriggeringDamage: unmappedEffect('drawCardsEqualToTriggeringDamage'),
    gainLifeAndDrawEqualToHostToughness: unmappedEffect('gainLifeAndDrawEqualToHostToughness'),
    drawForEachModifiedOrEquipmentYouControl: unmappedEffect('drawForEachModifiedOrEquipmentYouControl'),
    enchantedCreatureAndSharedTypeBonusUntilEndOfTurn: unmappedEffect(
      'enchantedCreatureAndSharedTypeBonusUntilEndOfTurn',
    ),
    destroyAttachmentRelatedCreatures: unmappedEffect('destroyAttachmentRelatedCreatures'),
    unattachAttachmentAndEffect: unmappedEffect('unattachAttachmentAndEffect'),
    tapAndModifyEnchantedHost: unmappedEffect('tapAndModifyEnchantedHost'),
    addManaEqualToTriggeringCreaturePower: unmappedEffect('addManaEqualToTriggeringCreaturePower'),
    goadAllCreaturesDefendingPlayerControls: unmappedEffect('goadAllCreaturesDefendingPlayerControls'),
    sacrificeAttachmentOrHostForCardDraw: unmappedEffect('sacrificeAttachmentOrHostForCardDraw'),
    becomeCopyOfTargetWhileAttached: unmappedEffect('becomeCopyOfTargetWhileAttached'),
    enchantedHostAction: unmappedEffect('enchantedHostAction'),
    attachmentHostDoesNotUntapNextTurn: unmappedEffect('attachmentHostDoesNotUntapNextTurn'),
    exileGraveyardCardAndGrowSelf: unmappedEffect('exileGraveyardCardAndGrowSelf'),
    delayedNextUpkeepDraw: unmappedEffect('delayedNextUpkeepDraw'),
    optionalReturnLandToPumpEquipped: unmappedEffect('optionalReturnLandToPumpEquipped'),
    tapDefendingCreatureWithEquipmentBonus: unmappedEffect('tapDefendingCreatureWithEquipmentBonus'),
    drawDiscardAndOpponentLosesDiscardedMvLife: unmappedEffect('drawDiscardAndOpponentLosesDiscardedMvLife'),
    reconfigureOrEquipmentPump: unmappedEffect('reconfigureOrEquipmentPump'),
    putSoulCounterPerLifeLossPlayer: unmappedEffect('putSoulCounterPerLifeLossPlayer'),
    createAttackingTokenOnEquippedAttack: unmappedEffect('createAttackingTokenOnEquippedAttack'),
    triggeringPlayerSacrificesLand: unmappedEffect('triggeringPlayerSacrificesLand'),
    sacrificeAttachmentOrHostUnlessCondition: unmappedEffect('sacrificeAttachmentOrHostUnlessCondition'),
    sacrificeSelfEquipmentToDealDamage: unmappedEffect('sacrificeSelfEquipmentToDealDamage'),
    drawIfThreeOrMoreAttackers: unmappedEffect('drawIfThreeOrMoreAttackers'),
  },
} as const;
