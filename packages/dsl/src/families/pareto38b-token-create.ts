/**
 * Pareto 38B — Pure, universal, CR-faithful DSL effect families for top
 * remaining `token.create` clusters across Scryfall Paper 30k and Pinned Catalog:
 *
 * 1. `pareto38bTokenCreate` — CR 111 / 603.12 / 608.2c generalized token creation
 *    supporting predefined tokens (Treasure, Food, Clue, Blood, Map, Powerstone,
 *    Lander, Junk, Shard, Gold, Mutagen, Walker), Role Aura tokens (including
 *    Huntsman, Chef, Cursed, Wicked, Monster, Royal, Sorcerer, Young Hero),
 *    custom/named/legendary/snow/Equipment/Aura/Curse/Vehicle/Artifact/Enchantment
 *    tokens with CR quoted abilities and dynamic P/T (chosen X, energy paid,
 *    experience counters, life paid, graveyard card types, subtype counts,
 *    sacrificed power, destroyed mana value), dynamic counts, optional costs,
 *    pre-actions, conditional gates, branching/tempting-offer/villainous-choice/
 *    d20-band/amass/investigate/incubate/populate flows, counter placement,
 *    delayed departure, linked exile-until-leaves, reanimate-as-Aura-granting-
 *    token-activation, top-library historic play, and first-draw reveal triggers.
 * 2. `pareto38bTokenCopy` — CR 707.2 / 707.9 / 614.1c universal clone-as-copy-
 *    with-exceptions (Progenitor Mimic, Auton Soldier) and generalized token-copy
 *    creation (target, self, triggering, enchanted Aura target, exiled card,
 *    graveyard card, attached Auras & Equipment, each attacking modified creature,
 *    each attacking creature blocking it, each token entered this turn, opponent
 *    copy with draw-if-opponent, villainous choice copy, reflect payment copy,
 *    and landfall attached-copy-or-fallback) with full CR 707.9 exceptions.
 * 3. `pareto38bTokenReplacementOrTrigger` — CR 614.1a / 603.2 universal static
 *    token-creation replacement shields (alternate token choice, additional extra
 *    token, single token substitution, first-time-each-turn copy of creature,
 *    opponent beyond-first Treasure draw replacement, double tokens until EOT,
 *    halve opponent tokens, replace token with life loss, damage prevention into
 *    tokens) and token-creation event triggers (`Whenever you/a player/an opponent
 *    creates a/one or more [creature/artifact] token(s)`).
 * 4. `pareto38bTokenKeywordAndGrant` — CR 702 / 613.6 / 114 universal token-
 *    creating keyword abilities and static/temporary grants: Myriad (single,
 *    double, static grant, temporary until-EOT grant), Squad (mana, discard,
 *    exile-graveyard, static spell-cast grant), Encore graveyard grants, Gift a/an
 *    token, Living Weapon static grant, Land Casualty, Offspring spell grant,
 *    Suspend with time-counter-removed token triggers, Backup with token-copy
 *    attack trigger, static/Equipment/Soulbond/Planeswalker granted token-creating
 *    abilities, and token-creating emblems.
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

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

function renderColors(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 5) return 'all colors';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

// ---------------------------------------------------------------------------
// Shared token descriptor schemas for Pareto 38B
// ---------------------------------------------------------------------------

export const Pareto38bPredefinedTokenSchema = z.enum([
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

export type Pareto38bPredefinedToken = z.infer<typeof Pareto38bPredefinedTokenSchema>;

export const Pareto38bRoleKindSchema = z.enum([
  'wicked',
  'monster',
  'royal',
  'sorcerer',
  'youngHero',
  'cursed',
  'huntsman',
  'chef',
  'virtuous',
]);

export type Pareto38bRoleKind = z.infer<typeof Pareto38bRoleKindSchema>;

const ROLE_DISPLAY_NAMES: Readonly<Record<Pareto38bRoleKind, string>> = {
  wicked: 'Wicked',
  monster: 'Monster',
  royal: 'Royal',
  sorcerer: 'Sorcerer',
  youngHero: 'Young Hero',
  cursed: 'Cursed',
  huntsman: 'Huntsman',
  chef: 'Chef',
  virtuous: 'Virtuous',
};

export const Pareto38bQuotedTokenAbilitySchema = z.enum([
  'cantBlock',
  'cantBlockOrBeBlockedByNonSubtype',
  'bandsWithSameName',
  'sacAddColorless',
  'sacAddGreenOrBlack',
  'sacDeal1AnyTarget',
  'diesGain1Life',
  'diesDeal1AnyTarget',
  'dealsDamageSacSelf',
  'leavesReturnNamedFromGyToHand',
  'combatDamageSacReturnExiledTapped',
  'etbDeal2AnyTargetAndTapAddAnyColor',
  'crewsAsPowerPlus2',
  'ptEqualsExperienceCounters',
  'ptEqualsSubtypeCount',
  'ptEqualsGyCardTypesPlusOneToughness',
  'plusOnePerOtherSubtype',
  'landfallPlus1Plus0',
  'gainLifePlus1Counter',
  'equipmentPlus1Plus0Equip1',
  'equipmentPlus2Plus0AttackTapEquip2',
  'auraEnchantLandTapAddAnyColor',
  'curseUpkeepLose1Life',
  'curseAttackPlus2OrLose2',
  'curseDoubleLifeLoss',
  'curseDiesDeal1AndTreasure',
  'foodSacGain3DoubleDraw',
  'gingerbruteUnblockableAndFoodSac',
  'allTriggeredAbilitiesOfExiled',
]);

export type Pareto38bQuotedTokenAbility = z.infer<typeof Pareto38bQuotedTokenAbilitySchema>;

export const Pareto38bExtraKeywordSchema = z.enum([
  'defender',
  'hexproof',
  'indestructible',
  'prowess',
  'decayed',
  'flanking',
  'training',
  'protectionFromWhite',
  'protectionFromBlack',
  'protectionFromRed',
  'protectionFromBlackAndRed',
]);

export type Pareto38bExtraKeyword = z.infer<typeof Pareto38bExtraKeywordSchema>;

export const Pareto38bTokenBodySchema = z.strictObject({
  name: z.string().min(1).max(60).optional(),
  legendary: z.literal(true).optional(),
  snow: z.literal(true).optional(),
  power: z.int().min(0).max(20).optional(),
  toughness: z.int().min(0).max(20).optional(),
  dynamicPower: z
    .enum([
      'chosenX',
      'energyPaid',
      'experienceCounters',
      'lifePaidAsEntered',
      'gyCardTypes',
      'subtypeCount',
      'sacrificedPower',
      'destroyedTotalMv',
      'landsYouControl',
      'chargeCountersOnSource',
      'spellManaValue',
    ])
    .optional(),
  dynamicToughness: z
    .enum([
      'chosenX',
      'energyPaid',
      'experienceCounters',
      'lifePaidAsEntered',
      'gyCardTypesPlusOne',
      'subtypeCount',
      'sacrificedPower',
      'destroyedTotalMv',
      'landsYouControl',
      'chargeCountersOnSource',
      'spellManaValue',
    ])
    .optional(),
  colors: z.array(ColorSchema).max(5),
  chosenColor: z.literal(true).optional(),
  chosenType: z.literal(true).optional(),
  cardTypes: z.array(CardKindSchema).min(1).max(3).optional(),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(4),
  keywords: z.array(KeywordSchema).max(6).optional(),
  extraKeywords: z.array(Pareto38bExtraKeywordSchema).max(5).optional(),
  quotedAbility: Pareto38bQuotedTokenAbilitySchema.optional(),
  quotedCardName: z.string().min(1).max(60).optional(),
  quotedSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
  equipCost: z.int().min(0).max(10).optional(),
  vehicleCrew: z.int().min(1).max(10).optional(),
  auraEnchantKind: z.enum(['creature', 'player', 'land']).optional(),
  tapped: z.literal(true).optional(),
  tappedAndAttacking: z.literal(true).optional(),
  blockingTargetAttacker: z.literal(true).optional(),
});

export type Pareto38bTokenBody = z.infer<typeof Pareto38bTokenBodySchema>;

export const Pareto38bTokenSpecSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('predefined'),
    predefined: Pareto38bPredefinedTokenSchema,
    tapped: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('role'),
    role: Pareto38bRoleKindSchema,
  }),
  z.strictObject({
    kind: z.literal('body'),
    body: Pareto38bTokenBodySchema,
  }),
]);

export type Pareto38bTokenSpec = z.infer<typeof Pareto38bTokenSpecSchema>;

export const Pareto38bCountSchema = z.union([
  z.int().min(1).max(20),
  z.literal('chosenX'),
  z.literal('thatMany'),
  z.literal('tappedArtifactsAndCreaturesYouControl'),
  z.literal('tappedAssassinPirateVehicleYouControl'),
  z.literal('opponentsWithArtifactPlusOne'),
  z.literal('opponentsCount'),
  z.literal('opponentsAttacked'),
  z.literal('playersWhoLostLifeThisTurn'),
  z.literal('nontokenCreaturesDiedThisTurn'),
  z.literal('spellsCastThisTurn'),
  z.literal('cardsDrawnThisTurn'),
  z.literal('creaturesExiledUnderOpponentsControlThisTurn'),
  z.literal('permanentsOfChosenColor'),
  z.literal('exiledThisWay'),
  z.literal('putIntoGyThisWay'),
  z.literal('countersOnSource'),
  z.literal('countersOnTriggering'),
  z.literal('studyCounterDistinctMvs'),
  z.literal('partySize'),
  z.literal('basicLandsYouControl'),
  z.literal('permanentsYouControl'),
  z.literal('legendaryEnchantmentsYouControl'),
  z.literal('artifactsOpponentsControl'),
  z.literal('attackingCreaturesCount'),
  z.literal('descendedThisTurn'),
  z.literal('sourcePower'),
  z.literal('sacrificedPower'),
  z.literal('sacrificedToughness'),
  z.literal('exiledCardMv'),
  z.literal('excessDamage'),
  z.literal('damageDealtToOpponentsThisTurn'),
  z.literal('taxManaPaid'),
  z.literal('energyPaid'),
  z.literal('combatDamageDealt'),
  z.literal('destroyedCreaturePower'),
  z.literal('foodYouControl'),
  z.literal('highestLifeTotalAmongPlayers'),
  z.literal('eachOpponentCreature'),
]);

export type Pareto38bCount = z.infer<typeof Pareto38bCountSchema>;

export const Pareto38bConditionSchema = z.enum([
  'ifHaveInitiative',
  'ifCompletedDungeon',
  'ifMonarch',
  'ifSelfWasCreature',
  'ifInGraveyard',
  'ifExiledCreatureCard',
  'ifTriggeringDidntHaveDecayed',
  'ifOpponentControlsMoreCreatures',
  'ifCreaturePutIntoYourGyThisTurn',
  'ifSacrificedPermanentThisTurn',
  'ifTenOrMoreSnowPermanents',
  'ifPutCounterOnSelfThisTurn',
  'ifGainedAndLostLifeThisTurn',
  'ifAttackedThisTurn',
  'ifAttackingHasInitiative',
  'ifSharesCardTypeWithExiled',
  'ifSpellMvEqualsSoulCountersPlusOne',
  'ifControlNamedThreeEquipment',
  'ifNoChargeCountersOnSource',
  'ifFatefulHour',
  'ifDelirium',
  'ifKicked',
  'ifMadnessPaid',
  'ifProwlPaid',
  'ifEmergePaid',
  'ifNinjutsuPaid',
  'ifLostTwoOrMoreLifeThisTurn',
]);

export type Pareto38bCondition = z.infer<typeof Pareto38bConditionSchema>;

export const Pareto38bExtraCostSchema = z.enum([
  'removePlusOneFromSelf',
  'removeThreeIncubationFromSelf',
  'removeChargeFromSelf',
  'removeIndestructibleFromSelf',
  'removeDreamFromSelf',
  'removeCoinFromSelf',
  'putOpponentExiledIntoGy',
  'exileSelfAndTwoNamedArtifacts',
  'exileSelf',
  'exileSelfFromGraveyard',
  'paySixEnergy',
  'tapFourUntappedHumans',
  'discardAnotherSameName',
  'revealFromHandUpkeepOnce',
  'sacrificeArtifact',
  'sacrificeDesert',
]);

export type Pareto38bExtraCost = z.infer<typeof Pareto38bExtraCostSchema>;

function renderTokenSpec(spec: Pareto38bTokenSpec | undefined, count: Pareto38bCount | undefined): string {
  if (spec === undefined) return 'a token';
  const isPlural = typeof count === 'number' && count > 1;
  if (spec.kind === 'predefined') {
    const tapped = spec.tapped === true ? 'tapped ' : '';
    const qty =
      typeof count === 'number'
        ? count === 1
          ? withArticle(`${tapped}${spec.predefined}`)
          : `${numberWord(count)} ${tapped}${spec.predefined}`
        : `X ${tapped}${spec.predefined}`;
    return `${qty} ${isPlural || count !== 1 ? 'tokens' : 'token'}`;
  }
  if (spec.kind === 'role') {
    const roleName = ROLE_DISPLAY_NAMES[spec.role];
    return `${withArticle(roleName)} Role token`;
  }
  const b = spec.body;
  const pt =
    b.power !== undefined && b.toughness !== undefined
      ? `${String(b.power)}/${String(b.toughness)} `
      : b.dynamicPower !== undefined || b.dynamicToughness !== undefined
        ? 'X/X '
        : '';
  const colors = b.chosenColor ? '' : `${renderColors(b.colors)} `;
  const subs = b.subtypes.length > 0 ? `${b.subtypes.join(' ')} ` : '';
  const types = b.cardTypes !== undefined ? b.cardTypes.join(' ') : 'creature';
  const kw =
    b.keywords !== undefined && b.keywords.length > 0
      ? ` with ${b.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`
      : '';
  const lead =
    b.name !== undefined && b.legendary === true
      ? `${b.name}, a legendary `
      : typeof count === 'number' && count > 1
        ? `${numberWord(count)} `
        : 'a ';
  const noun = isPlural ? 'tokens' : 'token';
  return `${lead}${pt}${colors}${subs}${types} ${noun}${kw}`.replace(/\s+/gu, ' ').trim();
}

// ---------------------------------------------------------------------------
// 1. pareto38bTokenCreate
// ---------------------------------------------------------------------------

export const pareto38bTokenCreateDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto38bTokenCreate'),
    mode: z.enum([
      'create',
      'amassCompound',
      'investigateCompound',
      'incubateCompound',
      'populateCompound',
      'temptingOffer',
      'resolutionCountBranch',
      'villainousChoiceSacOrToken',
      'opponentSacOrYouCreate',
      'exileUntilLeavesCreateTokens',
      'reanimateAsAuraGrantingTokenActivation',
      'exileInsteadOfDyingPayToken',
      'topLibraryHistoricPlayToken',
      'revealFirstDrawInstantSorceryToken',
      'sixthDoctorGuessOrInvestigate',
      'createLinkedExileBidirectional',
      'chooseColorCreatePerPermanent',
      'exileGyPayLifeCreateClues',
      'exileOppTopCastOrToken',
      'attackEachOpponentSacOrZombie',
      'createAndMillSameTypeSacSelf',
      'createAndExileOppTopCastThisTurn',
      'doubleGrowthThenCreateFractal',
      'putAllExiledIntoGyCreateRobotsSacSelf',
      'exileSelfCreateReturnWhenTokenDies',
      'drawAndIfNoChargeCountersCreateTwoTokens',
      'magmaOpusCompound',
      'd20BandCreate',
      'createTokensAndDraw',
    ]),
    target: TargetSpecSchema.optional(),
    token: Pareto38bTokenSpecSchema.optional(),
    secondToken: Pareto38bTokenSpecSchema.optional(),
    thirdToken: Pareto38bTokenSpecSchema.optional(),
    count: Pareto38bCountSchema.optional(),
    altCountIfCondition: Pareto38bCountSchema.optional(),
    altCondition: Pareto38bConditionSchema.optional(),
    countChosenX: z.literal(true).optional(),
    xTargets: z.literal(true).optional(),
    recipient: z
      .enum(['you', 'targetPlayer', 'targetOpponent', 'eachPlayer', 'eachOpponent', 'triggeringController'])
      .optional(),
    condition: Pareto38bConditionSchema.optional(),
    optionalCost: z
      .enum([
        'payMana',
        'payXMana',
        'payOneOrMoreEnergy',
        'payLife',
        'sacrificeSubtype',
        'sacrificeNonSubtypeCreature',
        'sacrificeSelf',
        'collectEvidence4',
        'payManaAndExileTriggering',
        'discardCard',
      ])
      .optional(),
    optionalManaCost: ManaCostSchema.optional(),
    optionalCostSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    optionalCostAmount: z.int().min(1).max(20).optional(),
    preAction: z
      .enum([
        'putCounterOnSelf',
        'putPlusOneOnTarget',
        'putPlusOneOnSelf',
        'drawCard',
        'drawThreeGainSix',
        'lose1Life',
        'discardCard',
        'sacrificeSelf',
        'exileTargetGyCard',
        'destroyUpToOneOtherTargetCreature',
        'lookTopRevealLand',
        'eachOpponentLoses2YouGain2',
        'deal5ToTargetCreature',
      ])
      .optional(),
    preCounter: CounterKindSchema.optional(),
    preAmount: z.int().min(1).max(20).optional(),
    postAction: z
      .enum([
        'putCountersOnTokenFromSource',
        'putPlusOneOnTokenPerStudyMv',
        'putThreePlusOneOnToken',
        'putPlusOneOnOtherSubtypeTokens',
        'attachToTarget',
        'attachToSelf',
        'attachNamedThreeEquipmentToToken',
        'untapSelf',
        'drawCard',
        'gain3LifeOrXLife',
        'takeExtraTurnIfProwl',
        'creaturesGainHasteUntilEot',
        'payWubrgPlayExiledFree',
        'ifTenCreaturesPlayExiledFree',
        'maySacCreatureDrawIfYouControlled',
        'millTwoSacIfShareTypes',
        'exileOppTopCastUntilEot',
        'tappedAndAttackingIfNinjutsu',
        'kickedCreateEmrakulInstead',
        'ifCreatureMilledLoyaltyAndRepeat',
        'surveil1',
      ])
      .optional(),
    delayedDeparture: z
      .enum(['sacrificeNextEndStep', 'exileNextEndStep', 'exileEndOfCombat', 'exileWhenSourceLeaves'])
      .optional(),
    amassSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    amassCountSource: z.enum(['fixed', 'excessDamage', 'destroyedCreaturePower']).optional(),
    incubateAmount: z.int().min(1).max(10).optional(),
    d20Min: z.int().min(1).max(20).optional(),
    d20Max: z.int().min(1).max(20).optional(),
    // CR 602.2 activation metadata
    extraCost: Pareto38bExtraCostSchema.optional(),
    extraCostNames: z.array(z.string().min(1).max(40)).max(3).optional(),
    costReductionKind: z.enum(['greatestSubtypePower']).optional(),
    costReductionSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    onlyAsSorcery: z.literal(true).optional(),
    onlyOnceEachTurn: z.literal(true).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.mode === 'amassCompound') {
      const sub = effect.amassSubtype ?? 'Orc';
      return `Amass ${sub}s ${effect.amassCountSource === 'fixed' && typeof effect.count === 'number' ? String(effect.count) : 'X'}`;
    }
    if (effect.mode === 'investigateCompound') return 'Investigate';
    if (effect.mode === 'incubateCompound') return `Incubate ${String(effect.incubateAmount ?? 2)}`;
    if (effect.mode === 'populateCompound') return 'Populate';
    if (effect.mode === 'temptingOffer') {
      return `Draw a card and create ${renderTokenSpec(effect.token, 1)}; each opponent may do the same, and for each who does you repeat`;
    }
    if (effect.mode === 'exileUntilLeavesCreateTokens') {
      return `Exile any number of other nonland permanents you control until this leaves, then create ${renderTokenSpec(effect.token, effect.count)} for each`;
    }
    if (effect.mode === 'reanimateAsAuraGrantingTokenActivation') {
      return `Return this card to the battlefield as an Aura enchanting a Forest you control that grants mana and creating ${renderTokenSpec(effect.token, 1)}`;
    }
    if (effect.mode === 'exileInsteadOfDyingPayToken') {
      return `If a nontoken creature an opponent controls would die, exile it instead; you may pay to create ${renderTokenSpec(effect.token, 1)}`;
    }
    if (effect.mode === 'topLibraryHistoricPlayToken') {
      return `Once each turn, play a historic land or cast a historic spell from the top of your library and create ${renderTokenSpec(effect.token, 1)}`;
    }
    if (effect.mode === 'revealFirstDrawInstantSorceryToken') {
      return `Reveal the first card you draw each turn; if it is an instant or sorcery, create ${renderTokenSpec(effect.token, 1)}`;
    }
    if (effect.mode === 'sixthDoctorGuessOrInvestigate') {
      return 'Choose a card in your hand; defending player guesses its mana value versus your artifacts; cast it free if wrong, otherwise investigate';
    }
    return `Create ${renderTokenSpec(effect.token, effect.count)}`;
  },
});

// ---------------------------------------------------------------------------
// 2. pareto38bTokenCopy
// ---------------------------------------------------------------------------

export const pareto38bTokenCopyDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto38bTokenCopy'),
    copyMode: z.enum([
      'enterAsCopyWithException',
      'createCopy',
      'opponentCopyDrawIfOpponent',
      'villainousChoiceHumanOrCopy',
      'exchangeArtifactsThenCopy',
      'reflectCopy',
      'stanggEchoCopyAttachments',
      'landfallAttachedCopyOrFallback',
      'mirrorMatchBlockingCopies',
      'forEachTokenEnteredThisTurnCopy',
      'forEachOpponentExiledCardCopy',
      'copyNonSagaToken',
      'exileOppGyCreatureCopySelf',
      'exileGyCreatureCopy',
      'exileTriggeringDiesCopy',
      'coilingRebirthGiftCopy',
      'd20CopyAndMayRollAgain',
    ]),
    source: z
      .enum([
        'anyCreatureOnBattlefield',
        'self',
        'target',
        'triggering',
        'enchantedCreature',
        'exiledCard',
        'targetGraveyardCreature',
        'attackingModifiedCreatures',
        'attackingOpponentCreatures',
        'tokensOfChosenTypeEnteredThisTurn',
        'targetTokenEnteredThisTurn',
      ])
      .optional(),
    target: TargetSpecSchema.optional(),
    secondTarget: TargetSpecSchema.optional(),
    count: z.union([z.int().min(1).max(10), z.literal('eachOpponent'), z.literal('chosenX')]).optional(),
    nonlegendary: z.literal(true).optional(),
    setPower: z.int().min(0).max(20).optional(),
    setToughness: z.int().min(0).max(20).optional(),
    setColors: z.array(ColorSchema).min(1).max(5).optional(),
    addColors: z.array(ColorSchema).min(1).max(5).optional(),
    addCardTypes: z.array(CardKindSchema).min(1).max(3).optional(),
    setCardTypesOnly: z.array(CardKindSchema).min(1).max(3).optional(),
    setSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
    addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
    addKeywords: z.array(KeywordSchema).min(1).max(4).optional(),
    grantMyriad: z.literal(true).optional(),
    grantUpkeepSelfCopyIfNontoken: z.literal(true).optional(),
    grantFoodSacGain3: z.literal(true).optional(),
    losesSoulbond: z.literal(true).optional(),
    haste: z.literal(true).optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    blockingSourceAttacker: z.literal(true).optional(),
    delayedDeparture: z
      .enum([
        'sacrificeNextEndStep',
        'exileNextEndStep',
        'exileEndOfCombat',
        'sacrificeNextEndStepUnlessPayMana',
      ])
      .optional(),
    unlessManaCost: ManaCostSchema.optional(),
    optionalCost: z.enum(['payMana', 'payThreeEnergy', 'exileTriggering', 'exileGyCreature']).optional(),
    optionalManaCost: ManaCostSchema.optional(),
    fallbackToken: Pareto38bTokenSpecSchema.optional(),
    condition: z.enum(['ifNotToken', 'ifSacrificedPermanentThisTurn', 'ifGiftPromised']).optional(),
    onlyOnceEachTurn: z.literal(true).optional(),
    onlyAsSorcery: z.literal(true).optional(),
    extraCost: Pareto38bExtraCostSchema.optional(),
    xTargets: z.literal(true).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.copyMode === 'enterAsCopyWithException') {
      if (effect.grantUpkeepSelfCopyIfNontoken === true) {
        return 'You may have this creature enter as a copy of any creature on the battlefield, except it has "At the beginning of your upkeep, if this creature isn\'t a token, create a token that\'s a copy of this creature."';
      }
      if (effect.grantMyriad === true) {
        return "You may have this creature enter as a copy of any creature on the battlefield, except it isn't legendary, is an artifact in addition to its other types, and has myriad";
      }
      return 'You may have this creature enter as a copy of any creature on the battlefield';
    }
    if (effect.copyMode === 'villainousChoiceHumanOrCopy') {
      return "For each target, its controller faces a villainous choice — it becomes a 1/1 white Human and loses all abilities, or you create a token that's a copy of it";
    }
    if (effect.copyMode === 'stanggEchoCopyAttachments') {
      return 'Create Stangg Twin tapped and attacking and copy each Aura and Equipment attached to this creature onto it; sacrifice them at next end step';
    }
    return "Create a token that's a copy of the chosen permanent";
  },
});

// ---------------------------------------------------------------------------
// 3. pareto38bTokenReplacementOrTrigger
// ---------------------------------------------------------------------------

export const pareto38bTokenReplacementOrTriggerDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto38bTokenReplacementOrTrigger'),
    mode: z.enum([
      'replaceWithTokenChoice',
      'addExtraToken',
      'replaceWithSingleToken',
      'firstTimeEachTurnCopyCreature',
      'opponentBeyondFirstTreasureDraw',
      'doubleTokensUntilEot',
      'halveOpponentTokens',
      'replacePlayerTokenWithLifeLoss',
      'damagePreventionIntoTokens',
      'onTokenCreatedPutPlusOneOther',
      'onTokenCreatedPutCounterSelf',
      'onTokenCreatedDrawOrLife',
    ]),
    target: TargetSpecSchema.optional(),
    appliesTo: z.enum(['you', 'opponent', 'anyPlayer']).optional(),
    tokenFilter: z.enum(['any', 'artifact', 'creature', 'Treasure']).optional(),
    tokenA: Pareto38bTokenSpecSchema.optional(),
    tokenB: Pareto38bTokenSpecSchema.optional(),
    counter: CounterKindSchema.optional(),
    amount: z.int().min(1).max(10).optional(),
    optional: z.literal(true).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'replaceWithTokenChoice':
        return `If you would create one or more tokens, you may instead create that many ${renderTokenSpec(effect.tokenA, 2)} or ${renderTokenSpec(effect.tokenB, 2)}`;
      case 'addExtraToken':
        return `If you would create one or more${effect.tokenFilter === 'artifact' ? ' artifact' : ''} tokens, instead create those tokens plus an additional ${renderTokenSpec(effect.tokenA, 1)}`;
      case 'replaceWithSingleToken':
        return `If you would create one or more tokens, you may create that many ${renderTokenSpec(effect.tokenA, 2)} instead`;
      case 'firstTimeEachTurnCopyCreature':
        return 'The first time you would create one or more tokens during each of your turns, you may instead create that many copies of another creature';
      case 'opponentBeyondFirstTreasureDraw':
        return 'If an opponent would create a Treasure token beyond the first one they create each turn, instead you draw a card';
      case 'doubleTokensUntilEot':
        return 'Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.';
      case 'halveOpponentTokens':
        return 'If an opponent would create one or more tokens, they create half that many instead, rounded down';
      case 'replacePlayerTokenWithLifeLoss':
        return 'If a player would create a Treasure token, instead an opponent of your choice loses 2 life';
      case 'damagePreventionIntoTokens':
        return `If damage would be dealt to this creature, prevent it and create ${renderTokenSpec(effect.tokenA, 1)}`;
      case 'onTokenCreatedPutPlusOneOther':
        return 'Whenever you create a token, put a +1/+1 counter on another target creature you control';
      case 'onTokenCreatedPutCounterSelf':
        return 'Whenever you create one or more creature tokens, put a counter on this permanent';
      case 'onTokenCreatedDrawOrLife':
        return 'Whenever you create a token, draw a card';
    }
  },
});

// ---------------------------------------------------------------------------
// 4. pareto38bTokenKeywordAndGrant
// ---------------------------------------------------------------------------

export const pareto38bTokenKeywordAndGrantDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto38bTokenKeywordAndGrant'),
    mode: z.enum([
      'myriadSelf',
      'myriadGrantStatic',
      'myriadGrantUntilEot',
      'squadSelf',
      'squadGrantStatic',
      'encoreGrantGraveyard',
      'giftToken',
      'livingWeaponGrantStatic',
      'landCasualty',
      'offspringGrantStatic',
      'suspendTimeCounterToken',
      'backupAttackTokenCopy',
      'grantCombatDamageCreateToken',
      'grantTapCopyTokenEnteredThisTurn',
      'grantSoulbondCombatCopy',
      'grantEquipmentCombatTreasure',
      'grantPlaneswalkerLoyaltyToken',
      'tokenEmblem',
    ]),
    target: TargetSpecSchema.optional(),
    token: Pareto38bTokenSpecSchema.optional(),
    count: z.union([z.int().min(1).max(10), z.literal('combatDamageDealt')]).optional(),
    instances: z.int().min(1).max(3).optional(),
    manaCost: ManaCostSchema.optional(),
    squadExtraCost: z.enum(['none', 'discardCard', 'exileFourFromGy']).optional(),
    nonlegendary: z.literal(true).optional(),
    filterScope: z
      .enum([
        'nonlegendaryArtifactCreatures',
        'artifactCreatures',
        'nontokenCreatures',
        'dwarvesLegendariesEquipmentSpells',
        'artifactCreatureCardsInGy',
        'outlawCreatureCardsInGy',
        'equipmentYouControl',
        'creatureSpellsYouCast',
        'assassinsMercenariesRogues',
        'pairedSoulbondCreatures',
        'equippedCreature',
        'planeswalkersYouControl',
      ])
      .optional(),
    suspendCount: z.int().min(1).max(10).optional(),
    suspendTriggerKind: z.enum(['eachTimeCounterRemoved', 'lastTimeCounterRemoved']).optional(),
    casualtyPower: z.int().min(1).max(10).optional(),
    backupAmount: z.int().min(1).max(5).optional(),
    optionalPayMana: ManaCostSchema.optional(),
    grantDeathtouch: z.literal(true).optional(),
    grantTrample: z.literal(true).optional(),
    grantPtBonus: z.int().min(1).max(5).optional(),
    loyaltyCost: z.int().min(-12).max(5).optional(),
    loyaltyPreSacCreature: z.literal(true).optional(),
    loyaltyPostSurveil: z.literal(true).optional(),
    emblemStep: z.enum(['yourEndStep', 'eachEndStep', 'yourUpkeep']).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'myriadSelf':
        return effect.instances === 2 ? 'Myriad, myriad' : 'Myriad';
      case 'myriadGrantStatic':
        return 'Nonlegendary artifact creatures you control have myriad';
      case 'myriadGrantUntilEot':
        return 'Target creature you control gains myriad until end of turn';
      case 'squadSelf':
        return effect.manaCost !== undefined
          ? `Squad ${formatManaCost(effect.manaCost)}`
          : 'Squad (special cost)';
      case 'squadGrantStatic':
        return 'Matching spells you cast have squad';
      case 'encoreGrantGraveyard':
        return 'Matching creature cards in your graveyard have encore';
      case 'giftToken':
        return `Gift ${renderTokenSpec(effect.token, 1)}`;
      case 'livingWeaponGrantStatic':
        return 'Each Equipment you control has living weapon';
      case 'landCasualty':
        return `Land casualty ${String(effect.casualtyPower ?? 2)}`;
      case 'offspringGrantStatic':
        return `Creature spells you cast gain offspring ${effect.manaCost ? formatManaCost(effect.manaCost) : '{2}'}`;
      case 'suspendTimeCounterToken':
        return `Suspend ${String(effect.suspendCount ?? 3)} with token creation on time counter removal`;
      case 'backupAttackTokenCopy':
        return `Backup ${String(effect.backupAmount ?? 1)} with modified-creature attack token copy`;
      case 'grantCombatDamageCreateToken':
        return `Matching creatures you control create ${renderTokenSpec(effect.token, effect.count === 'combatDamageDealt' ? 1 : effect.count)} on combat damage`;
      case 'grantTapCopyTokenEnteredThisTurn':
        return 'Nontoken creatures you control have "{T}: Create a token that\'s a copy of target token you control that entered this turn."';
      case 'grantSoulbondCombatCopy':
        return 'While paired, each paired creature creates a haste copy of itself at combat that exiles at end of combat';
      case 'grantEquipmentCombatTreasure':
        return 'Equipped creature gets +1/+1, trample, and creates Treasure tokens equal to combat damage dealt';
      case 'grantPlaneswalkerLoyaltyToken':
        return `Planeswalkers you control gain a loyalty ability to create ${renderTokenSpec(effect.token, 1)}`;
      case 'tokenEmblem':
        return `You get an emblem that creates ${renderTokenSpec(effect.token, effect.count === 'combatDamageDealt' ? 1 : effect.count)}`;
    }
  },
});

export const pareto38bTokenCreateFamily = [
  pareto38bTokenCreateDeclaration,
  pareto38bTokenCopyDeclaration,
  pareto38bTokenReplacementOrTriggerDeclaration,
  pareto38bTokenKeywordAndGrantDeclaration,
] as const;
