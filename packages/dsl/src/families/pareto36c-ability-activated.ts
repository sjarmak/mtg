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

function capitalizeFirst(text: string): string {
  return text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

function formatKeywordOrList(keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[]): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} or ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]!}`;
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
  render: (effect, ctx) => {
    const dur =
      effect.duration === 'whileSourceRemainsTapped'
        ? ' for as long as this creature remains tapped'
        : effect.duration === 'untilYourNextTurn'
          ? ' until your next turn'
          : effect.duration === 'indefinite'
            ? ''
            : ' until end of turn';
    const targetPhrase =
      effect.target !== undefined
        ? effect.excludeSourceTarget === true && !ctx.who(effect.target).startsWith('another ')
          ? `another ${ctx.who(effect.target)}`
          : ctx.who(effect.target)
        : 'target creature';
    const isPlural =
      effect.buffScope !== 'self' &&
      effect.buffScope !== 'target' &&
      effect.buffScope !== 'blockedCreatures' &&
      effect.buffScope !== 'unblockedCreatures';
    const subject = (() => {
      switch (effect.buffScope) {
        case 'self':
          return 'This creature';
        case 'target':
          return capitalizeFirst(targetPhrase);
        case 'selfAndUpToOneOtherTarget':
          return `This creature and ${targetPhrase}`;
        case 'allCreatures':
          return 'All creatures';
        case 'allOtherCreatures':
          return 'All other creatures';
        case 'controlledCreatures':
          return 'Creatures you control';
        case 'otherControlledCreatures':
          return 'Other creatures you control';
        case 'attackingCreatures':
          return 'Attacking creatures';
        case 'blockedCreatures':
          return 'Each blocked creature';
        case 'unblockedCreatures':
          return 'Each unblocked creature';
        case 'controlledWithKeyword':
          return `Creatures you control with ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.filterKeyword ?? 'flying']}`;
        case 'allWithAndWithoutKeyword':
          return `Creatures with ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.filterKeyword ?? 'flying']}`;
        case 'controlledOneOne':
          return '1/1 creatures you control';
        case 'controlledSameName':
          return `Creatures you control named ${ctx.cardName}`;
        case 'blockingSelfWithoutKeyword':
          return `Creatures blocking this creature without ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.filterKeyword ?? 'flying']}`;
        case 'controlledSubtype':
          return `${effect.subtype ?? 'Creature'} creatures you control`;
        case 'chosenSubtype':
          return 'Creatures of the chosen type';
      }
    })();
    const getVerb = isPlural ? 'get' : 'gets';
    const gainVerb = isPlural ? 'gain' : 'gains';
    const loseVerb = isPlural ? 'lose' : 'loses';
    const hasVerb = isPlural ? 'have' : 'has';
    const clauses: string[] = [];
    if (effect.tapTarget) clauses.push(`Tap ${targetPhrase}.`);
    if (effect.putPlusOneCounter !== undefined) {
      clauses.push(
        `Put ${effect.putPlusOneCounter === 1 ? 'a' : numberWord(effect.putPlusOneCounter)} +1/+1 counter${effect.putPlusOneCounter === 1 ? '' : 's'} on ${subject.toLowerCase()}.`,
      );
    }
    if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
      const scaleClause = (() => {
        switch (effect.scaleBy) {
          case 'enchantmentsYouControl':
            return ' for each enchantment you control';
          case 'subtypesYouControl':
            return ` for each ${effect.subtype ?? 'creature'} you control`;
          case 'snowPermanentsYouControl':
            return ' for each snow permanent you control';
          case 'cardsInHand':
            return ' for each card in your hand';
          case 'sourceToughness':
            return ", where X is this creature's toughness";
          case 'discardedCardManaValue':
            return ", where X is the discarded card's mana value";
          case 'revealedHandColorCount':
            return ` for each ${COLOR_WORDS[effect.revealHandColor ?? 'W']} card revealed this way`;
          case 'colorsAmongControlledSubtype':
            return ` for each color among ${effect.subtype ?? 'creature'}s you control`;
          default:
            return '';
        }
      })();
      clauses.push(
        `${subject} ${getVerb} ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)}${dur}${scaleClause}.`,
      );
    } else if (effect.scaleBy !== undefined) {
      const scaleMap: Record<NonNullable<typeof effect.scaleBy>, string> = {
        enchantmentsYouControl: 'the number of enchantments you control',
        subtypesYouControl: `the number of ${effect.subtype ?? 'creature'}s you control`,
        snowPermanentsYouControl: 'the number of snow permanents you control',
        cardsInHand: 'the number of cards in your hand',
        sourceToughness: "this creature's toughness",
        discardedCardManaValue: "the discarded card's mana value",
        revealedHandColorCount: `the number of ${COLOR_WORDS[effect.revealHandColor ?? 'W']} cards revealed this way`,
        colorsAmongControlledSubtype: `the number of colors among ${effect.subtype ?? 'creature'}s you control`,
      };
      clauses.push(`${subject} ${getVerb} +X/+X${dur}, where X is ${scaleMap[effect.scaleBy]}.`);
    }
    if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
      clauses.push(
        `${subject} ${hasVerb} base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)}${dur}.`,
      );
    }
    if (effect.keywords !== undefined && effect.keywords.length > 0) {
      clauses.push(`${subject} ${gainVerb} ${formatKeywordList(effect.keywords)}${dur}.`);
    }
    if (effect.loseKeywords !== undefined && effect.loseKeywords.length > 0) {
      const names = effect.loseKeywords.map((k) =>
        k === 'defender' ? 'defender' : GRANTABLE_KEYWORD_PRINT_NAMES[k],
      );
      clauses.push(`${subject} ${loseVerb} ${names.join(' and ')}${dur}.`);
    }
    if (effect.chooseOneKeyword !== undefined && effect.chooseOneKeyword.length > 0) {
      clauses.push(
        `${subject} ${gainVerb} your choice of ${formatKeywordOrList(effect.chooseOneKeyword)}${dur}.`,
      );
    }
    if (effect.grantPersist) clauses.push(`${subject} ${gainVerb} persist${dur}.`);
    if (effect.grantWither) clauses.push(`${subject} ${gainVerb} wither${dur}.`);
    if (effect.grantBanding) clauses.push(`${subject} ${gainVerb} banding${dur}.`);
    if (effect.grantToxic !== undefined) {
      clauses.push(`${subject} ${gainVerb} toxic ${String(effect.grantToxic)}${dur}.`);
    }
    if (effect.landwalk !== undefined) {
      clauses.push(`${subject} ${gainVerb} ${effect.landwalk.toLowerCase()}walk${dur}.`);
    }
    if (effect.protectionColors !== undefined && effect.protectionColors.length > 0) {
      clauses.push(
        `${subject} ${gainVerb} protection from ${effect.protectionColors.map((c) => COLOR_WORDS[c]).join(' and from ')}${dur}.`,
      );
    }
    if (effect.protectionFromTargetColors) {
      clauses.push(`This creature gains protection from each color of ${targetPhrase}${dur}.`);
    }
    if (effect.cantBlock) clauses.push(`${subject} can't block this turn.`);
    if (effect.cantBeBlocked) clauses.push(`${subject} can't be blocked this turn.`);
    if (effect.cantBeBlockedExceptByDefender) {
      clauses.push(`${subject} can't be blocked this turn except by creatures with defender.`);
    }
    if (effect.cantBeBlockedExceptBySubtype !== undefined) {
      clauses.push(
        `${subject} can't be blocked this turn except by ${effect.cantBeBlockedExceptBySubtype}s.`,
      );
    }
    if (effect.mustBlockSelf) clauses.push(`${subject} blocks this creature this turn if able.`);
    if (effect.cantBlockSelf) clauses.push(`${subject} can't block this creature this turn.`);
    if (effect.mustAttack) clauses.push(`${subject} attacks this turn if able.`);
    if (effect.goad) clauses.push(`Goad ${targetPhrase}.`);
    if (effect.becomesBlocked) clauses.push('Target unblocked attacking creature becomes blocked.');
    if (effect.skipNextUntapStep) {
      clauses.push(`${subject} doesn't untap during its controller's next untap step.`);
    }
    if (effect.delayedSacrificeSelfWhenTargetLeaves) {
      clauses.push('When that creature leaves the battlefield, sacrifice this creature.');
    }
    if (effect.opponentGainsLife !== undefined) {
      clauses.push(`Target opponent gains ${String(effect.opponentGainsLife)} life.`);
    }
    if (effect.opponentMayDraw) clauses.push('An opponent may draw a card.');
    if (effect.unlessAnyPlayerPaysGeneric !== undefined) {
      clauses.push(
        `Any player may pay {${String(effect.unlessAnyPlayerPaysGeneric)}} to ignore this effect.`,
      );
    }
    if (effect.grantQuotedAbility !== undefined) {
      switch (effect.grantQuotedAbility) {
        case 'doublePlusOneCounters':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "{2}{G}{U}: Double the number of +1/+1 counters on this creature."`,
          );
          break;
        case 'firebreathing':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "{R}: This creature gets +1/+0 until end of turn."`,
          );
          break;
        case 'combatDamageCreatureDestroyAtEndOfCombat':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "Whenever this creature deals combat damage to a creature, destroy that creature at end of combat."`,
          );
          break;
        case 'combatDamageCreatureDestroy':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "Whenever this creature deals combat damage to a creature, destroy that creature."`,
          );
          break;
        case 'damagedCreaturesCantRegenerate':
          clauses.push(
            `Until end of turn, creatures dealt damage by ${subject.toLowerCase()} this turn can't be regenerated.`,
          );
          break;
        case 'combatDamageSacrificeSelf':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "Whenever this creature deals combat damage to a player, sacrifice it."`,
          );
          break;
        case 'combatDamageHalfLife':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "Whenever this creature deals combat damage to a player, that player loses half their life, rounded up."`,
          );
          break;
        case 'cantLoseOpponentsCantWin':
          clauses.push("Until end of turn, you can't lose the game and your opponents can't win the game.");
          break;
        case 'whenPowerBecomes20Deal20':
          clauses.push(
            `Until end of turn, ${targetPhrase} gains "When this creature's power becomes 20 or greater, it deals 20 damage to each opponent."`,
          );
          break;
      }
    }
    return clauses.join(' ') || `${subject} ${getVerb} +0/+0${dur}.`;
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
  render: (effect, ctx) => {
    const dur =
      effect.duration === 'indefinite'
        ? ''
        : effect.duration === 'whileSourceRemainsTapped'
          ? ' for as long as this permanent remains tapped'
          : effect.duration === 'untilYourNextTurn'
            ? ' until your next turn'
            : ' until end of turn';
    const subject =
      effect.animateScope === 'targetPlayerLands'
        ? 'All lands target player controls'
        : effect.animateScope === 'controlledCreatures'
          ? 'Creatures you control'
          : effect.target !== undefined
            ? capitalizeFirst(ctx.who(effect.target))
            : 'This permanent';
    const plural =
      effect.animateScope === 'targetPlayerLands' || effect.animateScope === 'controlledCreatures';
    const colors =
      effect.colors !== undefined && effect.colors.length > 0
        ? `${effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')} `
        : '';
    const subtypes =
      effect.subtypes !== undefined && effect.subtypes.length > 0 ? `${effect.subtypes.join(' ')} ` : '';
    const kw =
      effect.keywords !== undefined && effect.keywords.length > 0
        ? ` with ${formatKeywordList(effect.keywords)}`
        : '';
    switch (effect.mode) {
      case 'animatePermanent': {
        const pt = `${String(effect.basePower ?? 1)}/${String(effect.baseToughness ?? 1)}`;
        const untap = effect.untapFirst === true ? `Untap ${subject.toLowerCase()}. ` : '';
        const stillLand =
          effect.stillLand === true ? (plural ? " They're still lands." : " It's still a land.") : '';
        return `${untap}${subject} ${plural ? 'become' : 'becomes'} ${plural ? '' : 'a '}${pt} ${colors}${subtypes}creature${plural ? 's' : ''}${kw}${dur}.${stillLand}`;
      }
      case 'evolveSelf': {
        const cond =
          effect.ifSelfSubtype !== undefined
            ? `If this creature is ${withArticle(effect.ifSelfSubtype)}, it`
            : 'This creature';
        const pt =
          effect.basePower !== undefined && effect.baseToughness !== undefined
            ? ` with base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)}`
            : '';
        return `${cond} becomes ${withArticle(`${colors}${subtypes}creature`.trim())}${pt}${kw}.`;
      }
      case 'setBasePtDynamic': {
        const scaleText: Record<NonNullable<typeof effect.scaleBy>, string> = {
          discardedCardManaValue: "the discarded card's mana value",
          targetManaValue: "that permanent's mana value",
          subtypesYouControl: `the number of ${effect.subtypes?.[0] ?? 'creature'}s you control`,
          targetPower: "target creature's power",
          targetPowerPlusOne: "target creature's power plus 1",
          swornDefender: "the blocking or blocked creature's power and toughness",
        };
        const basis = effect.scaleBy !== undefined ? scaleText[effect.scaleBy] : 'X';
        return `${subject} has base power and toughness equal to ${basis}${dur}.`;
      }
      case 'changeColorOrType': {
        if (effect.allCreatureTypes === true) {
          return `${subject} ${plural ? 'gain' : 'gains'} all creature types${dur}.`;
        }
        if (effect.basicLandTypes !== undefined && effect.basicLandTypes.length > 0) {
          const inAdd = effect.inAddition === true ? ' in addition to its other types' : '';
          return `${subject} becomes ${withArticle(effect.basicLandTypes.join(' '))}${inAdd}${dur}.`;
        }
        if (effect.colorChangeKind === 'allColors') {
          return `${subject} becomes all colors${dur}.`;
        }
        if (effect.colorChangeKind === 'colorless') {
          return `${subject} becomes colorless${dur}.`;
        }
        if (effect.colorChangeKind === 'chosenColorWithHexproof') {
          return `${subject} becomes the color of your choice and gains hexproof${dur}.`;
        }
        if (effect.colorChangeKind === 'chosenColor') {
          return `${subject} becomes the color of your choice${dur}.`;
        }
        if (effect.colorChangeKind === 'chosenCreatureType') {
          return `${subject} becomes the creature type of your choice${dur}.`;
        }
        if (effect.colors !== undefined && effect.colors.length > 0) {
          return `${subject} becomes ${effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')}${dur}.`;
        }
        if (effect.addCardTypes !== undefined && effect.addCardTypes.length > 0) {
          const inAdd = effect.inAddition === true ? ' in addition to its other types' : '';
          return `${subject} becomes ${withArticle(effect.addCardTypes.join(' '))}${inAdd}${dur}.`;
        }
        return `${subject} becomes ${withArticle(`${subtypes}creature`.trim())}${dur}.`;
      }
      case 'becomeCopy': {
        const what =
          effect.copySource === 'sacrificed'
            ? 'the sacrificed creature'
            : effect.copySource === 'targetGraveyardCard'
              ? effect.target !== undefined
                ? ctx.who(effect.target)
                : 'target creature card in a graveyard'
              : effect.copySource === 'linkedExileMvX'
                ? 'a card exiled with this permanent with mana value X'
                : effect.target !== undefined
                  ? ctx.who(effect.target)
                  : 'target creature';
        const except = effect.exceptName !== undefined ? `, except its name is ${effect.exceptName}` : '';
        return `This permanent becomes a copy of ${what}${except}${dur}.`;
      }
      case 'turnFaceOrTransform': {
        switch (effect.transformKind) {
          case 'turnOtherFace':
            return 'Turn this permanent face down.';
          case 'revealFaceDownMayTurnUp':
            return 'Reveal target face-down creature. You may turn it face up.';
          case 'turnFaceUpSacrificeEndStep':
            return 'Turn target face-down creature face up. Sacrifice it at the beginning of the next end step.';
          case 'transformTargetAndDoubleCounters':
            return `Transform ${effect.target !== undefined ? ctx.who(effect.target) : 'target permanent'}, then double the number of counters on it.`;
          case 'millThenTransformIfColorlessCreatureInGy':
            return `Mill ${numberWord(effect.millCount ?? 2)} cards. If there is a colorless creature card in your graveyard, transform this permanent.`;
          case 'indestructibleTapThenTransformIfFourCreaturesInGy':
            return 'This creature gains indestructible until end of turn. Tap it. If there are four or more creature cards in your graveyard, transform it.';
          case 'ritualCounterDrawMillTransform':
            return 'Put a +1/+1 counter on this creature, draw a card, and mill a card, then transform it.';
          default:
            return `Transform ${effect.target !== undefined ? ctx.who(effect.target) : 'this permanent'}.`;
        }
      }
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
  render: (effect, ctx) => {
    const targetPhrase = effect.target !== undefined ? ctx.who(effect.target) : 'any target';
    const amtText =
      effect.countFrom === 'chosenX' || effect.amountSource !== undefined ? 'X' : String(effect.amount ?? 1);
    switch (effect.mode) {
      case 'dealDamage': {
        const dest =
          effect.damageScope === 'eachCreatureAndPlayer'
            ? 'each creature and each player'
            : effect.damageScope === 'eachCreatureWithoutFlying'
              ? 'each creature without flying'
              : effect.damageScope === 'eachOpponent'
                ? 'each opponent'
                : targetPhrase;
        const whereClause = (() => {
          switch (effect.amountSource) {
            case 'removedCounters':
              return ', where X is the number of counters removed this way';
            case 'sourcePower':
              return ", where X is this creature's power";
            case 'sacrificedPower':
              return ", where X is the sacrificed creature's power";
            case 'sacrificedHalfPower':
              return ", where X is half the sacrificed creature's power, rounded down";
            case 'sacrificedManaValue':
              return ", where X is the sacrificed permanent's mana value";
            case 'discardedManaValue':
              return ", where X is the discarded card's mana value";
            case 'subtypesYouControl':
              return `, where X is the number of ${effect.subtype ?? 'creature'}s you control`;
            case 'untappedSubtypeYouControl':
              return `, where X is the number of untapped ${effect.subtype ?? 'creature'}s you control`;
            case 'revealedHandColorCount':
              return `, where X is the number of ${COLOR_WORDS[effect.revealHandColor ?? 'R']} cards revealed this way`;
            case 'battlefieldSubtypeCount':
              return `, where X is the number of ${effect.subtype ?? 'creature'}s on the battlefield`;
            case 'playerControlledSubtypeCount':
              return `, where X is the number of ${effect.subtype ?? 'creature'}s that player controls`;
            case 'sourceChargeCounters':
              return ', where X is the number of charge counters on this permanent';
            default:
              return '';
          }
        })();
        const tapPrefix = effect.tapTargetFirst === true ? `Tap ${targetPhrase}. ` : '';
        const noRegen = effect.cantRegenerate === true ? " It can't be regenerated." : '';
        const life = effect.gainLifeEqual === true ? ' You gain that much life.' : '';
        return `${tapPrefix}This permanent deals ${amtText} damage to ${dest}${whereClause}.${noRegen}${life}`;
      }
      case 'lifeDelta': {
        const sub = effect.subtype ?? 'creature';
        switch (effect.lifeMode) {
          case 'eachPlayerLosesPerControlledSubtype':
            return `Each player loses 1 life for each ${sub} they control.`;
          case 'eachPlayerLosesPerBattlefieldSubtype':
            return `Each player loses 1 life for each ${sub} on the battlefield.`;
          case 'targetLosesAndMillsPerControlledSubtype':
            return `${capitalizeFirst(targetPhrase)} loses X life and mills X cards, where X is the number of ${sub}s you control.`;
          case 'eachOpponentLosesYouGainTotal':
            return `Each opponent loses ${amtText} life. You gain life equal to the life lost this way.`;
          case 'targetLosesAndYouGainDynamic':
            return `${capitalizeFirst(targetPhrase)} loses ${amtText} life and you gain ${amtText} life.`;
          case 'gainLifePerRevealedColor':
            return `You gain 1 life for each ${COLOR_WORDS[effect.revealHandColor ?? 'W']} card revealed this way.`;
          case 'targetLosesLifeIfLegendaryAmass':
            return `${capitalizeFirst(targetPhrase)} loses ${amtText} life. If you control a legendary creature, amass Orcs ${amtText}.`;
          case 'drawXGainXAndCounters':
            return 'Draw X cards, you gain X life, and put X +1/+1 counters on this creature.';
          case 'gainLifeFixed':
          default:
            return `You gain ${amtText} life.`;
        }
      }
      case 'preventOrRedirectDamage': {
        switch (effect.preventMode) {
          case 'preventAllToTarget':
            return `Prevent all damage that would be dealt to ${targetPhrase} this turn.`;
          case 'preventNextToSelf':
            return `Prevent the next ${amtText} damage that would be dealt to this creature this turn.`;
          case 'preventNextFromChosenSource':
            return `Prevent the next ${amtText} damage that a source of your choice would deal to you this turn.`;
          case 'preventAllCombatIfSharesColor':
            return 'Prevent all combat damage that would be dealt this turn by creatures that share a color with this creature.';
          case 'redirectNextFromSelfToTarget':
            return `The next ${amtText} damage that would be dealt to this creature this turn is dealt to ${targetPhrase} instead.`;
          case 'redirectAllToSelf':
            return `All damage that would be dealt to ${targetPhrase} this turn is dealt to this creature instead.`;
          case 'redirectCombatUnblockedToSelf':
            return 'All combat damage that would be dealt to you by unblocked creatures this turn is dealt to this creature instead.';
          default:
            return `Prevent the next ${amtText} damage that would be dealt to ${targetPhrase} this turn.`;
        }
      }
      case 'stackAction': {
        const spellNoun = (() => {
          switch (effect.spellFilter) {
            case 'noncreature':
              return 'noncreature spell';
            case 'black':
              return 'black spell';
            case 'instantOrSorcery':
              return 'instant or sorcery spell';
            case 'artifact':
              return 'artifact spell';
            case 'uncast':
              return 'spell if no mana was spent to cast it';
            default:
              return 'spell';
          }
        })();
        const draw = effect.controllerDraws === true ? ' Draw a card.' : '';
        switch (effect.stackMode) {
          case 'targetSpellCantBeCountered':
            return `Target ${spellNoun} can't be countered.${draw}`;
          case 'counterSpell':
            return `Counter target ${spellNoun}.${draw}`;
          case 'counterSpellUnlessPays': {
            const fee =
              effect.unlessPaysLife !== undefined
                ? `${String(effect.unlessPaysLife)} life`
                : effect.unlessPaysGeneric === 'chosenX'
                  ? '{X}'
                  : typeof effect.unlessPaysGeneric === 'number'
                    ? `{${String(effect.unlessPaysGeneric)}}`
                    : '{1}';
            return `Counter target ${spellNoun} unless its controller pays ${fee}.${draw}`;
          }
          case 'counterSpellOrAbility':
            return `Counter target spell or ability.${draw}`;
          case 'changeSpellTarget':
            return `Change the target of target ${spellNoun} with a single target.${draw}`;
          case 'copySpell':
            return `Copy target ${spellNoun} you control. You may choose new targets for the copy.${draw}`;
          case 'copyAbility':
            return `Copy target activated or triggered ability. You may choose new targets for the copy.${draw}`;
          case 'delayedCopyNext':
            return `When you next cast an instant or sorcery spell this turn, copy it. You may choose new targets for the copy.${draw}`;
          default:
            return `Counter target ${spellNoun}.${draw}`;
        }
      }
      case 'addActivatedMana': {
        const countWord =
          typeof effect.manaCount === 'number'
            ? numberWord(effect.manaCount)
            : effect.manaCount === 'removedCountersPlusOne'
              ? 'X'
              : effect.manaCount === 'sacrificedManaValue'
                ? 'X'
                : 'two';
        const prefix = effect.choosePlayerAddsMana === true ? 'Choose a player. That player adds ' : 'Add ';
        if (effect.manaKind === 'colorless') {
          const syms = typeof effect.manaCount === 'number' ? '{C}'.repeat(effect.manaCount) : '{C}';
          return `${prefix}${syms}.`;
        }
        if (effect.manaKind === 'anyOneColor') {
          return `${prefix}${countWord} mana of any one color.`;
        }
        if (effect.manaKind === 'anyCombination') {
          return `${prefix}${countWord} mana in any combination of colors.`;
        }
        if (effect.manaKind === 'fixed' && effect.manaColors !== undefined && effect.manaColors.length > 0) {
          const syms = effect.manaColors.map((c) => `{${c}}`).join('');
          return `${prefix}${syms}.`;
        }
        return `${prefix}${countWord} mana of any color.`;
      }
      case 'fightCreatures':
        return effect.fightMode === 'twoTargets'
          ? 'Target creature fights another target creature.'
          : `This creature fights ${targetPhrase}.${effect.returnTransformedIfSourceDies === true ? ' When this creature dies this turn, return it to the battlefield transformed under your control.' : ''}`;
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
  render: (effect, ctx) => {
    const rawTargetText = effect.target !== undefined ? ctx.who(effect.target) : 'target permanent';
    const targetText =
      effect.excludeSourceTarget === true && !rawTargetText.startsWith('another ')
        ? `another ${rawTargetText}`
        : rawTargetText;
    const counterName = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
    const cntNum = typeof effect.count === 'number' ? effect.count : undefined;
    const counterPhrase =
      effect.count === 'chosenX'
        ? `X ${counterName} counters`
        : effect.count === 'planeswalkerTypes'
          ? `${counterName} counters equal to the number of planeswalkers you control`
          : cntNum === undefined || cntNum === 1
            ? `${withArticle(counterName)} counter`
            : `${numberWord(cntNum)} ${counterName} counters`;

    switch (effect.mode) {
      case 'tapOrUntap': {
        if (effect.massTapFilter === 'withoutFlying') return 'Tap all creatures without flying.';
        if (effect.massTapFilter === 'maxToughness') {
          return `Tap all creatures with toughness ${String(effect.maxToughness ?? 2)} or less.`;
        }
        const verb =
          effect.tapOp === 'untap'
            ? 'Untap'
            : effect.tapOp === 'mayTapOrUntap'
              ? 'You may tap or untap'
              : 'Tap';
        const what =
          effect.xTargets === true ? `X ${targetText}${targetText.endsWith('s') ? '' : 's'}` : targetText;
        const stun =
          effect.stunCounterOnBoth === true
            ? ' You may put a stun counter on it. If you do, put a stun counter on this creature.'
            : '';
        const freeze =
          effect.freezeWhileSourceTapped === true
            ? " That creature doesn't untap during its controller's untap step for as long as this creature remains tapped."
            : '';
        return `${verb} ${what}.${stun}${freeze}`;
      }
      case 'countersAction': {
        const kw =
          effect.alsoGrantKeyword !== undefined
            ? ` It gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.alsoGrantKeyword]} until end of turn.`
            : '';
        const draw =
          effect.alsoDraw !== undefined
            ? ` Draw ${effect.alsoDraw === 1 ? 'a card' : `${numberWord(effect.alsoDraw)} cards`}.`
            : '';
        switch (effect.counterOp) {
          case 'putOnSelf':
            return `Put ${counterPhrase} on this permanent.${kw}${draw}`;
          case 'putOnSelfAndTarget':
            return `Put ${counterPhrase} on this creature and ${targetText}.${kw}${draw}`;
          case 'putOnEachControlledMatching': {
            const noun =
              effect.matchingSubtypes !== undefined && effect.matchingSubtypes.length > 0
                ? `${effect.matchingSubtypes.join(' or ')} creature`
                : effect.matchingTypes !== undefined && effect.matchingTypes.length > 0
                  ? effect.matchingTypes.join(' or ')
                  : 'creature';
            return `Put ${counterPhrase} on each ${noun} you control.${kw}${draw}`;
          }
          case 'putOnEachWithPlusOne':
            return `Put ${counterPhrase} on each creature you control with a +1/+1 counter on it.${kw}${draw}`;
          case 'putOnEachEnteredThisTurn':
            return `Put ${counterPhrase} on each creature that entered this turn.${kw}${draw}`;
          case 'putOnEachTokenAndTrample':
            return `Put ${counterPhrase} on each creature token you control. They gain trample until end of turn.${draw}`;
          case 'putOnEachOtherControlled':
            return `Put ${counterPhrase} on each other creature you control.${kw}${draw}`;
          case 'removeAllAndPutX':
            return `Remove all ${counterName} counters from this creature and put X ${counterName} counters on it.`;
          case 'moveOneBetweenTargets':
            return `Move a ${counterName} counter from target creature onto another target creature.`;
          case 'moveUniqueKindsToSelf':
            return 'Move a counter of each kind not on this permanent from another target permanent you control onto this permanent.';
          case 'adapt':
            return `Adapt ${String(cntNum ?? 1)}.`;
          case 'proliferate':
            return 'Proliferate.';
          case 'suspectOrCounter':
            return `Put ${counterPhrase} on ${targetText}, or suspect it.`;
          case 'untilEotCreaturesEnterWithCounter':
            return `Until end of turn, each creature you control enters with an additional ${counterName} counter on it.`;
          case 'addOrRemoveTimeCounter':
            return 'Put a time counter on target suspended card or remove a time counter from it.';
          case 'putOnTarget':
          default:
            return `Put ${counterPhrase} on ${targetText}.${kw}${draw}`;
        }
      }
      case 'drawLootOrLibrary': {
        const n = cntNum ?? 1;
        const cardsWord = n === 1 ? 'a card' : `${numberWord(n)} cards`;
        const filterText = effect.cardFilter !== undefined ? ctx.cardFilterPhrase(effect.cardFilter) : 'card';
        switch (effect.libraryOp) {
          case 'drawPerDiscardedThisTurn':
            return 'Draw a card for each card you discarded this turn.';
          case 'drawPerNontokenEnteredThisTurn':
            return 'Draw a card for each nontoken creature that entered under your control this turn.';
          case 'drawLoseLifeWinIfEmpty':
            return 'Draw a card and you lose 1 life. If your library has no cards in it, you win the game.';
          case 'drawAndScry':
            return `Draw ${cardsWord}, then scry ${String(n)}.`;
          case 'drawThenPutOnTop':
            return `Draw ${cardsWord}, then put a card from your hand on top of your library.`;
          case 'eachPlayerMayDrawAndGainLife':
            return 'Each player may draw a card and gain 1 life.';
          case 'lootWithBonus':
            return `Draw ${cardsWord}, then discard ${cardsWord}.`;
          case 'targetPlayerRevealsTop':
            return `${capitalizeFirst(targetText)} reveals the top card of their library.`;
          case 'revealTopIfFilterDraw':
            return `Reveal the top card of your library. If it's ${withArticle(filterText)}, draw a card.`;
          case 'revealTopIfFilterHandOrGy':
            return `Reveal the top card of your library. If it's ${withArticle(filterText)}, put it into your hand. Otherwise, put it into your graveyard.`;
          case 'revealTopIfFilterBfOrGy':
            return `Reveal the top card of your library. If it's ${withArticle(filterText)}, put it onto the battlefield. Otherwise, put it into your graveyard.`;
          case 'revealTopIfChosenSubtypeHandOrGy':
            return 'Reveal the top card of your library. If it shares a creature type with the chosen type, put it into your hand. Otherwise, put it into your graveyard.';
          case 'exileTopIfLandDebuffElsePump':
            return 'Exile the top card of your library. If it is a land card, this creature gets -1/-1 until end of turn. Otherwise, it gets +1/+1 until end of turn.';
          case 'revealUntilNonlandPumpByMv':
            return 'Reveal cards from the top of your library until you reveal a nonland card. This creature gets +X/+0 until end of turn, where X is its mana value.';
          case 'revealUntilMatchingCastFree':
            return `Reveal cards from the top of your library until you reveal ${withArticle(filterText)}. You may cast it without paying its mana cost.`;
          case 'revealUntilMatchingBfAndSelfDamage':
            return `Reveal cards from the top of your library until you reveal ${withArticle(filterText)}. Put it onto the battlefield and you lose life equal to its mana value.`;
          case 'lookTopCards':
            return `Look at the top ${numberWord(n)} cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.`;
          case 'lookTopReorderBySubtypeCount':
            return 'Look at the top X cards of your library, where X is the number of matching creatures you control, then put them back in any order.';
          case 'exileTopPlayable':
            return `Exile the top ${n === 1 ? 'card' : `${numberWord(n)} cards`} of your library. You may play ${n === 1 ? 'that card' : 'those cards'} this turn.`;
          case 'millTargetByDefenderCount':
            return `${capitalizeFirst(targetText)} mills X cards, where X is the number of creatures you control with defender.`;
          case 'millSelfIfLandUnblockable':
            return "Mill a card. If a land card is milled this way, this creature can't be blocked this turn.";
          case 'millAndPickToHand':
            return `Mill ${cardsWord}, then return a card milled this way to your hand.`;
          case 'bottomToGyIfCreatureBf':
            return 'Put the bottom card of your library into your graveyard. If it is a creature card, put it onto the battlefield.';
          case 'surveilRevealArtifactDrawOrCounters':
            return 'Surveil 1. If an artifact card was put into your graveyard this way, draw a card; otherwise put a +1/+1 counter on this creature.';
          case 'surveilOrDraw':
            return `Surveil ${String(n)}, then draw a card.`;
          case 'exileTopLandHandElseStudyCounter':
            return 'Exile the top card of your library. If it is a land card, put it into your hand. Otherwise, put a study counter on this permanent.';
          case 'drawCards':
          default:
            return `Draw ${cardsWord}.`;
        }
      }
      case 'searchLibrary': {
        const what =
          effect.searchCardName !== undefined
            ? `a card named ${effect.searchCardName}`
            : effect.searchFilter !== undefined
              ? withArticle(ctx.cardFilterPhrase(effect.searchFilter))
              : 'a card';
        const dest =
          effect.searchDestination === 'battlefield'
            ? 'put it onto the battlefield'
            : effect.searchDestination === 'battlefieldTapped'
              ? 'put it onto the battlefield tapped'
              : effect.searchDestination === 'battlefieldTappedIfOppMoreLandsElseHand'
                ? 'reveal it and put it into your hand, or onto the battlefield tapped if an opponent controls more lands than you'
                : 'reveal it and put it into your hand';
        return `Search your library for ${what}, ${dest}, then shuffle.`;
      }
      case 'bounceOrTuck': {
        switch (effect.bounceOp) {
          case 'bounceSelfAndTarget':
            return `Return this permanent and ${targetText} to their owners' hands.`;
          case 'putSelfOnTopOfLibrary':
            return "Put this permanent on top of its owner's library.";
          case 'putSelfThirdFromTop':
            return "Put this permanent into its owner's library third from the top.";
          case 'putTargetGyOnBottom':
            return `Put ${targetText} on the bottom of its owner's library.`;
          case 'shuffleSelfAndDraw':
            return "Shuffle this permanent into its owner's library, then draw a card.";
          case 'shuffleSelfAndTarget':
            return `Shuffle this permanent and ${targetText} into their owners' libraries.`;
          case 'bounceTarget':
          default:
            return `Return ${targetText} to its owner's hand.`;
        }
      }
      case 'reanimateOrPutFromZone': {
        const tappedClause =
          effect.tappedAndAttacking === true
            ? ' tapped and attacking'
            : effect.tapped === true
              ? ' tapped'
              : '';
        const hasteClause = effect.gainHaste === true ? ' It gains haste until end of turn.' : '';
        const sacClause =
          effect.sacrificeAtEndStep === true ? ' Sacrifice it at the beginning of the next end step.' : '';
        switch (effect.reanimateOp) {
          case 'returnTargetGyToHand':
            return `Return ${targetText} to your hand.`;
          case 'returnSelfFromGy':
            return `Return this card from your graveyard to the battlefield${tappedClause}.${hasteClause}`;
          case 'putFromHandToBf':
            return `You may put a card from your hand onto the battlefield${tappedClause}.${hasteClause}${sacClause}`;
          case 'putLandFromHandRepeatIfEight':
            return 'You may put a land card from your hand onto the battlefield. If you control eight or more lands, you may repeat this process.';
          case 'castTargetGyThisTurn':
            return `You may cast ${targetText} this turn.`;
          case 'castLinkedExileFree':
            return `You may cast a spell${effect.manaValueEqualsChosenX === true ? ' with mana value X' : ''} from among cards exiled with ${ctx.cardName} without paying its mana cost.`;
          case 'putTopGyCreatureOnTopOfLibrary':
            return 'Put the top creature card of your graveyard on top of your library.';
          case 'nextSpellPayLifeInstead':
            return "You may pay life equal to the next spell's mana value rather than pay its mana cost this turn.";
          case 'returnTargetGyToBf':
          default:
            return `Return ${targetText} to the battlefield${tappedClause}.${hasteClause}${sacClause}`;
        }
      }
      case 'exileDestroyOrControl': {
        const noRegen = effect.cantRegenerate === true ? " It can't be regenerated." : '';
        switch (effect.exileOp) {
          case 'exileSelfAndTarget':
            return `Exile this permanent and ${targetText}.`;
          case 'exileAllMatching':
            return 'Exile all matching permanents.';
          case 'exileUpToXFromGy':
            return 'Exile up to X target cards from graveyards.';
          case 'blinkSelf':
            return "Exile this permanent, then return it to the battlefield under its owner's control.";
          case 'blinkSelfFaceDown':
            return "Exile this permanent, then return it to the battlefield face down under its owner's control.";
          case 'blinkTargetEndStep':
            return `Exile ${targetText}. Return it to the battlefield under its owner's control at the beginning of the next end step.`;
          case 'blinkSacrificedEndStep':
            return "Exile the sacrificed permanent. Return it to the battlefield under its owner's control at the beginning of the next end step.";
          case 'destroyTarget':
            return `Destroy ${targetText}.${noRegen}`;
          case 'destroySelfAndTarget':
            return `Destroy this permanent and ${targetText}.${noRegen}`;
          case 'destroyAllMatchingMvLeX':
            return 'Destroy all nonland permanents with mana value X or less.';
          case 'oppLostLifeSacGreatestPower':
            return 'Each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control.';
          case 'flipCoinDestroyOrSac':
            return `Flip a coin. If you win the flip, destroy ${targetText}. If you lose the flip, sacrifice this permanent.`;
          case 'gainControlIndefinite':
            return `Gain control of ${targetText}.`;
          case 'threatenTarget':
            return `Gain control of ${targetText} until end of turn. Untap it. It gains haste until end of turn.`;
          case 'exchangeControlWithSelf':
            return `Exchange control of this permanent and ${targetText}.`;
          case 'attachEquipmentToCreature':
            return 'Attach target Equipment you control to target creature you control.';
          case 'ventureIntoDungeon':
            return 'Venture into the dungeon.';
          case 'flipCoinPhaseOutOrSac':
            return 'Flip a coin. If you win the flip, this creature phases out. If you lose the flip, sacrifice this creature.';
          default:
            return `Exile ${targetText}.`;
        }
      }
    }
  },
});

export const pareto36cAbilityActivatedFamily = [
  pareto36cActivatedBuffAndCombatDeclaration,
  pareto36cActivatedAnimateAndTransformDeclaration,
  pareto36cActivatedDamageLifeAndStackDeclaration,
  pareto36cActivatedZoneTapAndCountersDeclaration,
] as const;
