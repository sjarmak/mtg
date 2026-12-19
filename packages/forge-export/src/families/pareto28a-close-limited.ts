import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'artifact colors enchantment keywords name power subtypes toughness';
const MANA_COST_FIELDS = 'B G R U W generic hasX hybrid phyrexian xSymbols';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; token?: boolean; manaCost?: boolean } = {},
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
    ...(opts.manaCost ? { manaCost: MANA_COST_FIELDS } : {}),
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

export const pareto28aCloseLimitedForge = {
  fields: {
    addManaOfChosenColorPerCounter: unmappedFields('counter kind sourceKind'),
    mayExchangeControlWithTriggeringSpell: unmappedFields('kind printedReminder'),
    lookTopXRevealToHandRestBottomRandom: unmappedFields('cardType kind supertype'),
    eachPlayerSeparatesIntoThreePilesSacrificeRandom: unmappedFields('kind printedReminder'),
    exileTopLibraryOfTargetPlayerLinked: unmappedFields('count kind target', { target: true }),
    counterTargetSpellWithSameNameAsLinkedExiled: unmappedFields('kind'),
    preventAllDamageToAndByTargetPermanentUntilNextTurn: unmappedFields('kind target', { target: true }),
    createEmblemEndStepToken: unmappedFields('kind token', { token: true }),
    revealTopMayPutOntoBattlefieldWithCounterAndType: unmappedFields('addedType cardTypes counter kind'),
    mayPayCreateEnchantmentCopyTokenHasteExileEndStep: unmappedFields('kind manaCost target', {
      manaCost: true,
      target: true,
    }),
    preventNextDevotionDamageToTargetCreature: unmappedFields('color kind target', { target: true }),
    reflectPreventedDevotionDamage: unmappedFields('color kind printedReminder target', { target: true }),
    dealGraduatedDamageThreeDistinctTargets: unmappedFields('amounts kind target', { target: true }),
    pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn: unmappedFields(
      'keywords kind power target toughness',
      { target: true },
    ),
    createEmblemPreventAllButOneDamage: unmappedFields('kind'),
    createLandMineTokenAndFlipCoinSelfDamage: unmappedFields('damage kind'),
    mayPayCopyTriggeringAbility: unmappedFields('kind manaCost', { manaCost: true }),
    createTappedTokenIfPaidDiscardSubtype: unmappedFields('kind subtype token', { token: true }),
    preventAllDamageToTargetFromChosenColor: unmappedFields('kind recipientPhrase target', { target: true }),
    giveEmblemAttackersAgainstOwnerPumpTrample: unmappedFields('kind power target toughness', {
      target: true,
    }),
    grantExtraLoyaltyActivationThisTurn: unmappedFields('kind'),
    putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary: unmappedFields('kind'),
    chooseHandCardOpponentGuessesManaValueGreaterThan: unmappedFields('kind threshold'),
    preventAllDamageToSelfFromTargetCreature: unmappedFields('kind target', { target: true }),
    dealDamageToCreatureAndIfEnchantmentController: unmappedFields('amount kind target', { target: true }),
    returnTargetCreatureAndAttachedAurasToHand: unmappedFields('kind target', { target: true }),
    putTargetCreatureBeneathTopLandCountCards: unmappedFields('kind landType target', { target: true }),
    destroyAllPermanentsAtNextEndStep: unmappedFields('kind'),
    mayExileCombatPartnerLinked: unmappedFields('kind'),
    takeExtraTurnsPerCountersRemoved: unmappedFields('divisor kind'),
    createXXCreatureTokens: unmappedFields('colors kind subtypes'),
    tapTargetCreatureDoesNotUntapWhileSourceTapped: unmappedFields('kind sourceNoun target', {
      target: true,
    }),
    addOneManaOfAnyTypeLandProduced: unmappedFields('kind'),
    bounceOpponentsCreaturesWithToughnessAtMostLandCount: unmappedFields('kind landType'),
    eachPlayerRevealsTopMayMillOrAllDraw: unmappedFields('kind'),
    mayExchangeControlNonlandAndOpponentSharingType: unmappedFields('kind target', { target: true }),
    exileTargetCreatureFromGraveyardOwnerCreatesToken: unmappedFields('kind target token', {
      target: true,
      token: true,
    }),
    distributeCountersAmongUpToNTargets: unmappedFields('count counter kind maxTargets target', {
      target: true,
    }),
    gainExactLife: unmappedFields('amount kind'),
    striveGrantAttackTokenUntilEndOfTurn: unmappedFields('kind target token', { target: true, token: true }),
    striveExileCreaturesAndAttachedAuras: unmappedFields('kind target', { target: true }),
    striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn: unmappedFields('kind target', { target: true }),
    striveExileCreaturesControllersCreateTokens: unmappedFields('kind target token', {
      target: true,
      token: true,
    }),
    striveCreateHasteTokenCopiesExileAtEndStep: unmappedFields('kind target', { target: true }),
    strivePumpAndGrantTapFightUntilEndOfTurn: unmappedFields('kind power target toughness', { target: true }),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    addManaOfChosenColorPerCounter: unmappedEffect('addManaOfChosenColorPerCounter'),
    mayExchangeControlWithTriggeringSpell: unmappedEffect('mayExchangeControlWithTriggeringSpell'),
    lookTopXRevealToHandRestBottomRandom: unmappedEffect('lookTopXRevealToHandRestBottomRandom'),
    eachPlayerSeparatesIntoThreePilesSacrificeRandom: unmappedEffect(
      'eachPlayerSeparatesIntoThreePilesSacrificeRandom',
    ),
    exileTopLibraryOfTargetPlayerLinked: unmappedEffect('exileTopLibraryOfTargetPlayerLinked'),
    counterTargetSpellWithSameNameAsLinkedExiled: unmappedEffect(
      'counterTargetSpellWithSameNameAsLinkedExiled',
    ),
    preventAllDamageToAndByTargetPermanentUntilNextTurn: unmappedEffect(
      'preventAllDamageToAndByTargetPermanentUntilNextTurn',
    ),
    createEmblemEndStepToken: unmappedEffect('createEmblemEndStepToken'),
    revealTopMayPutOntoBattlefieldWithCounterAndType: unmappedEffect(
      'revealTopMayPutOntoBattlefieldWithCounterAndType',
    ),
    mayPayCreateEnchantmentCopyTokenHasteExileEndStep: unmappedEffect(
      'mayPayCreateEnchantmentCopyTokenHasteExileEndStep',
    ),
    preventNextDevotionDamageToTargetCreature: unmappedEffect('preventNextDevotionDamageToTargetCreature'),
    reflectPreventedDevotionDamage: unmappedEffect('reflectPreventedDevotionDamage'),
    dealGraduatedDamageThreeDistinctTargets: unmappedEffect('dealGraduatedDamageThreeDistinctTargets'),
    pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn: unmappedEffect(
      'pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn',
    ),
    createEmblemPreventAllButOneDamage: unmappedEffect('createEmblemPreventAllButOneDamage'),
    createLandMineTokenAndFlipCoinSelfDamage: unmappedEffect('createLandMineTokenAndFlipCoinSelfDamage'),
    mayPayCopyTriggeringAbility: unmappedEffect('mayPayCopyTriggeringAbility'),
    createTappedTokenIfPaidDiscardSubtype: unmappedEffect('createTappedTokenIfPaidDiscardSubtype'),
    preventAllDamageToTargetFromChosenColor: unmappedEffect('preventAllDamageToTargetFromChosenColor'),
    giveEmblemAttackersAgainstOwnerPumpTrample: unmappedEffect('giveEmblemAttackersAgainstOwnerPumpTrample'),
    grantExtraLoyaltyActivationThisTurn: unmappedEffect('grantExtraLoyaltyActivationThisTurn'),
    putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary: unmappedEffect(
      'putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary',
    ),
    chooseHandCardOpponentGuessesManaValueGreaterThan: unmappedEffect(
      'chooseHandCardOpponentGuessesManaValueGreaterThan',
    ),
    preventAllDamageToSelfFromTargetCreature: unmappedEffect('preventAllDamageToSelfFromTargetCreature'),
    dealDamageToCreatureAndIfEnchantmentController: unmappedEffect(
      'dealDamageToCreatureAndIfEnchantmentController',
    ),
    returnTargetCreatureAndAttachedAurasToHand: unmappedEffect('returnTargetCreatureAndAttachedAurasToHand'),
    putTargetCreatureBeneathTopLandCountCards: unmappedEffect('putTargetCreatureBeneathTopLandCountCards'),
    destroyAllPermanentsAtNextEndStep: unmappedEffect('destroyAllPermanentsAtNextEndStep'),
    mayExileCombatPartnerLinked: unmappedEffect('mayExileCombatPartnerLinked'),
    takeExtraTurnsPerCountersRemoved: unmappedEffect('takeExtraTurnsPerCountersRemoved'),
    createXXCreatureTokens: unmappedEffect('createXXCreatureTokens'),
    tapTargetCreatureDoesNotUntapWhileSourceTapped: unmappedEffect(
      'tapTargetCreatureDoesNotUntapWhileSourceTapped',
    ),
    addOneManaOfAnyTypeLandProduced: unmappedEffect('addOneManaOfAnyTypeLandProduced'),
    bounceOpponentsCreaturesWithToughnessAtMostLandCount: unmappedEffect(
      'bounceOpponentsCreaturesWithToughnessAtMostLandCount',
    ),
    eachPlayerRevealsTopMayMillOrAllDraw: unmappedEffect('eachPlayerRevealsTopMayMillOrAllDraw'),
    mayExchangeControlNonlandAndOpponentSharingType: unmappedEffect(
      'mayExchangeControlNonlandAndOpponentSharingType',
    ),
    exileTargetCreatureFromGraveyardOwnerCreatesToken: unmappedEffect(
      'exileTargetCreatureFromGraveyardOwnerCreatesToken',
    ),
    distributeCountersAmongUpToNTargets: unmappedEffect('distributeCountersAmongUpToNTargets'),
    gainExactLife: unmappedEffect('gainExactLife'),
    striveGrantAttackTokenUntilEndOfTurn: unmappedEffect('striveGrantAttackTokenUntilEndOfTurn'),
    striveExileCreaturesAndAttachedAuras: unmappedEffect('striveExileCreaturesAndAttachedAuras'),
    striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn: unmappedEffect(
      'striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn',
    ),
    striveExileCreaturesControllersCreateTokens: unmappedEffect(
      'striveExileCreaturesControllersCreateTokens',
    ),
    striveCreateHasteTokenCopiesExileAtEndStep: unmappedEffect('striveCreateHasteTokenCopiesExileAtEndStep'),
    strivePumpAndGrantTapFightUntilEndOfTurn: unmappedEffect('strivePumpAndGrantTapFightUntilEndOfTurn'),
  },
} as const;
