/**
 * Pareto 43D — Parameterized CR-faithful DSL effect families targeting
 * high-yield `token.create` and `ability.activated` clusters (disjoint from
 * `trigger.event`, `dgm`, `legacy-cube`, `draconic-domination`, and
 * `dance-of-the-elements`):
 *
 * 1. `pareto43dCounterActivation` — CR 122 / 602 counter-powered and
 *    counter-manipulation activations (Baku ki-counter X-removal cycle,
 *    Ikoria keyword-counter Mentor cycle, remove-all / remove-N / remove-X
 *    counter payoffs, counter doubling, proliferation scaling, self-evolution,
 *    and Jeweled Amulet noted-mana storage).
 * 2. `pareto43dSacrificeAndScaledActivation` — CR 602 / 608 sacrifice-scaled
 *    (power, toughness, mana value, X tokens/Foods) and dynamic-resource-scaled
 *    activated abilities (life total, subtype count, token count, hand reveal,
 *    flying-filtered X-damage, and Bolas's Citadel / Demon of Fate's Design).
 * 3. `pareto43dPermanentAndCombatActivation` — CR 602 / 613 / 701 control,
 *    protection, animation, graveyard/hand/command-zone movement, ability
 *    copying, and opponent-activatable abilities (Zedruu, Derevi, Xantcha,
 *    Kogla, Neurok Transmuter, Zur, Katsumasa, Dralnu, Patron cycle, etc.).
 * 4. `pareto43dTokenAndSagaAction` — CR 111 / 714 / 301.5 parameterized token
 *    creation and token copying, Read Ahead Saga chapters (including Love Song
 *    of Night and Day), Plan enchantments, token-creating Equipment, and modal /
 *    X / Madness / Prowl / Entwine token spells.
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  BASIC_LAND_TYPES,
  COLOR_WORDS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO43D_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
] as const;

export const Pareto43dCounterNameSchema = z.enum([
  '+1/+1',
  '-1/-1',
  'ki',
  'pain',
  'loot',
  'winch',
  'book',
  'javelin',
  'devotion',
  'elixir',
  'oil',
  'film',
  'charge',
  'cube',
  'dream',
  'prey',
  'ice',
  'trap',
  'unlock',
  'slime',
  'quest',
  'plan',
  'flying',
  'menace',
  'vigilance',
  'lifelink',
  'trample',
  'deathtouch',
  'indestructible',
  'finality',
  'stun',
  'experience',
]);

export type Pareto43dCounterName = z.infer<typeof Pareto43dCounterNameSchema>;

export const Pareto43dTokenDescSchema = z.strictObject({
  name: z.string().min(1).max(48),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(4),
  keywords: z.array(KeywordSchema).max(6).default([]),
  artifact: z.boolean().optional(),
  legendary: z.boolean().optional(),
  defender: z.boolean().optional(),
  protectionFromRed: z.boolean().optional(),
  cantAttackOrBlockAlone: z.boolean().optional(),
  tapped: z.boolean().optional(),
  tappedAndAttacking: z.boolean().optional(),
  predefined: z.enum(['Treasure', 'Food', 'Clue', 'Blood', 'Junk', 'Walker']).optional(),
});

export type Pareto43dTokenDesc = z.infer<typeof Pareto43dTokenDescSchema>;

function shortCommaName(cardName: string): string {
  const comma = cardName.indexOf(',');
  return comma > 0 ? cardName.slice(0, comma) : cardName;
}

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

function renderKeywords(keywords: readonly z.infer<typeof KeywordSchema>[]): string {
  const names = keywords.map((k) => KEYWORD_PRINT_NAMES[k]);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

function renderTokenPhrase(token: Pareto43dTokenDesc, count: number | 'X'): string {
  if (token.predefined !== undefined) {
    const tappedPrefix = token.tapped === true ? 'tapped ' : '';
    if (count === 'X') return `X ${tappedPrefix}${token.predefined} tokens`;
    if (count === 1) return `${withArticle(`${tappedPrefix}${token.predefined}`)} token`;
    return `${numberWord(count)} ${tappedPrefix}${token.predefined} tokens`;
  }
  const colorStr = renderColors(token.colors);
  const subtypesStr = token.subtypes.join(' ');
  const typeNoun = token.artifact === true ? 'artifact creature' : 'creature';
  const tappedPrefix =
    token.tappedAndAttacking === true ? 'tapped and attacking ' : token.tapped === true ? 'tapped ' : '';
  const extras: string[] = [];
  if (token.defender === true) extras.push('defender');
  for (const kw of token.keywords) extras.push(KEYWORD_PRINT_NAMES[kw]);
  if (token.protectionFromRed === true) extras.push('protection from red');
  if (token.cantAttackOrBlockAlone === true) extras.push('"This token can\'t attack or block alone."');
  const withPart =
    extras.length === 0
      ? ''
      : extras.length === 1
        ? ` with ${extras[0]!}`
        : ` with ${extras.slice(0, -1).join(', ')} and ${extras[extras.length - 1]!}`;
  const namedPart =
    token.name !== token.subtypes.join(' ') && token.name !== token.subtypes[0] ? ` named ${token.name}` : '';
  const body =
    token.colors.length === 5
      ? `${tappedPrefix}${token.power}/${token.toughness} ${subtypesStr} ${typeNoun} token${count === 1 ? '' : 's'} that ${count === 1 ? 'is' : 'are'} all colors${withPart}${namedPart}`
      : `${tappedPrefix}${token.power}/${token.toughness} ${colorStr} ${subtypesStr} ${typeNoun} token${count === 1 ? '' : 's'}${withPart}${namedPart}`;
  if (count === 'X') return `X ${body}`;
  if (count === 1)
    return `${token.legendary === true ? `${token.name}, a legendary ` : `${withArticle(body).slice(0, withArticle(body).indexOf(' '))} `}${body}`;
  return `${numberWord(count)} ${body}`;
}

export const pareto43dTokenActivatedFamily = [
  // -------------------------------------------------------------------------
  // 1. Parameterized Counter-Powered & Counter-Manipulation Activations
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43dCounterActivation'),
      action: z.enum([
        'removeXBounceMvLeX',
        'removeXShrinkTarget',
        'removeXPumpSelfPerCounter',
        'removeXTapCreatures',
        'removeXAddManaAnyOneColor',
        'removeXPutFromHandMvX',
        'removeXScry',
        'removeAllDealDamageEqual',
        'removeAllGainLifePerCounter',
        'removeFixedDrawCards',
        'removeFixedAddColorless',
        'removeFixedCreateToken',
        'removeFixedDealDamage',
        'removeFixedGainLife',
        'removeFixedTapTarget',
        'removeFixedCopyAbility',
        'removeFixedRegenerateTarget',
        'removeFixedGrantIndestructibleAndCounters',
        'removeFixedPutCounterAndHexproof',
        'removeFixedPumpSelf',
        'removeFixedGrantSelfKeywords',
        'removeFixedDestroyArtifactOrEnchantment',
        'removeFixedMillAndReanimateMvLe',
        'removeFixedPutIndestructibleCounterSelf',
        'putCounterOnSelf',
        'putCounterAndFreeCastHandMvEqual',
        'putKeywordCounterOnTargetNonHuman',
        'putPlusOneOnEachWithKeyword',
        'putPreyCounterFromHand',
        'tapAndPutIceCounter',
        'putCounterOnTargetNonlegendary',
        'doublePlusOneCountersThisTurn',
        'doubleEachCounterOnTargets',
        'proliferateForNontokenEnteredThisTurn',
        'evolveStep',
        'noteManaAndStoreCharge',
        'addNotedMana',
        'putSlimeCounterOnOpponentsCreatures',
        'putDreamCountersAndOpponentGoblins',
        'addColorlessForRemovedCounters',
        'putCounterOnUpToNCreatures',
        'putCounterOnUpToNNoncreatureArtifacts',
        'putQuestCounterIfMoreAttackers',
        'upkeepDevotionGainLifeIfEightAndHalf',
        'delayUnblockedNoDamageAndCubeCounter',
      ]),
      counter: Pareto43dCounterNameSchema.optional(),
      keyword: KeywordSchema.optional(),
      keywords: z.array(KeywordSchema).max(4).optional(),
      count: z.int().min(1).max(10).optional(),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      maxMv: z.int().min(0).max(15).optional(),
      stage: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent']).optional(),
      token: Pareto43dTokenDescSchema.optional(),
      target: TargetSpecSchema.optional(),
    }),
    render(effect, ctx) {
      const noun = effect.sourceNoun ?? 'creature';
      const counterName = effect.counter ?? '+1/+1';
      const short = shortCommaName(ctx.cardName);
      switch (effect.action) {
        case 'removeXBounceMvLeX':
          return "Return target creature with mana value X or less to its owner's hand.";
        case 'removeXShrinkTarget':
          return 'Target creature gets -X/-X until end of turn.';
        case 'removeXPumpSelfPerCounter': {
          const p = effect.power ?? 2;
          const t = effect.toughness ?? 0;
          return `For each counter removed, this ${noun} gets +${p}/+${t} until end of turn.`;
        }
        case 'removeXTapCreatures':
          return 'Tap X target creatures.';
        case 'removeXAddManaAnyOneColor':
          return 'Add X mana of any one color.';
        case 'removeXPutFromHandMvX':
          return 'You may put a creature card with mana value X from your hand onto the battlefield.';
        case 'removeXScry':
          return 'Scry X.';
        case 'removeAllDealDamageEqual':
          return `It deals damage to target creature equal to the number of ${counterName} counters removed this way.`;
        case 'removeAllGainLifePerCounter':
          return `You gain ${effect.amount ?? 2} life for each ${counterName} counter removed this way.`;
        case 'removeFixedDrawCards': {
          const n = effect.count ?? 1;
          return n === 1 ? 'Draw a card.' : `Draw ${numberWord(n)} cards.`;
        }
        case 'removeFixedAddColorless':
          return 'Add {C}.';
        case 'removeFixedCreateToken':
          return effect.token !== undefined
            ? `Create ${renderTokenPhrase(effect.token, effect.count ?? 1)}.`
            : 'Create a 1/1 colorless Spirit creature token.';
        case 'removeFixedDealDamage':
          return `It deals ${effect.amount ?? 1} damage to any target.`;
        case 'removeFixedGainLife':
          return `You gain ${effect.amount ?? 1} life.`;
        case 'removeFixedTapTarget':
          return 'Tap target artifact or creature.';
        case 'removeFixedCopyAbility':
          return 'Copy target activated or triggered ability you control. You may choose new targets for the copy.';
        case 'removeFixedRegenerateTarget':
          return 'Regenerate target creature.';
        case 'removeFixedGrantIndestructibleAndCounters':
          return `Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on ${short}.`;
        case 'removeFixedPutCounterAndHexproof':
          return 'Put a +1/+1 counter on another target creature you control. It gains hexproof until end of turn.';
        case 'removeFixedPumpSelf': {
          const p = effect.power ?? 2;
          const t = effect.toughness ?? 2;
          return `It gets +${p}/+${t} until end of turn.`;
        }
        case 'removeFixedGrantSelfKeywords':
          return `It gains ${renderKeywords(effect.keywords ?? ['vigilance', 'menace'])} until end of turn.`;
        case 'removeFixedDestroyArtifactOrEnchantment':
          return 'Destroy target artifact or enchantment.';
        case 'removeFixedMillAndReanimateMvLe':
          return `Mill ${numberWord(effect.count ?? 3)} cards, then return a permanent card with mana value ${effect.maxMv ?? 3} or less from your graveyard to the battlefield.`;
        case 'removeFixedPutIndestructibleCounterSelf':
          return `Put an indestructible counter on ${short}.`;
        case 'putCounterOnSelf':
          return `Put ${withArticle(counterName)} counter on this ${noun}.`;
        case 'putCounterAndFreeCastHandMvEqual':
          return `Put ${withArticle(counterName)} counter on this ${noun}, then you may cast an instant or sorcery spell with mana value equal to the number of ${counterName} counters on this ${noun} from your hand without paying its mana cost.`;
        case 'putKeywordCounterOnTargetNonHuman': {
          const kw = effect.keyword !== undefined ? KEYWORD_PRINT_NAMES[effect.keyword] : 'flying';
          return `Put ${withArticle(kw)} counter on target non-Human creature you control.`;
        }
        case 'putPlusOneOnEachWithKeyword': {
          const kw = effect.keyword !== undefined ? KEYWORD_PRINT_NAMES[effect.keyword] : 'flying';
          return `Put a +1/+1 counter on each creature you control with ${kw}.`;
        }
        case 'putPreyCounterFromHand':
          return 'Put a prey counter on target creature. Activate only during your turn.';
        case 'tapAndPutIceCounter':
          return 'Tap target creature and put an ice counter on it.';
        case 'putCounterOnTargetNonlegendary':
          return `Put ${withArticle(counterName)} counter on target nonlegendary creature.`;
        case 'doublePlusOneCountersThisTurn':
          return 'Until end of turn, if you would put one or more +1/+1 counters on a creature you control, put that many plus one +1/+1 counters on it instead.';
        case 'doubleEachCounterOnTargets': {
          const n = effect.count ?? 1;
          return n === 1
            ? 'Double the number of each kind of counter on target creature.'
            : `Double the number of each kind of counter on up to ${numberWord(n)} target creatures and/or artifacts you control.`;
        }
        case 'proliferateForNontokenEnteredThisTurn':
          return 'Proliferate X times, where X is the number of nontoken creatures you control that entered this turn.';
        case 'evolveStep':
          if (effect.stage === 1) {
            return 'This creature becomes a Human Cleric with base power and toughness 2/2.';
          }
          if (effect.stage === 2) {
            return 'If this creature is a Cleric, put a deathtouch counter on it and it becomes a Phyrexian Human Cleric with base power and toughness 3/3.';
          }
          return 'If this creature is a Phyrexian, put a +1/+1 counter on it, then you draw a card and you lose 1 life.';
        case 'noteManaAndStoreCharge':
          return 'Put a charge counter on this artifact. Note the type of mana spent to pay this activation cost. Activate only if there are no charge counters on this artifact.';
        case 'addNotedMana':
          return "Add one mana of this artifact's last noted type.";
        case 'putSlimeCounterOnOpponentsCreatures':
          return "Put a slime counter on each creature you don't control.";
        case 'putDreamCountersAndOpponentGoblins':
          return 'Put a dream counter on it for each opponent you have. Each opponent creates a 1/1 red Goblin creature token.';
        case 'addColorlessForRemovedCounters':
          return 'Add that much {C}.';
        case 'putCounterOnUpToNCreatures':
          return `Put a +1/+1 counter on each of up to ${numberWord(effect.count ?? 2)} target creatures${effect.amount === 1 ? ' you control' : ''}.`;
        case 'putCounterOnUpToNNoncreatureArtifacts':
          return `Put a +1/+1 counter on each of up to ${numberWord(effect.count ?? 3)} target noncreature artifacts.`;
        case 'putQuestCounterIfMoreAttackers':
          return `If the number of attacking creatures is greater than the number of quest counters on ${short}, put a quest counter on it.`;
        case 'upkeepDevotionGainLifeIfEightAndHalf':
          return 'Put a devotion counter on this creature. Then if a creature named Eight-and-a-Half-Tails is on the battlefield, you gain 1 life for each devotion counter on this creature.';
        case 'delayUnblockedNoDamageAndCubeCounter':
          return "This turn, when target creature you control attacks and isn't blocked, it assigns no combat damage this turn and you put a cube counter on this artifact.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 2. Parameterized Sacrifice-Scaled & Resource-Scaled Activations
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43dSacrificeAndScaledActivation'),
      action: z.enum([
        'drawEqualToSacrificedPower',
        'drawToughnessDiscardPower',
        'dealDamageEqualToSacrificedMv',
        'pumpSelfPowerEqualToSacrificedMv',
        'teamPumpXAndKeywords',
        'grantTargetIndestructibleUntilEot',
        'eachOpponentLosesLife',
        'tutorArtifactToBattlefield',
        'returnLinkedExileToOwnerHand',
        'drawPerTappedOpponentCreature',
        'tapTargetCostLessYourTurn',
        'shrinkTarget',
        'dealDamageToAttackingWithoutFlying',
        'putTrapCounterOnTargetLand',
        'targetOpponentLandBecomesBasicUntilEot',
        'sivrissMillOrPayLife',
        'flipCoin',
        'sylexKeepSixLandsDestroyRest',
        'exileSpellTargetingYou',
        'castLinkedExiledSpellFree',
        'drawOnePlusPerQuestCounter',
        'tokensGainHexproofIndestructible',
        'putCounterAndCreateToken',
        'dealDamageAnyTarget',
        'putCounterAndGainKeywordsSelf',
        'pumpSelfByLifeTotal',
        'pumpSelfBySubtypeCount',
        'teamPumpBySubtypeCount',
        'lookTopEqualTokensCreatedPickOne',
        'addXManaAnyCombination',
        'revealXCardsAddColorlessPerCard',
        'dealXDamageByFlying',
        'discardThreeDifferentDrawFive',
        'assignCombatDamageAsThoughUnblocked',
        'opponentSacNontokenAndLoseLife',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-20).max(20).optional(),
      toughness: z.int().min(-20).max(20).optional(),
      discardCount: z.int().min(1).max(5).optional(),
      payLife: z.int().min(1).max(10).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      basicLand: z.enum(BASIC_LAND_TYPES).optional(),
      withFlying: z.boolean().optional(),
      sweep: z.boolean().optional(),
      otherOnly: z.boolean().optional(),
      toughnessSign: z.union([z.literal(1), z.literal(-1)]).optional(),
      transferCountersAndEquipment: z.boolean().optional(),
      keywords: z.array(KeywordSchema).max(4).optional(),
      token: Pareto43dTokenDescSchema.optional(),
      target: TargetSpecSchema.optional(),
    }),
    render(effect, ctx) {
      const short = shortCommaName(ctx.cardName);
      switch (effect.action) {
        case 'drawEqualToSacrificedPower':
          return effect.discardCount !== undefined
            ? `Draw cards equal to the sacrificed creature's power, then discard ${effect.discardCount === 1 ? 'a card' : `${numberWord(effect.discardCount)} cards`}.`
            : "Draw X cards, where X is that creature's power.";
        case 'drawToughnessDiscardPower':
          return "Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power.";
        case 'dealDamageEqualToSacrificedMv':
          return `${short} deals damage equal to the sacrificed artifact's mana value to any target.`;
        case 'pumpSelfPowerEqualToSacrificedMv':
          return "This creature gets +X/+0 until end of turn, where X is the sacrificed enchantment's mana value.";
        case 'teamPumpXAndKeywords': {
          const kw = renderKeywords(effect.keywords ?? ['menace']);
          return `Creatures you control get +X/+0 and gain ${kw} until end of turn.`;
        }
        case 'grantTargetIndestructibleUntilEot':
          return effect.transferCountersAndEquipment === true
            ? `Target creature you control gains indestructible until end of turn. Put ${short}'s counters on that creature and attach an Equipment that was attached to ${short} to that creature.`
            : 'Target creature you control gains indestructible until end of turn.';
        case 'eachOpponentLosesLife':
          return `Each opponent loses ${effect.amount ?? 10} life.`;
        case 'tutorArtifactToBattlefield':
          return 'Search your library for an artifact card, put it onto the battlefield, then shuffle. Activate only as a sorcery.';
        case 'returnLinkedExileToOwnerHand':
          return "Put all cards exiled with this artifact into their owner's hand.";
        case 'drawPerTappedOpponentCreature':
          return 'Draw a card for each tapped creature your opponents control.';
        case 'tapTargetCostLessYourTurn':
          return 'Tap target creature. This ability costs {1} less to activate during your turn.';
        case 'shrinkTarget':
          return `Target creature gets ${effect.power ?? -5}/${effect.toughness ?? -5} until end of turn.`;
        case 'dealDamageToAttackingWithoutFlying':
          return `This creature deals ${effect.amount ?? 3} damage to target attacking creature without flying.`;
        case 'putTrapCounterOnTargetLand':
          return 'Put a trap counter on target land you control.';
        case 'targetOpponentLandBecomesBasicUntilEot':
          return `Target land an opponent controls becomes ${withArticle(effect.basicLand ?? 'Island')} until end of turn.`;
        case 'sivrissMillOrPayLife':
          return `For each opponent, you mill a card, then return that card from your graveyard to your hand unless that player pays ${effect.payLife ?? 3} life.`;
        case 'flipCoin':
          return 'Flip a coin.';
        case 'sylexKeepSixLandsDestroyRest':
          return 'Each player chooses six lands they control. Destroy all other permanents. Activate only as a sorcery.';
        case 'exileSpellTargetingYou':
          return 'Exile target instant or sorcery spell that targets you.';
        case 'castLinkedExiledSpellFree':
          return `You may cast a spell from among cards exiled with ${ctx.cardName} without paying its mana cost.`;
        case 'drawOnePlusPerQuestCounter':
          return `Draw a card, then draw an additional card for each quest counter on ${short}.`;
        case 'tokensGainHexproofIndestructible':
          return 'Creature tokens you control gain hexproof and indestructible until end of turn.';
        case 'putCounterAndCreateToken':
          return `Put a +1/+1 counter on ${short} and create ${effect.token !== undefined ? renderTokenPhrase(effect.token, 1) : 'a 1/1 white Soldier creature token'}.`;
        case 'dealDamageAnyTarget':
          return `${short} deals ${effect.amount ?? 2} damage to any target.`;
        case 'putCounterAndGainKeywordsSelf':
          return `Put a +1/+1 counter on ${short}. ${short} gains ${renderKeywords(effect.keywords ?? ['menace', 'haste'])} until end of turn.`;
        case 'pumpSelfByLifeTotal':
          return 'This creature gets +X/+X until end of turn, where X is your life total.';
        case 'pumpSelfBySubtypeCount': {
          const sub = effect.subtype ?? 'Island';
          const pt = effect.toughnessSign === -1 ? '+X/-X' : '+X/+X';
          return `${short} gets ${pt} until end of turn, where X is the number of ${sub}s you control.`;
        }
        case 'teamPumpBySubtypeCount': {
          const sub = effect.subtype ?? 'Town';
          const prefix = effect.otherOnly === true ? 'Other creatures' : 'Creatures';
          return `${prefix} you control get +X/+X until end of turn, where X is the number of ${sub}s you control.`;
        }
        case 'lookTopEqualTokensCreatedPickOne':
          return 'Look at the top X cards of your library, where X is the number of tokens you created this turn. Put one of those cards into your hand and the rest on the bottom of your library in a random order.';
        case 'addXManaAnyCombination':
          return 'Add X mana in any combination of colors.';
        case 'revealXCardsAddColorlessPerCard':
          return 'Reveal any number of cards with {X} in their mana cost in your hand. Add {C}{C} for each card revealed this way. Spend this mana only on costs that contain {X}.';
        case 'dealXDamageByFlying': {
          const phrase = effect.withFlying === true ? 'with flying' : 'without flying';
          return effect.sweep === true
            ? `It deals X damage to each creature ${phrase}.`
            : `${short} deals X damage to target creature ${phrase}.`;
        }
        case 'discardThreeDifferentDrawFive':
          return 'Draw five cards.';
        case 'assignCombatDamageAsThoughUnblocked':
          return "You may have this creature assign its combat damage this turn as though it weren't blocked.";
        case 'opponentSacNontokenAndLoseLife':
          return `Target opponent sacrifices a nontoken creature of their choice and loses ${effect.amount ?? 3} life.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 3. Parameterized Permanent, Control, Zone & Combat Activations
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43dPermanentAndCombatActivation'),
      action: z.enum([
        'returnControlledSubtypeGainIndestructible',
        'delayedBlinkAnotherControlledCreature',
        'destroyAllAurasOnSelf',
        'reanimateMilledCreatureAsMutant',
        'reanimateMilledLandTapped',
        'grantGraveyardSpellFlashback',
        'putUpToTwoLandsFromHandTapped',
        'untapAllForestsAndGreenCreatures',
        'putCreatureOrVehicleFromHand',
        'lookTopSeaMonsterOntoBattlefield',
        'targetBecomesArtifactUntilEot',
        'targetArtifactCreatureBecomesBlueNotArtifact',
        'animateSelfStatsKeywordsSubtype',
        'animateTargetNoncreatureArtifactWithFlying',
        'animateTargetNonAuraEnchantmentByMv',
        'turnFaceDownCreatureFaceUp',
        'copyTargetControlledAbility',
        'nextActivatedAbilityCopy',
        'pingAndGainExperienceOnDeath',
        'millAndGainLifePerLand',
        'eachPlayerAddsMana',
        'returnSelfToHand',
        'exileSelf',
        'nextSpellReturnsToHand',
        'lootAndMillTargetByDiscardedMv',
        'soldiersGainAttackPing',
        'sameNameCantBeBlocked',
        'tapTargetAndReturnSelf',
        'losePreventAllDamageUntilEot',
        'cantBeRegeneratedUntilEot',
        'loseAllAbilitiesUntilEot',
        'putTargetNontokenSubtypeOnBottom',
        'stealSubtypeWhileTapped',
        'stealCreatureDestroyOnUntapOrLeave',
        'stealNonChosenTypeWhileTapped',
        'opponentGainsControlOfTargetPermanent',
        'putSelfFromCommandZone',
        'xantchaOpponentDrawAndLoseLife',
        'giveSelfToOpponentDrawTwoPutQuest',
        'putMenaceCounterAndBecomeRogue',
        'skrelvToxicAndHexproofFromColor',
        'returnSelfWithFinalityAndAttachEquipment',
        'targetPlayerAddsAnyMana',
        'collectEvidenceManaAndUnlockCounter',
        'surveilAndDraw',
        'gainAllActivatedAbilitiesOfTarget',
        'prideOfHullCladeBuff',
        'lookTopSixRevealPartyUpToTwo',
        'millFiveReturnActivatedCreatures',
        'codieAddWubrgAndCascadeInstantSorcery',
        'returnTargetCreatureMvX',
        'doubleTargetCreaturePowerUntilEot',
        'grantTargetCreatureTokenUnblockable',
        'zedruuUpkeepGainLifeAndDraw',
        'tapOrUntapTargetPermanent',
        'reanimateSelfAsArtifact',
        'tutorPlaneswalkerOnExile',
        'suspectUpToOneTargetCreature',
        'etbFightIfOnBattlefield',
        'delayedReturnAndSkipDraw',
        'grimReminderSearch',
        'exileTopFiveMayLook',
        'counterIfSameNameAsExiled',
        'returnExiledCreatureMvXTapped',
        'exiledToGraveyardPumpAndDraw',
      ]),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      count: z.int().min(1).max(10).optional(),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      copies: z.int().min(1).max(4).optional(),
      enchantmentOnly: z.boolean().optional(),
      fromGraveyardUpkeep: z.boolean().optional(),
      sorceryOnly: z.boolean().optional(),
      keywords: z.array(KeywordSchema).max(4).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render(effect, ctx) {
      const short = shortCommaName(ctx.cardName);
      switch (effect.action) {
        case 'returnControlledSubtypeGainIndestructible':
          return `Return target ${effect.subtype ?? 'Human'} you control to its owner's hand. ${short} gains indestructible until end of turn.`;
        case 'delayedBlinkAnotherControlledCreature':
          return "Exile another target creature you control. Return it to the battlefield under its owner's control at the beginning of the next end step.";
        case 'destroyAllAurasOnSelf':
          return `Destroy all Auras attached to ${short}.`;
        case 'reanimateMilledCreatureAsMutant':
          return "Put target creature card in a graveyard that was milled this turn onto the battlefield under your control. It's a green Mutant with base power and toughness 3/3.";
        case 'reanimateMilledLandTapped':
          return 'Put target land card in a graveyard that was milled this turn onto the battlefield tapped under your control.';
        case 'grantGraveyardSpellFlashback':
          return 'Target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.';
        case 'putUpToTwoLandsFromHandTapped':
          return 'Put up to two land cards from your hand onto the battlefield tapped.';
        case 'untapAllForestsAndGreenCreatures':
          return 'Untap all Forests and all green creatures. Activate only once each turn.';
        case 'putCreatureOrVehicleFromHand':
          return 'You may put a creature or Vehicle card from your hand onto the battlefield. If you put an artifact onto the battlefield this way, put two +1/+1 counters on it.';
        case 'lookTopSeaMonsterOntoBattlefield':
          return "Look at the top card of your library. If it's a Kraken, Leviathan, Octopus, or Serpent creature card, you may put it onto the battlefield. If you don't put the card onto the battlefield, you may put it on the bottom of your library.";
        case 'targetBecomesArtifactUntilEot':
          return 'Target creature becomes an artifact in addition to its other types until end of turn.';
        case 'targetArtifactCreatureBecomesBlueNotArtifact':
          return "Until end of turn, target artifact creature becomes blue and isn't an artifact.";
        case 'animateSelfStatsKeywordsSubtype': {
          const p = effect.power ?? 5;
          const t = effect.toughness ?? 3;
          const kw = renderKeywords(effect.keywords ?? ['trample']);
          const sub = effect.subtype;
          if (sub !== undefined && kw.length > 0) {
            return `Until end of turn, this creature has base power and toughness ${p}/${t}, gains ${kw}, and is ${withArticle(sub)}.`;
          }
          return `${short}'s base power and toughness become ${p}/${t}.`;
        }
        case 'animateTargetNoncreatureArtifactWithFlying':
          return "Until end of turn, target noncreature artifact you control becomes an artifact creature and gains flying. If it's not a Vehicle, it has base power and toughness 1/1 until end of turn.";
        case 'animateTargetNonAuraEnchantmentByMv':
          return 'Target non-Aura enchantment you control becomes a creature in addition to its other types and has base power and base toughness each equal to its mana value.';
        case 'turnFaceDownCreatureFaceUp':
          return 'Turn target face-down creature face up.';
        case 'copyTargetControlledAbility': {
          const times = effect.copies === 2 ? ' twice' : '';
          const source = effect.enchantmentOnly === true ? ' from an enchantment source' : '';
          const kind = effect.copies === 2 ? 'triggered' : 'activated or triggered';
          return `Copy target ${kind} ability you control${source}${times}. You may choose new targets for the ${effect.copies === 2 ? 'copies' : 'copy'}.`;
        }
        case 'nextActivatedAbilityCopy':
          return "When you next activate an ability that isn't a mana ability this turn by spending four or more mana to activate it, copy that ability. You may choose new targets for the copy.";
        case 'pingAndGainExperienceOnDeath':
          return `${short} deals ${effect.amount ?? 1} damage to target creature you don't control. When that creature dies this turn, you get an experience counter.`;
        case 'millAndGainLifePerLand':
          return `Mill ${numberWord(effect.count ?? 2)} cards. You gain 1 life for each land card milled this way.`;
        case 'eachPlayerAddsMana':
          return 'Each player adds {B}{R}{G}.';
        case 'returnSelfToHand':
          return effect.fromGraveyardUpkeep === true
            ? 'Return this card from your graveyard to your hand. Activate only during your upkeep.'
            : `Return this creature to its owner's hand.${effect.sorceryOnly === true ? ' Activate only as a sorcery.' : ''}`;
        case 'exileSelf':
          return 'Exile this creature.';
        case 'nextSpellReturnsToHand':
          return 'The next time you cast an instant or sorcery spell from your hand this turn, put that card into your hand instead of into your graveyard as it resolves.';
        case 'lootAndMillTargetByDiscardedMv':
          return 'Draw a card, then discard a card. When you discard a card this way, target player mills cards equal to its mana value.';
        case 'soldiersGainAttackPing':
          return 'Until end of turn, Soldiers you control gain "Whenever this creature attacks, it deals 1 damage to defending player."';
        case 'sameNameCantBeBlocked':
          return `Creatures named ${ctx.cardName} can't be blocked this turn.`;
        case 'tapTargetAndReturnSelf':
          return `Tap target creature, then return ${ctx.cardName} to its owner's hand.`;
        case 'losePreventAllDamageUntilEot':
          return 'Until end of turn, this creature loses "Prevent all damage that would be dealt to this creature." Any player may activate this ability.';
        case 'cantBeRegeneratedUntilEot':
          return "This creature can't be regenerated this turn. Only your opponents may activate this ability.";
        case 'loseAllAbilitiesUntilEot':
          return 'This creature loses all abilities until end of turn. Any player may activate this ability.';
        case 'putTargetNontokenSubtypeOnBottom':
          return `Put target nontoken ${effect.subtype ?? 'Mercenary'} on the bottom of its owner's library.`;
        case 'stealSubtypeWhileTapped':
          return `Gain control of target ${effect.subtype ?? 'Dragon'} for as long as you control ${short} and ${short} remains tapped.`;
        case 'stealCreatureDestroyOnUntapOrLeave':
          return `Gain control of target creature for as long as you control ${ctx.cardName}. When ${ctx.cardName} leaves the battlefield or becomes untapped, destroy that creature. It can't be regenerated.`;
        case 'stealNonChosenTypeWhileTapped':
          return "Gain control of target creature that isn't of the chosen type for as long as this creature remains tapped.";
        case 'opponentGainsControlOfTargetPermanent':
          return 'Target opponent gains control of target permanent you control.';
        case 'putSelfFromCommandZone':
          return `Put ${short} onto the battlefield from the command zone.`;
        case 'xantchaOpponentDrawAndLoseLife':
          return `${short}'s controller loses 2 life and you draw a card. Any player may activate this ability.`;
        case 'giveSelfToOpponentDrawTwoPutQuest':
          return `Target opponent gains control of ${short}. When they do, you draw two cards and put a quest counter on ${short}. Activate only during your turn.`;
        case 'putMenaceCounterAndBecomeRogue':
          return 'Put a menace counter on another target creature. It becomes a Rogue in addition to its other types.';
        case 'skrelvToxicAndHexproofFromColor':
          return "Choose a color. Another target creature you control gains toxic 1 and hexproof from that color until end of turn. It can't be blocked by creatures of that color this turn.";
        case 'returnSelfWithFinalityAndAttachEquipment':
          return 'Return this card from your graveyard to the battlefield with a finality counter on it. Then you may attach an Equipment you control to it.';
        case 'targetPlayerAddsAnyMana':
          return 'Target player adds one mana of any color.';
        case 'collectEvidenceManaAndUnlockCounter':
          return 'Add one mana of any color. Put an unlock counter on this artifact.';
        case 'surveilAndDraw':
          return `Surveil ${effect.count ?? 3}, then draw ${numberWord(effect.count ?? 3)} cards. Activate only if this artifact has five or more unlock counters on it.`;
        case 'gainAllActivatedAbilitiesOfTarget':
          return 'This creature gains all activated abilities of target creature until end of turn.';
        case 'prideOfHullCladeBuff':
          return 'Until end of turn, target creature you control gets +1/+0, gains "Whenever this creature deals combat damage to a player, draw cards equal to its toughness," and can attack as though it didn\'t have defender.';
        case 'lookTopSixRevealPartyUpToTwo':
          return 'Look at the top six cards of your library. You may reveal up to two Cleric, Rogue, Warrior, Wizard, and/or Ally cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order.';
        case 'millFiveReturnActivatedCreatures':
          return "Mill five cards. Put all creature cards with activated abilities that aren't mana abilities from among the milled cards into your hand.";
        case 'codieAddWubrgAndCascadeInstantSorcery':
          return 'Add {W}{U}{B}{R}{G}. When you next cast a spell this turn, exile cards from the top of your library until you exile an instant or sorcery card with lesser mana value. Until end of turn, you may cast that card without paying its mana cost. Put each other card exiled this way on the bottom of your library in a random order.';
        case 'returnTargetCreatureMvX':
          return "Return target creature with mana value X to its owner's hand.";
        case 'doubleTargetCreaturePowerUntilEot':
          return "Double target creature's power until end of turn.";
        case 'grantTargetCreatureTokenUnblockable':
          return "Target creature token can't be blocked this turn.";
        case 'zedruuUpkeepGainLifeAndDraw':
          return 'You gain X life and draw X cards, where X is the number of permanents you own that your opponents control.';
        case 'tapOrUntapTargetPermanent':
          return 'You may tap or untap target permanent.';
        case 'reanimateSelfAsArtifact':
          return `If ${ctx.cardName} was a creature, return it to the battlefield. It's an artifact.`;
        case 'tutorPlaneswalkerOnExile':
          return 'You may pay {2}. If you do, search your library for a planeswalker card, reveal it, put it into your hand, then shuffle.';
        case 'suspectUpToOneTargetCreature':
          return 'Suspect up to one target creature.';
        case 'etbFightIfOnBattlefield':
          return "If it's on the battlefield, it deals damage equal to its power to target creature an opponent controls and that creature deals damage equal to its power to this creature.";
        case 'delayedReturnAndSkipDraw':
          return "Return it to the battlefield under its owner's control at the beginning of the next end step and you skip your next draw step.";
        case 'grimReminderSearch':
          return 'Search your library for a nonland card and reveal it. Each opponent who cast a spell this turn with the same name as that card loses 6 life. Then shuffle.';
        case 'exileTopFiveMayLook':
          return "Exile the top five cards of target player's library face down. You may look at those cards for as long as they remain exiled.";
        case 'counterIfSameNameAsExiled':
          return 'Counter target spell if it has the same name as that card.';
        case 'returnExiledCreatureMvXTapped':
          return `Put target creature card with mana value X exiled with ${short} onto the battlefield tapped under your control.`;
        case 'exiledToGraveyardPumpAndDraw':
          return `Put two +1/+1 counters on ${short}. Draw a card.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 4. Parameterized Token Creation, Read Ahead Sagas, Plan & Token Equipment
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43dTokenAndSagaAction'),
      action: z.enum([
        'createCustomToken',
        'createTokenCopy',
        'readAheadChapter',
        'planPayoff',
        'rinAndSeriTapDamageAndLife',
        'makeItSoUntapAndDraw',
        'makeItSoOfficerAndDraw',
        'caughtStealingAllBlock',
        'caughtStealingTreasures',
        'eiganjoSamuraiTokens',
        'fromUnderFloorboardsMadness',
        'notoriousThrongProwl',
        'andurilAttackSpirits',
        'gisaShovelAttackSacWalker',
        'unscytheExileForZombie',
        'orcristChooseTypeTreasures',
        'helmOfKaldraSummon',
        'tatsumasaExileForDragon',
        'dyadrineRemoveTwoCountersDrawRobot',
        'primoFractalWithDamageCounters',
        'deekahFractalWithSpellMv',
        'insidiousRootsPlantAndPump',
        'hallowedHauntingSpiritCleric',
        'teysaInvestigatePerOpponentLostLife',
        'chishiroPumpModified',
        'kainSwapControlDrawTreasuresLoseLife',
        'tivitVoteEvidenceOrBribery',
        'necrobloomLandfallPlantOrZombie',
        'skullsporeCreateFungusDinosaur',
        'cloudAttackDrawAndTreasures',
        'briarbridgeEndStepPutCreature',
        'hazelBrewmasterExileAndFood',
        'birthOfImperiumDrawIfFewer',
        'genesisDaleksVillainousChoice',
        'fugitiveJudoonExileTutorDoctor',
        'thereAndBackAgainCantBlockRing',
        'downInTheValleyGainLandfall',
        'balrogDiesExilePerOpponent',
        'burakosAttackLoseLifeTreasures',
        'yumaSacLandDraw',
        'gooseMotherFoodCreate',
        'frostFairFishAndTreasures',
        'wildfireAwakenerElementals',
        'cadricCopyEnteringLegend',
        'nacatlWarPrideAttackCopies',
        'firionCopyEnteringEquipment',
        'shelobSpiderFoodCopy',
        'tarmogoyfToken',
      ]),
      token: Pareto43dTokenDescSchema.optional(),
      count: z.int().min(1).max(20).optional(),
      countMode: z
        .enum([
          'fixed',
          'x',
          'perOpponent',
          'perLoreCounters',
          'perArtifactOpponentControls',
          'perCreatureCrewed',
        ])
        .optional(),
      copySource: z.enum(['targetArtifactCreature', 'targetNonartifactCreature']).optional(),
      chapterAction: z
        .enum([
          'elderDragonWarDamage',
          'elderDragonWarWheel',
          'yotiaTapArtifactsDamage',
          'yotiaAnimateArtifact44',
          'phasingOfZhalfirPhaseOut',
          'phasingOfZhalfirDestroyIntoPhyrexians',
          'weatherseedDomainPumpTrample',
          'loveSongBothDrawTwo',
          'loveSongCountersUpToTwo',
          'urzaScry4RevealPlaneswalker',
          'urzaPutPlaneswalkerFromHand',
          'urzaActivateLoyaltyTwice',
          'foundingFreeCastMv12',
          'foundingExileCopyGraveyardSpell',
          'crueltyDuressCreatureOrPw',
          'crueltyTutorAndLose3',
          'braidsMaySacOpponentDiscard',
          'braidsOpponentMaySacOrLose2Draw',
          'worldSpellLook7RevealNonSaga',
          'worldSpellPutTwoNonSagasFromHand',
        ])
        .optional(),
      planMode: z
        .enum([
          'putPlanCounterAndVillain',
          'putPlanCounterDrawLose1',
          'putPlanCounterAndTreasure',
          'sacrificeControlNextTurn',
          'sacrificeCreateThreeRobots',
          'sacrificeDeal7Divided',
        ])
        .optional(),
      target: TargetSpecSchema.optional(),
    }),
    render(effect, ctx) {
      const short = shortCommaName(ctx.cardName);
      switch (effect.action) {
        case 'createCustomToken': {
          const tok = effect.token ?? {
            name: 'Soldier',
            power: 1,
            toughness: 1,
            colors: ['W'] as const,
            subtypes: ['Soldier'],
            keywords: [],
          };
          if (effect.countMode === 'perOpponent') {
            return `Create ${renderTokenPhrase(tok, 1)} for each opponent you have.`;
          }
          if (effect.countMode === 'perLoreCounters') {
            return `Create ${renderTokenPhrase(tok, 1)} for each lore counter on ${ctx.cardName}.`;
          }
          if (effect.countMode === 'perArtifactOpponentControls') {
            return `You create ${renderTokenPhrase(tok, 1)} for each artifact that player controls.`;
          }
          if (effect.countMode === 'perCreatureCrewed') {
            return `Create ${renderTokenPhrase(tok, 1)} for each creature that crewed it this turn.`;
          }
          const c = effect.countMode === 'x' ? 'X' : (effect.count ?? 1);
          return `Create ${renderTokenPhrase(tok, c)}.`;
        }
        case 'createTokenCopy':
          return effect.copySource === 'targetArtifactCreature'
            ? "Create a token that's a copy of target artifact creature you control."
            : "Create a token that's a copy of target nonartifact creature you control.";
        case 'readAheadChapter':
          switch (effect.chapterAction) {
            case 'elderDragonWarDamage':
              return 'This Saga deals 2 damage to each creature and each opponent.';
            case 'elderDragonWarWheel':
              return 'Discard any number of cards, then draw that many cards.';
            case 'yotiaTapArtifactsDamage':
              return 'Tap any number of untapped artifacts you control. When you do, this Saga deals that much damage to target creature or planeswalker.';
            case 'yotiaAnimateArtifact44':
              return 'Up to one target artifact you control becomes an artifact creature with base power and toughness 4/4 until end of turn.';
            case 'phasingOfZhalfirPhaseOut':
              return "Another target nonland permanent phases out. It can't phase in for as long as you control this Saga.";
            case 'phasingOfZhalfirDestroyIntoPhyrexians':
              return 'Destroy all creatures. For each creature destroyed this way, its controller creates a 2/2 black Phyrexian creature token.';
            case 'weatherseedDomainPumpTrample':
              return 'Domain — Target creature you control gets +X/+X and gains trample until end of turn, where X is the number of basic land types among lands you control.';
            case 'loveSongBothDrawTwo':
              return 'You and target opponent each draw two cards.';
            case 'loveSongCountersUpToTwo':
              return 'Put a +1/+1 counter on each of up to two target creatures.';
            case 'urzaScry4RevealPlaneswalker':
              return 'Scry 4, then you may reveal the top card of your library. If a planeswalker card is revealed this way, put it into your hand.';
            case 'urzaPutPlaneswalkerFromHand':
              return 'You may put a planeswalker card with mana value 6 or less from your hand onto the battlefield.';
            case 'urzaActivateLoyaltyTwice':
              return 'You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once.';
            case 'foundingFreeCastMv12':
              return 'You may cast an instant or sorcery spell with mana value 1 or 2 from your hand without paying its mana cost.';
            case 'foundingExileCopyGraveyardSpell':
              return 'Exile target instant or sorcery card from your graveyard. Copy it. You may cast the copy.';
            case 'crueltyDuressCreatureOrPw':
              return 'Target opponent reveals their hand. You choose a creature or planeswalker card from it. That player discards that card.';
            case 'crueltyTutorAndLose3':
              return 'Search your library for a card, put that card into your hand, then shuffle. You lose 3 life.';
            case 'braidsMaySacOpponentDiscard':
              return 'You may sacrifice a creature. If you do, each opponent discards a card.';
            case 'braidsOpponentMaySacOrLose2Draw':
              return "Target opponent may sacrifice a nonland, nontoken permanent of their choice. If they don't, they lose 2 life and you draw a card.";
            case 'worldSpellLook7RevealNonSaga':
              return 'Look at the top seven cards of your library. You may reveal a non-Saga permanent card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.';
            case 'worldSpellPutTwoNonSagasFromHand':
            default:
              return 'Put up to two non-Saga permanent cards from your hand onto the battlefield.';
          }
        case 'planPayoff':
          switch (effect.planMode) {
            case 'putPlanCounterAndVillain':
              return 'Create a 2/1 black Villain creature token with menace and put a plan counter on this enchantment.';
            case 'putPlanCounterDrawLose1':
              return 'You draw a card, lose 1 life, and put a plan counter on this enchantment.';
            case 'putPlanCounterAndTreasure':
              return 'Create a tapped Treasure token and put a plan counter on this enchantment.';
            case 'sacrificeControlNextTurn':
              return 'Sacrifice this enchantment. When you do, you control target opponent during their next turn.';
            case 'sacrificeCreateThreeRobots':
              return 'Sacrifice this enchantment and create three 2/2 colorless Robot Villain artifact creature tokens.';
            case 'sacrificeDeal7Divided':
            default:
              return 'Sacrifice this enchantment. When you do, it deals 7 damage divided as you choose among one or two targets.';
          }
        case 'rinAndSeriTapDamageAndLife':
          return `${short} deals damage to any target equal to the number of Dogs you control. You gain life equal to the number of Cats you control.`;
        case 'makeItSoUntapAndDraw':
          return 'Untap target permanent you control. Target player draws two cards.';
        case 'makeItSoOfficerAndDraw':
          return 'Create a 1/1 red Officer creature token and draw two cards.';
        case 'caughtStealingAllBlock':
          return 'Each creature blocks this turn if able.';
        case 'caughtStealingTreasures':
          return 'You create a Treasure token for each opponent who was dealt damage this turn.';
        case 'eiganjoSamuraiTokens':
          return 'Create X 2/2 white Samurai creature tokens with vigilance. They gain menace and haste until end of turn. Each opponent creates X minus one 2/2 white Samurai creature tokens with vigilance.';
        case 'fromUnderFloorboardsMadness':
          return "Create three tapped 2/2 black Zombie creature tokens and you gain 3 life. If this spell's madness cost was paid, instead create X of those tokens and you gain X life.";
        case 'notoriousThrongProwl':
          return "Create X 1/1 black Faerie Rogue creature tokens with flying, where X is the damage dealt to your opponents this turn. If this spell's prowl cost was paid, take an extra turn after this one.";
        case 'andurilAttackSpirits':
          return 'Create two tapped 1/1 white Spirit creature tokens with flying. If that creature is legendary, instead create two of those tokens that are tapped and attacking.';
        case 'gisaShovelAttackSacWalker':
          return 'Defending player sacrifices a creature of their choice. If they do, you create a Walker token.';
        case 'unscytheExileForZombie':
          return 'You may exile that card. If you do, create a 2/2 black Zombie creature token.';
        case 'orcristChooseTypeTreasures':
          return 'Choose a creature type. Create a Treasure token for each creature you control of that type.';
        case 'helmOfKaldraSummon':
          return 'If you control Equipment named Helm of Kaldra, Sword of Kaldra, and Shield of Kaldra, create Kaldra, a legendary 4/4 colorless Avatar creature token. Attach those Equipment to it.';
        case 'tatsumasaExileForDragon':
          return `Create a 5/5 blue Dragon Spirit creature token with flying. Return ${short} to the battlefield under its owner's control when that token dies.`;
        case 'dyadrineRemoveTwoCountersDrawRobot':
          return 'You may remove a +1/+1 counter from each of two creatures you control. If you do, draw a card and create a 2/2 colorless Robot artifact creature token.';
        case 'primoFractalWithDamageCounters':
          return 'Create a 0/0 green and blue Fractal creature token. Put a number of +1/+1 counters on it equal to the damage dealt.';
        case 'deekahFractalWithSpellMv':
          return "Create a 0/0 green and blue Fractal creature token. Put X +1/+1 counters on it, where X is that spell's mana value.";
        case 'insidiousRootsPlantAndPump':
          return 'Create a 0/1 green Plant creature token, then put a +1/+1 counter on each Plant you control.';
        case 'hallowedHauntingSpiritCleric':
          return 'Create a white Spirit Cleric creature token with "This token\'s power and toughness are each equal to the number of Spirits you control."';
        case 'teysaInvestigatePerOpponentLostLife':
          return 'Investigate for each opponent who lost life this turn.';
        case 'chishiroPumpModified':
          return 'Put a +1/+1 counter on each modified creature you control.';
        case 'kainSwapControlDrawTreasuresLoseLife':
          return `That player gains control of ${short}. If they do, you draw that many cards, create that many tapped Treasure tokens, then lose that much life.`;
        case 'tivitVoteEvidenceOrBribery':
          return 'Starting with you, each player votes for evidence or bribery. For each evidence vote, investigate. For each bribery vote, create a Treasure token.';
        case 'necrobloomLandfallPlantOrZombie':
          return 'Create a 0/1 green Plant creature token. If you control seven or more lands with different names, create a 2/2 black Zombie creature token instead.';
        case 'skullsporeCreateFungusDinosaur':
          return 'Create a green Fungus Dinosaur creature token with base power and toughness each equal to the total power of those creatures.';
        case 'cloudAttackDrawAndTreasures':
          return `Draw a card for each equipped attacking creature you control. Then if ${short} has power 7 or greater, create two Treasure tokens.`;
        case 'briarbridgeEndStepPutCreature':
          return 'If you sacrificed three or more Clues this turn, you may put a creature card from your hand onto the battlefield.';
        case 'hazelBrewmasterExileAndFood':
          return 'Exile up to one target card from a graveyard and create a Food token.';
        case 'birthOfImperiumDrawIfFewer':
          return 'Draw two cards for each opponent who controls fewer creatures than you.';
        case 'genesisDaleksVillainousChoice':
          return 'Target opponent faces a villainous choice — Destroy all Dalek creatures and each of your opponents loses life equal to the total power of Daleks that died this turn, or destroy all non-Dalek creatures.';
        case 'fugitiveJudoonExileTutorDoctor':
          return 'You may exile a Human you control and an artifact you control. If you do, search your library for a Doctor card, put it onto the battlefield, then shuffle.';
        case 'thereAndBackAgainCantBlockRing':
          return "Up to one target creature can't block for as long as you control this Saga. The Ring tempts you.";
        case 'downInTheValleyGainLandfall':
          return 'This Saga gains "Landfall — Whenever a land you control enters, create a 1/1 green Elf creature token."';
        case 'balrogDiesExilePerOpponent':
          return 'You may exile it. When you do, for each opponent, exile up to one target creature that player controls.';
        case 'burakosAttackLoseLifeTreasures':
          return 'Defending player loses X life and you create X Treasure tokens, where X is the number of creatures in your party.';
        case 'yumaSacLandDraw':
          return 'You may sacrifice a land. If you do, draw a card.';
        case 'gooseMotherFoodCreate':
          return 'Create half X Food tokens, rounded up.';
        case 'frostFairFishAndTreasures':
          return 'Create two 1/1 blue Fish creature tokens and create two tapped Treasure tokens.';
        case 'wildfireAwakenerElementals':
          return 'Create X 1/1 red Elemental creature tokens with "Whenever this token becomes tapped, it deals 1 damage to target player."';
        case 'cadricCopyEnteringLegend':
          return "You may pay {1}. If you do, create a token that's a copy of it. That token gains haste. Sacrifice it at the beginning of the next end step.";
        case 'nacatlWarPrideAttackCopies':
          return 'Create X tokens that are copies of it and that are tapped and attacking, where X is the number of creatures defending player controls. Exile the tokens at the beginning of the next end step.';
        case 'firionCopyEnteringEquipment':
          return 'Create a token that\'s a copy of it, except it has "This Equipment\'s equip abilities cost {2} less to activate." Sacrifice that token at the beginning of the next upkeep.';
        case 'shelobSpiderFoodCopy':
          return 'Create a token that\'s a copy of that creature, except it\'s a Food artifact with "{2}, {T}, Sacrifice this token: You gain 3 life," and it loses all other card types.';
        case 'tarmogoyfToken':
          return 'Create a Tarmogoyf token.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
