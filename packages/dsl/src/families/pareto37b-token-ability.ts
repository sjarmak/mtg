/**
 * Pareto 37B — Pure, universal, CR-faithful DSL effect families for the top
 * remaining single-blocker `token.create` and `ability.activated` clusters:
 *
 * 1. `pareto37bTokenCreate` — CR 111 / 603.12 / 608.2c generalized token
 *    creation across custom/named/Equipment/Land/Vehicle/Role/Snow/quoted-ability
 *    tokens, dynamic counts (differently named lands, legendary creatures,
 *    distinct keywords, counters on player's creatures, commander casts, Cave
 *    mana, life comparison, exiled/milled/sacrificed characteristics, energy/X
 *    payments), optional costs, pre-actions, branching/fallback/vote/parley/
 *    recruit/kinship/tempting-offer/threshold/amass/endure/incubate/transform
 *    flows, counter placement, delayed departure, and post-actions.
 * 2. `pareto37bTokenCopy` — CR 707.2 / 707.9 / 603.12 generalized token-copy
 *    and clone/graveyard-copy creation (tapped-and-attacking, nonlegendary, P/T,
 *    subtype/color/card-type/keyword/quoted-ability exceptions, coin-flip /
 *    discard / memory-exile / modified-attacker counts, embalm/encore grants,
 *    equipment-token copy, monarch branch, and energy/Ring-bearer departure).
 * 3. `pareto37bActivatedCombatAndEvolution` — CR 602 / 613 / 508 / 509 / 701
 *    activated combat manipulation (opponent block-forcing & controller-chosen
 *    blocking, attack-or-destroy end-step mandates, extra-combat untap, banding /
 *    shadow / landwalk / choice-keyword grants, creature evolution ladders,
 *    until-EOT triggered grants, spell/ability copying, coin-flip combat/phase,
 *    and mana-conditioned counter upgrades) with CR 602.2 extra activation cost,
 *    restriction, and cost-reduction metadata.
 * 4. `pareto37bActivatedZoneAndResource` — CR 602 / 400-406 / 122 / 605 / 701
 *    activated library search (named/filtered/conditional), Martyr reveal-X
 *    payoffs, Keeper opponent-comparison payoffs, counter-cost & counter-move
 *    actions, graveyard reanimation/tuck/casting, hand/library cheat-in,
 *    exile/blink/suspend/impulse, sacrifice-value & burn/drain/prevention, and
 *    extended mana abilities with CR 602.2 activation metadata.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';
import { ROLE_TOKEN_DISPLAY, ROLE_TOKEN_KINDS } from './pareto26c-tokens-mana';

const noParams = () => [];

const ALL_HAND_AUTHORED_TARGETS = [
  'noTarget',
  'selfCreature',
  'selfPermanent',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentYouDontControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetCardInYourGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetCardInAGraveyard',
  'targetExiledCardYouOwn',
] as const;

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function renderColors(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 5) return 'all colors';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

function formatGrantableKeywords(keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[]): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

// ---------------------------------------------------------------------------
// Shared CR 602.2 activation metadata (extra costs, restrictions, reductions)
// ---------------------------------------------------------------------------

export const Pareto37bExtraCostSchema = z.enum([
  'removeAnyCounterSelf',
  'removeAnyCounterControlled',
  'removeAnyCounterNonlandControlled',
  'removeAnyCounterOtherCreature',
  'removeAnyCounterArtifactCreatureLandPlaneswalker',
  'removePlusOneOrChargeControlled',
  'removeCountersAmongCreatures',
  'removePlusOneAmongArtifacts',
  'removeOilAmongPermanentsAndSacSelf',
  'removeTimeControlledOrSuspended',
  'removeXTimeSelfAndExileSelf',
  'blight1',
  'collectEvidence',
  'forage',
  'revealXColorFromHand',
  'revealTwoSharingColor',
  'sacThreeColorCreatures',
  'sacAttachedEquipment',
  'sacAttachedAura',
  'sacArtifactWithMvX',
  'sacOtherCreatureWithMvX',
  'sacUpToThreePermanents',
  'sacOneOrMoreArtifacts',
  'sacChosenTypeCreature',
  'sacSelfAndAnyNumberNonSubtype',
  'sacAllLands',
  'exileControlledCreature',
  'exileOtherArtifactsTotalMvX',
  'exileControlledSpell',
  'exileTopLibrary',
  'exileTopGraveyard',
  'exileAnyNumberGraveyard',
  'exileTwoGraveyardAndSelf',
  'exileTwoGyCreaturesAndSacSelf',
  'exileHandCard',
  'exileNonlandHandCard',
  'exileSelfAndFourArtifactCreaturesOrVehicles',
  'putMinusOneOnControlledCreature',
  'putStunOnSelf',
  'putSoulOnSelf',
  'putOpponentExiledIntoGy',
  'putLinkedExiledCreatureIntoGy',
  'untapTappedCreatures',
  'untapTwoTappedBlueCreatures',
  'tapFiveAttackingNamed',
  'payHalfLifeRoundedUp',
  'discardLastDrawn',
  'discardLegendarySameName',
  'putSelfFromGyToLibraryBottom',
  'putSelfFromBattlefieldToLibraryBottom',
  'exileOpponentsCountFromGy',
  'payXLife',
]);

export type Pareto37bExtraCost = z.infer<typeof Pareto37bExtraCostSchema>;

export const Pareto37bExtraRestrictionSchema = z.enum([
  'activateOnlyOnce',
  'duringCombat',
  'duringDeclareBlockers',
  'duringCombatAfterBlockers',
  'beforeAttackersDeclared',
  'duringOpponentTurnBeforeAttackers',
  'duringOpponentTurnBeforeCombat',
  'beforeEndOfCombat',
  'duringAnyUpkeep',
  'duringUpkeepIfUnenchanted',
  'ifBlockingSelf',
  'ifSelfNoDefender',
  'ifSelfIsBlue',
  'ifDiscardedThisTurn',
  'ifCastThreeSpellsThisTurn',
  'ifScriedOrSurveilledThisTurn',
  'ifOpponentDealtNoncombatDamageThisTurn',
  'ifThreeLeftGyOrSacFoodThisTurn',
  'ifBlockedOrBlockedByBlue',
  'ifLifeAtLeastStartingPlus7',
  'ifControlTenOrMoreSubtype',
  'ifAttackingTwoOrMoreOpponents',
  'onlyAttackedPlayerDuringDeclareAttackers',
  'powerUp',
]);

export type Pareto37bExtraRestriction = z.infer<typeof Pareto37bExtraRestrictionSchema>;

export const Pareto37bCostReductionSchema = z.enum([
  'devotionColorTriple',
  'differentlyNamedLands',
  'flyingEnteredThisTurn',
  'targetsPowerAtMost3',
  'targetsControlledCreature',
  'fiveManaValuesInGy',
  'partySize',
  'powerUpEnteredThisTurn',
]);

export type Pareto37bCostReduction = z.infer<typeof Pareto37bCostReductionSchema>;

// ---------------------------------------------------------------------------
// Shared token descriptor schemas for Pareto 37B
// ---------------------------------------------------------------------------

export const Pareto37bPredefinedTokenSchema = z.enum([
  'Treasure',
  'Food',
  'Clue',
  'Blood',
  'Map',
  'Powerstone',
  'Lander',
  'Junk',
  'Shard',
  'Gold',
  'Mutagen',
  'Walker',
]);

export type Pareto37bPredefinedToken = z.infer<typeof Pareto37bPredefinedTokenSchema>;

export const Pareto37bQuotedTokenAbilitySchema = z.enum([
  'cantBlock',
  'cantBlockOrBeBlockedByNonSubtype',
  'canBlockOnlyFlying',
  'cantBeBlocked',
  'cantBeBlockedByMoreThanOne',
  'attacksEachCombatIfAble',
  'bandsWithSameName',
  'sacAddColorless',
  'tapAddAnyColor',
  'tapPay1LifeAddAnyColor',
  'sacAddAnyColor',
  'sacDeal1AnyTarget',
  'diesGain1Life',
  'diesCreateTreasure',
  'ltbDeal2AnyTarget',
  'combatDamageDraw',
  'combatDamageSacReturnExiledTapped',
  'attackGrantFlying',
  'attackSurveil1',
  'attackDestroyLand',
  'landfallPlusOneCounter',
  'castEnchantmentDrain1',
  'castNoncreatureDeal1EachOpp',
  'blocksFreezeBlocker',
  'plusOnePerArtifact',
  'plusTwoIfArtifactEnteredThisTurn',
  'ptEqualsExperienceCounters',
  'upkeepSacReturnNamedFromGyHaste',
  'diesCreateWhaleThenKraken',
  'equipmentPlus1Plus1VigTrampleHaste',
  'equipmentPlus2Plus0AttackTap',
  'equipmentPlus1Plus1',
  'curseUpkeepLose1Life',
  'curseAttackPlus2OrLose2',
  'curseDoubleLifeLoss',
  'curseDiesDeal1AndTreasure',
]);

export type Pareto37bQuotedTokenAbility = z.infer<typeof Pareto37bQuotedTokenAbilitySchema>;

export const Pareto37bTokenBodySchema = z.strictObject({
  name: z.string().min(1).max(60).optional(),
  legendary: z.literal(true).optional(),
  snow: z.literal(true).optional(),
  power: z.int().min(0).max(20).optional(),
  toughness: z.int().min(0).max(20).optional(),
  dynamicPower: z
    .enum(['chosenX', 'sourceCounters', 'energyPaid', 'exiledPower', 'experienceCounters'])
    .optional(),
  dynamicToughness: z
    .enum(['chosenX', 'sourceCounters', 'energyPaid', 'exiledToughness', 'experienceCounters'])
    .optional(),
  colors: z.array(ColorSchema).max(5),
  cardTypes: z.array(CardKindSchema).min(1).max(3).optional(),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(4),
  keywords: z.array(KeywordSchema).max(6).optional(),
  extraKeywords: z
    .array(
      z.enum([
        'defender',
        'hexproof',
        'indestructible',
        'prowess',
        'decayed',
        'toxic1',
        'flanking',
        'protectionFromWhite',
        'annihilator2',
      ]),
    )
    .max(4)
    .optional(),
  quotedAbility: Pareto37bQuotedTokenAbilitySchema.optional(),
  quotedCardName: z.string().min(1).max(60).optional(),
  quotedSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
  equipCost: z.int().min(0).max(10).optional(),
  vehicleCrew: z.int().min(1).max(10).optional(),
  tapped: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
});

export const Pareto37bTokenSpecSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('predefined'),
    predefined: Pareto37bPredefinedTokenSchema,
    tapped: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('role'),
    role: z.enum(ROLE_TOKEN_KINDS),
  }),
  z.strictObject({
    kind: z.literal('body'),
    body: Pareto37bTokenBodySchema,
  }),
]);

export type Pareto37bTokenSpec = z.infer<typeof Pareto37bTokenSpecSchema>;

export const Pareto37bCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('thatMany'),
  z.literal('differentlyNamedLandsYouControl'),
  z.literal('legendaryCreaturesYouControl'),
  z.literal('countersAmongCreaturesTargetPlayerControls'),
  z.literal('distinctKeywordsAmongControlledCreatures'),
  z.literal('commanderCastCount'),
  z.literal('manaFromCaveSpent'),
  z.literal('opponentsWithLessLifeThanYou'),
  z.literal('exiledCardPower'),
  z.literal('milledCardManaValue'),
  z.literal('sacrificedCreaturePower'),
  z.literal('sacrificedCreatureToughness'),
  z.literal('countersOnSource'),
  z.literal('removedCounters'),
  z.literal('tappedArtifactsAndCreaturesYouControl'),
  z.literal('attackingNonSubtypeCreatures'),
  z.literal('otherCreaturesYouControl'),
  z.literal('creaturesYouControl'),
  z.literal('artifactsYouControl'),
  z.literal('landsYouControl'),
  z.literal('cardsDiscardedThisTurn'),
  z.literal('opponentsCount'),
  z.literal('excessDamage'),
  z.literal('payXLifeUpToSpellMv'),
  z.literal('payXUpToLifeLostThisTurn'),
  z.literal('payOneOrMoreEnergy'),
  z.literal('payManaAnyNumberTimes'),
  z.literal('countersOnTriggering'),
  z.literal('twicePaidCount'),
]);

export const Pareto37bConditionSchema = z.enum([
  'ifControlArtifactAndEnchantment',
  'ifControlTwoSameNameNonlandNontoken',
  'ifControlExactlyThirteenPermanents',
  'ifDevotionColorPairAtLeast7',
  'ifLandEnteredAndPrimeLands',
  'ifPermanentLeftThisTurn',
  'ifNonlandLeftOrWarpedThisTurn',
  'ifCastCreatureAndNoncreatureThisTurn',
  'ifGained3OrMoreLifeThisTurn',
  'ifDrawn3OrMoreCardsThisTurn',
  'ifOpponentDealtExcessDamageThisTurn',
  'ifAttackedWithPower6OrGreater',
  'ifAttackedThisTurn',
  'ifLost2OrMoreLifeThisTurn',
  'ifSelfTapped',
  'ifSelfUntapped',
  'ifSacrificedOutlaw',
  'ifSacrificedAngel',
  'ifColorlessManaSpent',
  'ifTargetPlayerIsYou',
  'ifDontControlNamed',
  'ifTriggeringWasAttackingOrBlockingAlone',
  'ifSourceCountersAtLeast',
  'ifTriggeringGreaterPowerOrToughnessThanSelf',
  'ifCreatureDiedUnderOpponentControlThisTurn',
  'ifMonarch',
  'ifThreshold',
]);

// ---------------------------------------------------------------------------
// 1. pareto37bTokenCreate
// ---------------------------------------------------------------------------

export const pareto37bTokenCreateDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37bTokenCreate'),
    mode: z.enum([
      'create',
      'choosePredefined',
      'millCardTypeBranch',
      'searchOrFallbackToken',
      'lookTopLandOrToken',
      'exileTopLandOrCast',
      'exileOpponentTopCastOrFree',
      'castLesserMvOrToken',
      'opponentMayLetYouCreateOrCounters',
      'opponentMayDamageOrYouCreate',
      'opponentMayTapToTapSelfAndCreate',
      'temptingOffer',
      'councilVote',
      'parley',
      'recruit',
      'kinship',
      'doomForetold',
      'survivalDrawOrToken',
      'createOrPutCounterIfControlSubtype',
      'thresholdBoardWipeOrToken',
      'xDamageArtifactSweepToken',
      'exileXTargetsInvestigateReturnEot',
      'dividedDamageDiesPopulate',
      'forEachOpponentTargetDamageToken',
      'exileTopColorCreateTokens',
      'rollDieCreateOrBonus',
      'flipCoinWinCreate',
      'eachPlayerDiscardDrawTokenPump',
      'smugglersShare',
      'createTokenRepeatIfExileGy',
      'amassCompound',
      'endureX',
      'incubateXTimes',
      'investigateAndDebuffUnsuspect',
      'exileWithSuspendThenInvestigate',
      'attackPutEggDieDrawToken',
      'donateAndCreateWithCounters',
      'createAndSacArtifactPod',
      'createAndTransformIfThreshold',
      'resolutionCountBranch',
      'damageDealtToYouDestroyCreateToken',
      'grantTempTokenDeathOrCombatTrigger',
      'destroyTargetAndControllerCreatesToken',
      'sacBlockerAtEocControllerCreatesToken',
      'zafaiMagecraft',
      'dungeoneersPack',
    ]),
    target: TargetSpecSchema.optional(),
    token: Pareto37bTokenSpecSchema.optional(),
    extraToken: Pareto37bTokenSpecSchema.optional(),
    thirdToken: Pareto37bTokenSpecSchema.optional(),
    chooseTokens: z.array(Pareto37bPredefinedTokenSchema).min(2).max(5).optional(),
    count: Pareto37bCountSchema.optional(),
    countChosenX: z.literal(true).optional(),
    xTargets: z.literal(true).optional(),
    recipient: z
      .enum(['you', 'targetPlayer', 'targetOpponent', 'eachPlayer', 'activePlayer', 'triggeringController'])
      .optional(),
    condition: Pareto37bConditionSchema.optional(),
    conditionColors: z.array(ColorSchema).min(1).max(2).optional(),
    conditionCounter: CounterKindSchema.optional(),
    conditionThreshold: z.int().min(1).max(20).optional(),
    conditionName: z.string().min(1).max(60).optional(),
    conditionSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    optionalCost: z
      .enum([
        'payMana',
        'payXMana',
        'payXLifeSpellMv',
        'payOneOrMoreEnergy',
        'payManaAnyNumberTimes',
        'sacrificeAnotherCreature',
        'sacrificeSubtype',
        'returnAnotherPermanentToHand',
        'exileTargetGyCreature',
        'exileTriggeringCardAndPayMana',
        'exileSelf',
      ])
      .optional(),
    optionalManaCost: ManaCostSchema.optional(),
    preAction: z
      .enum([
        'putCounterOnSelf',
        'removeAllCountersFromSelf',
        'putCounterOnSelfAndRemoveIfAtLeast',
        'putPlusOneOnSelf',
        'putPlusOneOnTarget',
        'lose1Life',
        'eachOpponentLoses2Life',
        'eachOpponentLoses2YouGain2',
        'targetPlayerGets2Rad',
        'exileTargetOppGyCreatureDiedThisTurn',
        'exileTriggeringCard',
        'millFourMayHandPermanent',
        'attachTargetEquipmentToSelf',
        'millTargetThree',
        'destroyOtherTargetCreature',
        'sacOtherDealPowerDamage',
        'sacOtherDealPowerDamageAnyTarget',
        'lookTopRevealArtifactOrCreature',
        'scry1',
        'drawCard',
        'takeInitiative',
      ])
      .optional(),
    preCounter: CounterKindSchema.optional(),
    preAmount: z.int().min(1).max(20).optional(),
    postAction: z
      .enum([
        'attachToSelf',
        'attachToTarget',
        'attachGyAuraOrEquipmentToToken',
        'attachRoleToEachSubtype',
        'copyCounterKindsFromControlledCreatures',
        'artifactCreaturesGainProtectionChosenColor',
        'lookTopAndPlayThisTurn',
        'manifestOpponentTop',
        'exileOpponentTopCastWhileExiled',
        'dealDamagePerCreaturesIfMonarch',
        'sacSelfDeal7If13Permanents',
        'putCounterOnSelfAfter',
        'putCounterOnTokenPerSourceCounter',
        'putCounterOnTokenIfExiledMvAtLeast4',
        'putXPlusOneOnToken',
        'putVigilanceCounterOnControlledCreature',
        'copyTriggeringSpellTargetingToken',
        'drawGainDamagePerArtifactTokens',
        'eachOpponentWhoCreatedCantAttackYou',
        'transformIfThreshold',
        'returnAllExiledExceptSelfWhenLeaves',
      ])
      .optional(),
    delayedDeparture: z
      .enum([
        'sacrificeNextEndStep',
        'exileNextEndStep',
        'sacrificeEndOfCombat',
        'exileEndOfCombat',
        'exileNextEndStepUnlessCitysBlessing',
        'exileWhenSourceLeaves',
      ])
      .optional(),
    amassSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    amassCountSource: z
      .enum([
        'fixed',
        'equipmentAttachedToSelf',
        'instantsSorceriesInTargetGy',
        'destroyedCreaturePower',
        'excessDamage',
      ])
      .optional(),
    grantKind: z
      .enum([
        'gainControlUntapHasteMyriad',
        'gainControlUntapTrampleHasteTreasureTrigger',
        'vampireBecomesDemonWithDeathToken',
        'exileReplacementAndElementalToken',
        'myriad',
      ])
      .optional(),
    extraCost: Pareto37bExtraCostSchema.optional(),
    extraCostCount: z.int().min(1).max(20).optional(),
    extraCostSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    extraRestriction: Pareto37bExtraRestrictionSchema.optional(),
    costReductionKind: Pareto37bCostReductionSchema.optional(),
    altCountIfCondition: z.int().min(1).max(20).optional(),
    voteCounterKind: CounterKindSchema.optional(),
    roleKind: z.enum(ROLE_TOKEN_KINDS).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    const tokenDesc = (spec: Pareto37bTokenSpec | undefined): string => {
      if (spec === undefined) return 'a token';
      if (spec.kind === 'predefined') {
        const tapped = spec.tapped ? 'tapped ' : '';
        return withArticle(`${tapped}${spec.predefined} token`);
      }
      if (spec.kind === 'role') {
        return withArticle(`${ROLE_TOKEN_DISPLAY[spec.role]} Role token`);
      }
      const b = spec.body;
      const pt =
        b.power !== undefined && b.toughness !== undefined
          ? `${b.power}/${b.toughness} `
          : b.dynamicPower !== undefined
            ? 'X/X '
            : '';
      const colorText = renderColors(b.colors);
      const types = (b.cardTypes ?? ['creature']).join(' ');
      const subs = b.subtypes.length > 0 ? `${b.subtypes.join(' ')} ` : '';
      const kw =
        b.keywords && b.keywords.length > 0
          ? ` with ${b.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(', ')}`
          : '';
      const named = b.name ? ` named ${b.name}` : '';
      return withArticle(`${b.tapped ? 'tapped ' : ''}${pt}${colorText} ${subs}${types} token${named}${kw}`);
    };
    if (effect.mode === 'thresholdBoardWipeOrToken') {
      return `Destroy all creatures. They can't be regenerated. Threshold — If there are seven or more cards in your graveyard, instead destroy all creatures, then create two 1/1 white Spirit creature tokens with flying`;
    }
    if (effect.mode === 'endureX') {
      return 'This creature endures X';
    }
    if (effect.mode === 'incubateXTimes') {
      return `Incubate ${effect.preAmount ?? 3} X times`;
    }
    if (effect.mode === 'amassCompound') {
      return `Amass ${effect.amassSubtype ?? 'Orcs'} X`;
    }
    if (effect.mode === 'recruit') {
      return 'Recruit (Draw a card, then discard a card. If you discarded a nonland card, create a 1/1 white Human Soldier creature token)';
    }
    if (effect.mode === 'choosePredefined' && effect.chooseTokens) {
      return `Create your choice of ${effect.chooseTokens.map((t) => withArticle(`${t} token`)).join(', ')}`;
    }
    const countText =
      typeof effect.count === 'number'
        ? effect.count === 1
          ? tokenDesc(effect.token)
          : `${numberWord(effect.count)} ${tokenDesc(effect.token).replace(/^an? /u, '')}s`
        : effect.count === 'chosenX'
          ? `X ${tokenDesc(effect.token).replace(/^an? /u, '')}s`
          : tokenDesc(effect.token);
    return `Create ${countText}`;
  },
});

// ---------------------------------------------------------------------------
// 2. pareto37bTokenCopy
// ---------------------------------------------------------------------------

export const pareto37bTokenCopyDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37bTokenCopy'),
    copyMode: z.enum([
      'createCopy',
      'becomeCopyUntilEot',
      'becomeCopyIfNotMonarchElseCreate',
      'grantEmbalmUntilEot',
      'grantEncoreUntilEot',
      'equipTokensBecomeCopyUntilEot',
      'exileGyCreateCopyAndZombie',
      'villainousChoiceLifeOrCopy',
      'counterOwnSpellCreateArtifactCopy',
      'stanggTwinWithAttachments',
    ]),
    source: z.enum([
      'target',
      'self',
      'triggering',
      'exiledCard',
      'enchantedCreature',
      'eachAttackingModified',
      'eachMemoryExiledCreature',
      'discardedArtifact',
      'attachedAurasAndEquipment',
    ]),
    target: TargetSpecSchema.optional(),
    count: z
      .union([
        z.int().min(1).max(10),
        z.literal('chosenX'),
        z.literal('cardsDiscardedThisTurn'),
        z.literal('coinFlipsUntilLose'),
        z.literal('twoIfSubtype'),
        z.literal('opponentsCount'),
      ])
      .optional(),
    countChosenX: z.literal(true).optional(),
    doubleIfSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    nonlegendary: z.literal(true).optional(),
    setPower: z.int().min(0).max(20).optional(),
    setToughness: z.int().min(0).max(20).optional(),
    setColors: z.array(ColorSchema).max(5).optional(),
    addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    setSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    addCardTypes: z.array(CardKindSchema).min(1).max(2).optional(),
    onlyArtifactSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    addKeywords: z.array(KeywordSchema).min(1).max(4).optional(),
    grantMyriad: z.literal(true).optional(),
    etbFightIfColorsSpent: z.array(ColorSchema).min(1).max(2).optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    haste: z.literal(true).optional(),
    copyPlusOneCountersFromSelf: z.literal(true).optional(),
    delayedDeparture: z
      .enum([
        'sacrificeNextEndStep',
        'exileNextEndStep',
        'exileEndOfCombat',
        'sacrificeNextEndStepUnlessPayEnergyMv',
        'exileNextEndStepUnlessRingBearer',
        'exileWhenSourceLeaves',
      ])
      .optional(),
    preAction: z
      .enum([
        'exileTargetGyCreature',
        'exileTargetGyAssassinMemory',
        'exertSelf',
        'lootDiscardArtifact',
        'chooseOpponentMostLife',
      ])
      .optional(),
    postAction: z.enum(['getTwoEnergy', 'drawIfOpponentCreated']).optional(),
    recipient: z.enum(['you', 'targetOtherPlayer']).optional(),
    villainousLifeLoss: z.int().min(1).max(20).optional(),
    extraCost: Pareto37bExtraCostSchema.optional(),
    extraRestriction: Pareto37bExtraRestrictionSchema.optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.copyMode === 'grantEmbalmUntilEot') {
      return 'Target creature card in your graveyard gains embalm until end of turn';
    }
    if (effect.copyMode === 'grantEncoreUntilEot') {
      return 'Target creature card in your graveyard gains encore until end of turn';
    }
    if (effect.copyMode === 'equipTokensBecomeCopyUntilEot') {
      return 'Each Equipment token you control becomes a copy of target Equipment you control until end of turn';
    }
    if (effect.copyMode === 'becomeCopyUntilEot') {
      return 'This creature becomes a copy of up to one target nonlegendary creature you control until end of turn';
    }
    return `Create a token that's a copy of ${effect.source === 'self' ? 'this permanent' : 'that permanent'}`;
  },
});

// ---------------------------------------------------------------------------
// 3. pareto37bActivatedCombatAndEvolution
// ---------------------------------------------------------------------------

export const pareto37bActivatedCombatAndEvolutionDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37bActivatedCombatAndEvolution'),
    mode: z.enum([
      'opponentsBlockIfAbleAndYouChoose',
      'evolveCreature',
      'combatKeywordOrBuff',
      'forceAttackOrDestroyAtEndStep',
      'untapAttackersGrantKeywordsExtraCombat',
      'untilEotTriggeredGrant',
      'copySpellOrAbility',
      'flipCoinCombatOrPhase',
      'switchBlockersOrCombatDamage',
      'animateLandsOrSetSubtypePt',
      'counterSpellUnlessX',
    ]),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    xTargets: z.literal(true).optional(),
    countChosenX: z.literal(true).optional(),
    // Evolution & stat/type change fields
    ifSelfSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    setSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
    addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    addColors: z.array(ColorSchema).min(1).max(5).optional(),
    setColors: z.array(ColorSchema).min(1).max(5).optional(),
    makeLegendaryName: z.string().min(1).max(60).optional(),
    basePower: z.int().min(0).max(20).optional(),
    baseToughness: z.int().min(0).max(20).optional(),
    powerDelta: z.int().min(-20).max(20).optional(),
    toughnessDelta: z.int().min(-20).max(20).optional(),
    scaleBy: z
      .enum(['cardsInHand', 'revealedHandColorCount', 'exiledGraveyardCards', 'blockingOrBlockedPowerPlus1'])
      .optional(),
    putCounter: CounterKindSchema.optional(),
    putCounterCount: z.int().min(1).max(10).optional(),
    // Keywords & combat abilities
    keywords: z.array(GrantableKeywordSchema).min(1).max(5).optional(),
    loseKeywords: z
      .array(z.union([GrantableKeywordSchema, z.literal('defender'), z.literal('banding')]))
      .min(1)
      .max(4)
      .optional(),
    chooseKeyword: z
      .array(z.union([GrantableKeywordSchema, z.literal('banding'), z.literal('protectionFromRed')]))
      .min(2)
      .max(5)
      .optional(),
    grantBanding: z.literal(true).optional(),
    grantLandwalk: z.enum(['anyLandwalk', 'chosenSnowLandwalk']).optional(),
    grantQuotedAbility: z
      .enum([
        'cantBeBlocked',
        'otherCreaturesIndestructible',
        'combatDamageDraw',
        'combatDamageDrawTwo',
        'combatDamageImpulse',
        'combatDamageRingOrLose',
        'tapSurveil2',
        'playLandsFromGyAndExtraLand',
        'castBlackSpellPlusOneCounter',
        'subtypeCombatDamageHalfLife',
        'controlledCombatDamageDraw',
        'damageCreatureDestroy',
        'taxAttackOrBlockPerSubtype',
        'removeCounterRegenerate',
      ])
      .optional(),
    // Combat/scope options
    combatScope: z
      .enum([
        'self',
        'target',
        'selfAndTarget',
        'controlledCreatures',
        'controlledSubtype',
        'sameNameCreatures',
        'attackingCreatures',
        'attackingBandedWithSelf',
        'opponentsCreatures',
        'activePlayerNonWallCreatures',
        'allShadowVsNonShadow',
        'targetLands',
      ])
      .optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    secondSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    duration: z.enum(['untilEndOfTurn', 'indefinite', 'whileSourceRemainsTapped']).optional(),
    cantBlock: z.literal(true).optional(),
    cantBeBlocked: z.literal(true).optional(),
    cantBeBlockedExceptFlyingOrReach: z.literal(true).optional(),
    becomesBlocked: z.literal(true).optional(),
    regenerateSelf: z.literal(true).optional(),
    opponentMayDraw: z.literal(true).optional(),
    drawCount: z.int().min(1).max(10).optional(),
    loseLifeCount: z.int().min(1).max(10).optional(),
    treasureOrThreeColorCounterUpgrade: z.enum(['treasureMana', 'threeColors']).optional(),
    revealTopIfLandGrant: z.literal(true).optional(),
    delayedBounceAtEndStep: z.literal(true).optional(),
    delayedSacSelfWhenTargetLeaves: z.literal(true).optional(),
    delayedDamageAtEndOfCombat: z.int().min(1).max(10).optional(),
    skipNextUntapStep: z.literal(true).optional(),
    // Copy & counter options
    copyKind: z
      .enum([
        'targetInstantOrSorcery',
        'targetCreatureSpell',
        'targetActivatedOrTriggeredXTimes',
        'nextSingleOppTargetSpellForEachOtherOpp',
        'nextInstantOrSorceryMvLeqPower',
        'nextExhaustAbility',
      ])
      .optional(),
    counterFilter: z.enum(['anySpell', 'noncreatureSpell', 'unlessPayX']).optional(),
    // Coin flip options
    coinFlipKind: z.enum(['phaseOrSacrifice', 'destroyChosenTarget', 'drawOrCounterOwnArtifact']).optional(),
    // CR 602.2 activation metadata
    extraCost: Pareto37bExtraCostSchema.optional(),
    extraCostCount: z.int().min(1).max(20).optional(),
    extraCostColor: ColorSchema.optional(),
    extraCostSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    extraRestriction: Pareto37bExtraRestrictionSchema.optional(),
    costReductionKind: Pareto37bCostReductionSchema.optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.mode === 'opponentsBlockIfAbleAndYouChoose') {
      return 'Creatures your opponents control block this turn if able, and you choose how those creatures block';
    }
    if (effect.mode === 'untapAttackersGrantKeywordsExtraCombat') {
      return 'Untap all attacking creatures. They gain trample, lifelink, and haste until end of turn. After this phase, there is an additional combat phase';
    }
    if (effect.mode === 'forceAttackOrDestroyAtEndStep') {
      return "Target creature attacks this turn if able. Destroy it at the beginning of the next end step if it didn't attack this turn";
    }
    if (effect.mode === 'evolveCreature') {
      const pt =
        effect.basePower !== undefined && effect.baseToughness !== undefined
          ? ` with base power and toughness ${effect.basePower}/${effect.baseToughness}`
          : '';
      const subs = effect.setSubtypes ? effect.setSubtypes.join(' ') : 'creature';
      return `This creature becomes a ${subs}${pt}`;
    }
    if (effect.mode === 'copySpellOrAbility') {
      return 'Copy target spell or ability. You may choose new targets for the copy';
    }
    if (effect.mode === 'counterSpellUnlessX') {
      return effect.counterFilter === 'unlessPayX'
        ? 'Counter target spell unless its controller pays {X}'
        : 'Counter target spell';
    }
    const parts: string[] = [];
    if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
      parts.push(`gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)}`);
    }
    if (effect.keywords && effect.keywords.length > 0) {
      parts.push(`gains ${formatGrantableKeywords(effect.keywords)}`);
    }
    if (effect.grantBanding) parts.push('gains banding');
    if (effect.cantBlock) parts.push("can't block");
    if (effect.cantBeBlocked) parts.push("can't be blocked");
    return parts.length > 0
      ? `Target creature ${parts.join(' and ')} until end of turn`
      : 'Modify combat state';
  },
});

// ---------------------------------------------------------------------------
// 4. pareto37bActivatedZoneAndResource
// ---------------------------------------------------------------------------

export const pareto37bActivatedZoneAndResourceDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37bActivatedZoneAndResource'),
    mode: z.enum([
      'searchNamedOrFilteredToBfOrHand',
      'martyrRevealXPayoff',
      'keeperOpponentComparison',
      'drawLootOrSurveil',
      'reanimateOrGraveyardReturn',
      'grantCastFromGraveyardOrOutside',
      'putFromHandOrTopOntoBattlefield',
      'exileBlinkOrSuspend',
      'counterMoveOrModify',
      'damageDrainDestroyOrPrevent',
      'manaAbilityExtended',
    ]),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    xTargets: z.literal(true).optional(),
    countChosenX: z.literal(true).optional(),
    manaValueEqualsChosenX: z.literal(true).optional(),
    maxManaValueFromChosenX: z.literal(true).optional(),
    // Search fields
    searchCardName: z.string().min(1).max(60).optional(),
    searchSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    searchCardType: CardKindSchema.optional(),
    searchLegendaryOnly: z.literal(true).optional(),
    searchDestination: z
      .enum([
        'battlefield',
        'battlefieldTapped',
        'hand',
        'battlefieldTappedIfOppMoreLandsElseHand',
        'exileAndIncubate',
      ])
      .optional(),
    sacAnyLandsSearchThatMany: z.literal(true).optional(),
    exileTopSixRevealNamedToHand: z.literal(true).optional(),
    // Martyr / Keeper / Draw / Reanimate / Exile / Counter / Damage / Mana sub-modes
    martyrKind: z.enum(['gainThreeXLife', 'dealXDamageNonFlyers', 'pumpTargetXX', 'exileUpToXGy']).optional(),
    keeperKind: z
      .enum([
        'handPlusTwoDraw',
        'gyMinusTwoDestroyNonblack',
        'moreLifeGain3',
        'moreLifeDeal2',
        'moreCreaturesBeast',
      ])
      .optional(),
    drawOp: z
      .enum([
        'draw',
        'loot',
        'discardThenDraw',
        'surveilOrDrawIfCommanders',
        'oppRevealHandDiscardCreatureRandom',
        'lookTop8Exile4Random',
        'eachRevealTopDrawDealMaxMv',
        'draw3FuseDamageDonate',
        'putCommanderInHandLoseLifePerCounter',
        'lookAtFaceDownCreatures',
        'getTicketCounter',
      ])
      .optional(),
    reanimateOp: z
      .enum([
        'returnArtifactMvLeqX',
        'returnArtifactMvLtXHaste',
        'returnCreatureMvXPlus1',
        'returnCreatureMvLeq3',
        'returnCreaturePowerLeqX',
        'returnAllNonlandMvX',
        'returnAllColorCreaturesEachPlayer',
        'returnAllGyCreaturesFinalitySubtype',
        'returnTargetAndSameNameTapped',
        'returnAuraAttachedToSelf',
        'returnGySharingExiledHandType',
        'oppChoosesTwoExiledReturnOtherMonarch',
        'returnAllExiledWithCounter',
        'returnSelfFromGyWithFinality',
        'returnSelfFromGyWithAuraOrExile',
        'returnSelfFromGyOrExileTapped',
        'putTargetSubtypeGyBottom',
        'putSelfFromGyIntoLibraryPosition',
        'returnGyCreatureToBf',
      ])
      .optional(),
    castGrantOp: z
      .enum([
        'castInstantOrSorceryFromGyWithTax',
        'castCreaturesFromGyByForagingFinality',
        'playBasicPlainsFromOutside',
        'oppReanimatesNonlegendaryHasteGoadExileEot',
        'oppMayCastFreeYouCopyElseDraw',
      ])
      .optional(),
    handTopOp: z
      .enum([
        'putCountersMayPutArtifactFromHandMvLeqCounters',
        'revealHandOrTopPutCreatureOntoBf',
        'putCreatureFromHandHasteSacEotReturnSelf',
        'oppRevealTopXPutNonlandMvLeqXUnderYourControl',
        'oppRevealUntilMvPlus1CastFree',
        'lookTop4CastSpellFree',
        'exileTop5CastSpellsMvLeqSubtypeCountFree',
      ])
      .optional(),
    exileOp: z
      .enum([
        'blinkNowOrEndStepWithCounters',
        'mayExileWithAegisCounter',
        'exileUntilTargetSubtypeLeaves',
        'drawExileHandSuspendRemoveTime',
        'exileHandGiveSuspend4',
        'addOrRemoveTimeCounter',
        'exileHandRefineSuspend',
        'exileOppHandPlayThisTurnDrawReturnEot',
        'lootExileFaceDownMayPayTransform',
        'exileSelfAndTargetUnlessPays2',
        'exileTopPowerPlayThisTurn',
        'exileUpToTwoGyCards',
      ])
      .optional(),
    counterOp: z
      .enum([
        'putCountersOnSelf',
        'putCountersOnTarget',
        'putCounterAndDamageTarget',
        'putCounterOnSelfAndDraw',
        'moveCountersFromSelfToTargetDraw',
        'moveUnownedCounterKindToSelf',
        'doubleCountersOnTarget',
        'tapAndStunTarget',
        'tapTarget',
        'untapTarget',
        'freezeWhileTappedWithMinusOneEachDraw',
        'transformTargetIncubator',
        'putCounterOnEachOtherSubtype',
      ])
      .optional(),
    actionOp: z
      .enum([
        'dealDamage',
        'dealDamageEachOpponent',
        'dealDamageSacrificedPowerAndDraw',
        'destroyTargetNonblackNoRegen',
        'destroyTargetNoRegen',
        'destroyAllExceptUpToTwo',
        'bounceTarget',
        'fightTargetExileIfDies',
        'pumpTarget',
        'targetPlayerLoses1AndAmassIfLegendary',
        'eachOppLoses3UnlessDiscardOrSac',
        'threeTypesSacDrain3Draw3',
        'deal3AndTargetDraws3Gains3',
        'targetBecomesMonarchAndDeal3',
        'gainLife',
        'preventNextDamage',
        'preventNextDamageFromChosenSource',
        'takeExtraTurn',
        'winGame',
        'exileCardAndIncubate',
      ])
      .optional(),
    manaOp: z
      .enum([
        'addTwoAnyCombo',
        'addThreeChosenColorPerSacrificed',
        'addAnyColorMulticolorPlusOneCounter',
        'addChosenColorUnlessPays1',
        'landsTapForChosenColorThisTurn',
        'targetPlainsProducesColorless',
        'addXAnyCombo',
      ])
      .optional(),
    amount: z.int().min(-20).max(20).optional(),
    secondAmount: z.int().min(-20).max(20).optional(),
    counter: CounterKindSchema.optional(),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    cardFilter: CardFilterSchema.optional(),
    libraryPositionFromTop: z.int().min(1).max(5).optional(),
    // CR 602.2 activation metadata
    extraCost: Pareto37bExtraCostSchema.optional(),
    extraCostCount: z.int().min(1).max(20).optional(),
    extraCostColor: ColorSchema.optional(),
    extraCostColors: z.array(ColorSchema).min(1).max(5).optional(),
    extraCostSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    extraRestriction: Pareto37bExtraRestrictionSchema.optional(),
    costReductionKind: Pareto37bCostReductionSchema.optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.mode === 'searchNamedOrFilteredToBfOrHand') {
      if (effect.searchCardName) {
        return `Search your library for a card named ${effect.searchCardName}, put it onto the battlefield, then shuffle`;
      }
      const what = effect.searchSubtype ?? effect.searchCardType ?? 'card';
      return `Search your library for ${withArticle(what)} card, put it into ${effect.searchDestination === 'hand' ? 'your hand' : 'the battlefield'}, then shuffle`;
    }
    if (effect.mode === 'martyrRevealXPayoff') {
      if (effect.martyrKind === 'gainThreeXLife') return 'You gain three times X life';
      if (effect.martyrKind === 'dealXDamageNonFlyers') {
        return 'This creature deals X damage to each creature without flying';
      }
      if (effect.martyrKind === 'pumpTargetXX') return 'Target creature gets +X/+X until end of turn';
      return 'Exile up to X target cards from a single graveyard';
    }
    if (effect.mode === 'manaAbilityExtended') {
      return 'Add mana';
    }
    if (effect.mode === 'drawLootOrSurveil') {
      return `Draw ${effect.amount === 1 || effect.amount === undefined ? 'a card' : `${numberWord(effect.amount)} cards`}`;
    }
    if (effect.mode === 'reanimateOrGraveyardReturn') {
      return 'Return target card from your graveyard to the battlefield';
    }
    return 'Resolve activated zone or resource effect';
  },
});

export const pareto37bTokenAbilityFamily = [
  pareto37bTokenCreateDeclaration,
  pareto37bTokenCopyDeclaration,
  pareto37bActivatedCombatAndEvolutionDeclaration,
  pareto37bActivatedZoneAndResourceDeclaration,
] as const;

export const PARETO37B_FORMAT_MANA = formatManaCost;
export const PARETO37B_BASIC_LAND_TYPES = BasicLandTypeSchema;
