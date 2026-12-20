/**
 * Pareto 36C — Pure, universal, CR-faithful effect families for high-frequency
 * `ability.activated` patterns:
 *
 * 1. `pareto36cActivatedBuffAndCombat` — CR 613.4c / 613.6 / 508 / 509 / 701.38
 *    parameterized stat pumps, dynamic scaling, keyword grants and losses,
 *    chosen-keyword grants, color protection, combat restrictions, goad,
 *    quoted-ability grants, and tapped-duration continuous buffs across
 *    self, target, plural, and board scopes.
 * 2. `pareto36cActivatedAnimateAndTransform` — CR 613.1a / 613.1d / 613.1e /
 *    613.4b / 701.28 / 707 / 708 permanent animation, subtype-gated evolution,
 *    dynamic base P/T setting, color/type/basic-land changing, copying, and
 *    transform / face-down flips.
 * 3. `pareto36cActivatedDamageLifeAndStack` — CR 120 / 119 / 605 / 615 / 701.5 /
 *    701.12 fixed/dynamic damage and sweepers, life drain/gain, damage
 *    prevention and redirection, stack counter/copy/retarget/uncounterable
 *    manipulation, restricted/dynamic mana abilities, and creature fighting.
 * 4. `pareto36cActivatedZoneTapAndCounters` — CR 400–406 / 122 / 701
 *    tap/untap/freeze (single, plural/X, mass), counter placement/movement/
 *    adapt/proliferate, draw/loot/library manipulation/search, bounce/tuck/
 *    shuffle, graveyard reanimation/casting, hand-cheat, blink/exile/destroy,
 *    control change/exchange, equipment attachment, and dungeon venturing.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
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

const DurationSchema = z.enum([
  'untilEndOfTurn',
  'indefinite',
  'whileSourceRemainsTapped',
  'untilYourNextTurn',
]);

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function formatKeywordList(keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[]): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

// ---------------------------------------------------------------------------
// 1. pareto36cActivatedBuffAndCombat
// ---------------------------------------------------------------------------

export const Pareto36cBuffScopeSchema = z.enum([
  'self',
  'target',
  'selfAndUpToOneOtherTarget',
  'allCreatures',
  'allOtherCreatures',
  'controlledCreatures',
  'otherControlledCreatures',
  'attackingCreatures',
  'blockedCreatures',
  'unblockedCreatures',
  'controlledWithKeyword',
  'allWithAndWithoutKeyword',
  'controlledOneOne',
  'controlledSameName',
  'blockingSelfWithoutKeyword',
  'controlledSubtype',
  'chosenSubtype',
]);

export const pareto36cActivatedBuffAndCombatDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto36cActivatedBuffAndCombat'),
    buffScope: Pareto36cBuffScopeSchema,
    target: TargetSpecSchema.optional(),
    excludeSourceTarget: z.literal(true).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    filterKeyword: GrantableKeywordSchema.optional(),
    powerDelta: z.int().min(-20).max(20).optional(),
    toughnessDelta: z.int().min(-20).max(20).optional(),
    altPowerDelta: z.int().min(-20).max(20).optional(),
    altToughnessDelta: z.int().min(-20).max(20).optional(),
    basePower: z.int().min(0).max(20).optional(),
    baseToughness: z.int().min(0).max(20).optional(),
    scaleBy: z
      .enum([
        'enchantmentsYouControl',
        'subtypesYouControl',
        'snowPermanentsYouControl',
        'cardsInHand',
        'sourceToughness',
        'discardedCardManaValue',
        'revealedHandColorCount',
        'colorsAmongControlledSubtype',
      ])
      .optional(),
    revealHandColor: ColorSchema.optional(),
    keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    loseKeywords: z
      .array(z.union([GrantableKeywordSchema, z.literal('defender')]))
      .min(1)
      .max(4)
      .optional(),
    chooseOneKeyword: z.array(GrantableKeywordSchema).min(2).max(5).optional(),
    grantPersist: z.literal(true).optional(),
    grantWither: z.literal(true).optional(),
    grantBanding: z.literal(true).optional(),
    grantToxic: z.int().min(1).max(5).optional(),
    landwalk: BasicLandTypeSchema.optional(),
    protectionColors: z.array(ColorSchema).min(1).max(5).optional(),
    protectionFromTargetColors: z.literal(true).optional(),
    cantBlock: z.literal(true).optional(),
    cantBeBlocked: z.literal(true).optional(),
    cantBeBlockedExceptByDefender: z.literal(true).optional(),
    cantBeBlockedExceptBySubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    mustBlockSelf: z.literal(true).optional(),
    cantBlockSelf: z.literal(true).optional(),
    mustAttack: z.literal(true).optional(),
    goad: z.literal(true).optional(),
    becomesBlocked: z.literal(true).optional(),
    tapTarget: z.literal(true).optional(),
    putPlusOneCounter: z.int().min(1).max(10).optional(),
    opponentGainsLife: z.int().min(1).max(20).optional(),
    opponentMayDraw: z.literal(true).optional(),
    unlessAnyPlayerPaysGeneric: z.int().min(1).max(10).optional(),
    skipNextUntapStep: z.literal(true).optional(),
    delayedSacrificeSelfWhenTargetLeaves: z.literal(true).optional(),
    grantQuotedAbility: z
      .enum([
        'combatDamageCreatureDestroyAtEndOfCombat',
        'combatDamageCreatureDestroy',
        'firebreathing',
        'doublePlusOneCounters',
        'damagedCreaturesCantRegenerate',
        'combatDamageSacrificeSelf',
        'combatDamageHalfLife',
        'cantLoseOpponentsCantWin',
        'whenPowerBecomes20Deal20',
      ])
      .optional(),
    duration: DurationSchema.default('untilEndOfTurn'),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: ALL_HAND_AUTHORED_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    const dur =
      effect.duration === 'whileSourceRemainsTapped'
        ? ' for as long as this creature remains tapped'
        : effect.duration === 'untilYourNextTurn'
          ? ' until your next turn'
          : effect.duration === 'indefinite'
            ? ''
            : ' until end of turn';
    const subject =
      effect.buffScope === 'self'
        ? 'This creature'
        : effect.buffScope === 'target'
          ? 'Target creature'
          : effect.buffScope === 'allCreatures'
            ? 'All creatures'
            : effect.buffScope === 'attackingCreatures'
              ? 'Attacking creatures'
              : effect.buffScope === 'blockedCreatures'
                ? 'Each blocked creature'
                : effect.buffScope === 'unblockedCreatures'
                  ? 'Each unblocked creature'
                  : 'Affected creatures';
    const clauses: string[] = [];
    if (effect.tapTarget) clauses.push('Tap target creature.');
    if (effect.putPlusOneCounter !== undefined) {
      clauses.push(
        `Put ${effect.putPlusOneCounter === 1 ? 'a' : numberWord(effect.putPlusOneCounter)} +1/+1 counter${effect.putPlusOneCounter === 1 ? '' : 's'} on ${subject.toLowerCase()}.`,
      );
    }
    if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
      clauses.push(
        `${subject} gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)}${dur}.`,
      );
    }
    if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
      clauses.push(
        `${subject} has base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)}${dur}.`,
      );
    }
    if (effect.keywords !== undefined && effect.keywords.length > 0) {
      clauses.push(`${subject} gains ${formatKeywordList(effect.keywords)}${dur}.`);
    }
    if (effect.chooseOneKeyword !== undefined && effect.chooseOneKeyword.length > 0) {
      clauses.push(`${subject} gains your choice of ${formatKeywordList(effect.chooseOneKeyword)}${dur}.`);
    }
    if (effect.protectionColors !== undefined && effect.protectionColors.length > 0) {
      clauses.push(
        `${subject} gains protection from ${effect.protectionColors.map((c) => COLOR_WORDS[c]).join(' and from ')}${dur}.`,
      );
    }
    if (effect.goad) clauses.push('Goad that creature.');
    if (effect.becomesBlocked) clauses.push('Target unblocked attacking creature becomes blocked.');
    if (effect.grantQuotedAbility !== undefined) {
      if (effect.grantQuotedAbility === 'doublePlusOneCounters') {
        clauses.push(
          `Until end of turn, that creature gains "{2}{G}{U}: Double the number of +1/+1 counters on this creature."`,
        );
      } else if (effect.grantQuotedAbility === 'firebreathing') {
        clauses.push(
          `Until end of turn, that creature gains "{R}: This creature gets +1/+0 until end of turn."`,
        );
      } else {
        clauses.push(`${subject} gains a granted ability${dur}.`);
      }
    }
    return clauses.join(' ') || `${subject} gains a combat effect${dur}.`;
  },
});

// ---------------------------------------------------------------------------
// 2. pareto36cActivatedAnimateAndTransform
// ---------------------------------------------------------------------------

export const pareto36cActivatedAnimateAndTransformDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto36cActivatedAnimateAndTransform'),
    mode: z.enum([
      'animatePermanent',
      'evolveSelf',
      'setBasePtDynamic',
      'changeColorOrType',
      'becomeCopy',
      'turnFaceOrTransform',
    ]),
    target: TargetSpecSchema.optional(),
    excludeSourceTarget: z.literal(true).optional(),
    animateScope: z.enum(['self', 'target', 'targetPlayerLands', 'controlledCreatures']).optional(),
    manaValueEqualsChosenX: z.literal(true).optional(),
    xTargets: z.literal(true).optional(),
    basePower: z.int().min(0).max(20).optional(),
    baseToughness: z.int().min(0).max(20).optional(),
    scaleBy: z
      .enum([
        'discardedCardManaValue',
        'targetManaValue',
        'subtypesYouControl',
        'targetPower',
        'targetPowerPlusOne',
        'swornDefender',
      ])
      .optional(),
    ifSelfSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
    allCreatureTypes: z.literal(true).optional(),
    inAddition: z.literal(true).optional(),
    stillLand: z.literal(true).optional(),
    addCardTypes: z.array(CardKindSchema).min(1).max(3).optional(),
    basicLandTypes: z.array(BasicLandTypeSchema).min(1).max(5).optional(),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
    colorChangeKind: z
      .enum(['allColors', 'colorless', 'chosenColor', 'chosenColorWithHexproof', 'chosenCreatureType'])
      .optional(),
    keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    counter: CounterKindSchema.optional(),
    counterCount: z.int().min(1).max(10).optional(),
    untapFirst: z.literal(true).optional(),
    drawCount: z.int().min(1).max(5).optional(),
    copySource: z.enum(['target', 'sacrificed', 'targetGraveyardCard', 'linkedExileMvX']).optional(),
    exceptName: z.string().min(1).max(80).optional(),
    exceptLegendary: z.literal(true).optional(),
    transformKind: z
      .enum([
        'turnOtherFace',
        'revealFaceDownMayTurnUp',
        'turnFaceUpSacrificeEndStep',
        'transformSelf',
        'transformTargetAndDoubleCounters',
        'millThenTransformIfColorlessCreatureInGy',
        'indestructibleTapThenTransformIfFourCreaturesInGy',
        'ritualCounterDrawMillTransform',
      ])
      .optional(),
    millCount: z.int().min(1).max(10).optional(),
    duration: DurationSchema.default('untilEndOfTurn'),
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
      case 'animatePermanent':
        return `Affected permanent becomes a ${String(effect.basePower ?? 1)}/${String(effect.baseToughness ?? 1)} creature.`;
      case 'evolveSelf':
        return 'This creature evolves its type line and stats.';
      case 'setBasePtDynamic':
        return "This creature's base power or toughness changes dynamically.";
      case 'changeColorOrType':
        return 'Affected object changes color or type.';
      case 'becomeCopy':
        return 'This permanent becomes a copy of another object.';
      case 'turnFaceOrTransform':
        return 'Transform or turn face up affected permanent.';
    }
  },
});

// ---------------------------------------------------------------------------
// 3. pareto36cActivatedDamageLifeAndStack
// ---------------------------------------------------------------------------

export const pareto36cActivatedDamageLifeAndStackDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto36cActivatedDamageLifeAndStack'),
    mode: z.enum([
      'dealDamage',
      'lifeDelta',
      'preventOrRedirectDamage',
      'stackAction',
      'addActivatedMana',
      'fightCreatures',
    ]),
    target: TargetSpecSchema.optional(),
    excludeSourceTarget: z.literal(true).optional(),
    secondTarget: TargetSpecSchema.optional(),
    damageScope: z
      .enum(['target', 'eachCreatureAndPlayer', 'eachCreatureWithoutFlying', 'eachOpponent'])
      .optional(),
    amount: z.int().min(1).max(30).optional(),
    countFrom: z.literal('chosenX').optional(),
    amountSource: z
      .enum([
        'chosenX',
        'removedCounters',
        'sourcePower',
        'sacrificedPower',
        'sacrificedHalfPower',
        'sacrificedManaValue',
        'discardedManaValue',
        'subtypesYouControl',
        'untappedSubtypeYouControl',
        'revealedHandColorCount',
        'battlefieldSubtypeCount',
        'playerControlledSubtypeCount',
        'sourceChargeCounters',
      ])
      .optional(),
    multiplier: z.int().min(1).max(5).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    revealHandColor: ColorSchema.optional(),
    tapTargetFirst: z.literal(true).optional(),
    cantRegenerate: z.literal(true).optional(),
    drawIfExcessDamage: z.literal(true).optional(),
    gainLifeEqual: z.literal(true).optional(),
    goadTarget: z.literal(true).optional(),
    lifeMode: z
      .enum([
        'eachPlayerLosesPerControlledSubtype',
        'eachPlayerLosesPerBattlefieldSubtype',
        'targetLosesAndMillsPerControlledSubtype',
        'eachOpponentLosesYouGainTotal',
        'targetLosesAndYouGainDynamic',
        'gainLifePerRevealedColor',
        'gainLifeFixed',
        'targetLosesLifeIfLegendaryAmass',
        'drawXGainXAndCounters',
      ])
      .optional(),
    putPlusOneCounters: z.literal(true).optional(),
    preventMode: z
      .enum([
        'preventAllToTarget',
        'preventNextToSelf',
        'preventNextFromChosenSource',
        'preventAllCombatIfSharesColor',
        'redirectNextFromSelfToTarget',
        'redirectAllToSelf',
        'redirectCombatUnblockedToSelf',
      ])
      .optional(),
    returnOppGyToHandFirst: z.literal(true).optional(),
    stackMode: z
      .enum([
        'targetSpellCantBeCountered',
        'counterSpell',
        'counterSpellUnlessPays',
        'counterSpellOrAbility',
        'changeSpellTarget',
        'copySpell',
        'copyAbility',
        'delayedCopyNext',
      ])
      .optional(),
    spellFilter: z.enum(['any', 'noncreature', 'black', 'instantOrSorcery', 'artifact', 'uncast']).optional(),
    unlessPaysGeneric: z
      .union([z.int().min(1).max(10), z.literal('chosenX'), z.literal('revealedHandColor')])
      .optional(),
    unlessPaysLife: z.int().min(1).max(10).optional(),
    controllerDraws: z.literal(true).optional(),
    manaColors: z.array(ColorSchema).min(1).max(5).optional(),
    manaCount: z
      .union([
        z.int().min(1).max(10),
        z.literal('removedCountersPlusOne'),
        z.literal('sacrificedManaValue'),
        z.literal('revealedHandArtifactsTwice'),
      ])
      .optional(),
    manaKind: z.enum(['fixed', 'colorless', 'anyColor', 'anyOneColor', 'anyCombination']).optional(),
    choosePlayerAddsMana: z.literal(true).optional(),
    fightMode: z.enum(['sourceVsTarget', 'twoTargets']).optional(),
    exileIfDiesThisTurn: z.literal(true).optional(),
    returnTransformedIfSourceDies: z.literal(true).optional(),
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
      case 'dealDamage':
        return `This permanent deals ${String(effect.amount ?? 1)} damage.`;
      case 'lifeDelta':
        return 'Adjust player life totals.';
      case 'preventOrRedirectDamage':
        return 'Prevent or redirect damage this turn.';
      case 'stackAction':
        return 'Manipulate target spell or ability on the stack.';
      case 'addActivatedMana':
        return 'Add mana.';
      case 'fightCreatures':
        return 'Creatures fight each other.';
    }
  },
});

// ---------------------------------------------------------------------------
// 4. pareto36cActivatedZoneTapAndCounters
// ---------------------------------------------------------------------------

export const pareto36cActivatedZoneTapAndCountersDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto36cActivatedZoneTapAndCounters'),
    mode: z.enum([
      'tapOrUntap',
      'countersAction',
      'drawLootOrLibrary',
      'searchLibrary',
      'bounceOrTuck',
      'reanimateOrPutFromZone',
      'exileDestroyOrControl',
    ]),
    target: TargetSpecSchema.optional(),
    excludeSourceTarget: z.literal(true).optional(),
    secondTarget: TargetSpecSchema.optional(),
    tapOp: z.enum(['tap', 'untap', 'mayTapOrUntap']).optional(),
    massTapFilter: z.enum(['withoutFlying', 'maxToughness']).optional(),
    maxToughness: z.int().min(0).max(20).optional(),
    stunCounterOnBoth: z.literal(true).optional(),
    freezeWhileSourceTapped: z.literal(true).optional(),
    counterOp: z
      .enum([
        'putOnTarget',
        'putOnSelf',
        'putOnSelfAndTarget',
        'putOnEachControlledMatching',
        'putOnEachWithPlusOne',
        'putOnEachEnteredThisTurn',
        'putOnEachTokenAndTrample',
        'putOnEachOtherControlled',
        'removeAllAndPutX',
        'moveOneBetweenTargets',
        'moveUniqueKindsToSelf',
        'adapt',
        'proliferate',
        'suspectOrCounter',
        'untilEotCreaturesEnterWithCounter',
        'addOrRemoveTimeCounter',
      ])
      .optional(),
    counter: CounterKindSchema.optional(),
    count: z.union([z.int().min(1).max(12), z.literal('chosenX'), z.literal('planeswalkerTypes')]).optional(),
    countFrom: z.literal('chosenX').optional(),
    manaValueEqualsChosenX: z.literal(true).optional(),
    maxManaValueFromChosenX: z.literal(true).optional(),
    xTargets: z.literal(true).optional(),
    targetEnteredThisTurn: z.literal(true).optional(),
    targetHasAnyCounter: z.literal(true).optional(),
    matchingTypes: z.array(CardKindSchema).min(1).max(3).optional(),
    matchingSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    ifSubtypeGrantKeyword: z
      .strictObject({ subtype: z.string().regex(SUBTYPE_PATTERN), keyword: GrantableKeywordSchema })
      .optional(),
    alsoGrantKeyword: GrantableKeywordSchema.optional(),
    alsoDraw: z.int().min(1).max(5).optional(),
    returnOppGyToHandFirst: z.literal(true).optional(),
    libraryOp: z
      .enum([
        'drawCards',
        'drawPerDiscardedThisTurn',
        'drawPerNontokenEnteredThisTurn',
        'drawLoseLifeWinIfEmpty',
        'drawAndScry',
        'drawThenPutOnTop',
        'eachPlayerMayDrawAndGainLife',
        'lootWithBonus',
        'targetPlayerRevealsTop',
        'revealTopIfFilterDraw',
        'revealTopIfFilterHandOrGy',
        'revealTopIfFilterBfOrGy',
        'revealTopIfChosenSubtypeHandOrGy',
        'exileTopIfLandDebuffElsePump',
        'revealUntilNonlandPumpByMv',
        'revealUntilMatchingCastFree',
        'revealUntilMatchingBfAndSelfDamage',
        'lookTopCards',
        'lookTopReorderBySubtypeCount',
        'exileTopPlayable',
        'millTargetByDefenderCount',
        'millSelfIfLandUnblockable',
        'millAndPickToHand',
        'bottomToGyIfCreatureBf',
        'surveilRevealArtifactDrawOrCounters',
        'surveilOrDraw',
        'exileTopLandHandElseStudyCounter',
      ])
      .optional(),
    cardFilter: CardFilterSchema.optional(),
    bonusMode: z
      .enum([
        'instantOrSorceryDrain',
        'artifactUntapSelf',
        'nonbasicLandSkipDiscard',
        'nonlandDealMvDamage',
        'ifSuspectedDrawTwo',
      ])
      .optional(),
    searchFilter: CardFilterSchema.optional(),
    searchCardName: z.string().min(1).max(80).optional(),
    searchDestination: z
      .enum(['hand', 'battlefield', 'battlefieldTapped', 'battlefieldTappedIfOppMoreLandsElseHand'])
      .optional(),
    bounceOp: z
      .enum([
        'bounceTarget',
        'bounceSelfAndTarget',
        'putSelfOnTopOfLibrary',
        'putSelfThirdFromTop',
        'putTargetGyOnBottom',
        'shuffleSelfAndDraw',
        'shuffleSelfAndTarget',
      ])
      .optional(),
    reanimateOp: z
      .enum([
        'returnTargetGyToBf',
        'returnTargetGyToHand',
        'returnSelfFromGy',
        'putFromHandToBf',
        'putLandFromHandRepeatIfEight',
        'castTargetGyThisTurn',
        'castLinkedExileFree',
        'putTopGyCreatureOnTopOfLibrary',
        'nextSpellPayLifeInstead',
      ])
      .optional(),
    tapped: z.literal(true).optional(),
    tappedAndAttacking: z.literal(true).optional(),
    finalityCounter: z.literal(true).optional(),
    plusOneCounters: z.int().min(1).max(5).optional(),
    gainHaste: z.literal(true).optional(),
    sacrificeAtEndStep: z.literal(true).optional(),
    millTargetX: z.literal(true).optional(),
    skipNextTurn: z.literal(true).optional(),
    sacrificeCreatureAfter: z.literal(true).optional(),
    exileOp: z
      .enum([
        'exileSelfAndTarget',
        'exileAllMatching',
        'exileUpToXFromGy',
        'blinkSelf',
        'blinkSelfFaceDown',
        'blinkTargetEndStep',
        'blinkSacrificedEndStep',
        'destroyTarget',
        'destroySelfAndTarget',
        'destroyAllMatchingMvLeX',
        'oppLostLifeSacGreatestPower',
        'flipCoinDestroyOrSac',
        'gainControlIndefinite',
        'threatenTarget',
        'exchangeControlWithSelf',
        'attachEquipmentToCreature',
        'ventureIntoDungeon',
        'flipCoinPhaseOutOrSac',
      ])
      .optional(),
    filterColors: z.array(ColorSchema).min(1).max(5).optional(),
    cantRegenerate: z.literal(true).optional(),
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
      case 'tapOrUntap':
        return `${effect.tapOp === 'untap' ? 'Untap' : 'Tap'} affected permanent.`;
      case 'countersAction':
        return `Modify ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counters.`;
      case 'drawLootOrLibrary':
        return 'Draw or manipulate library cards.';
      case 'searchLibrary':
        return `Search your library for ${withArticle(effect.searchCardName ?? 'card')}, then shuffle.`;
      case 'bounceOrTuck':
        return 'Return affected permanent to hand or library.';
      case 'reanimateOrPutFromZone':
        return 'Return or play affected card from graveyard, hand, or exile.';
      case 'exileDestroyOrControl':
        return 'Exile, destroy, blink, attach, or change control of affected permanent.';
    }
  },
});

export const pareto36cAbilityActivatedFamily = [
  pareto36cActivatedBuffAndCombatDeclaration,
  pareto36cActivatedAnimateAndTransformDeclaration,
  pareto36cActivatedDamageLifeAndStackDeclaration,
  pareto36cActivatedZoneTapAndCountersDeclaration,
] as const;
