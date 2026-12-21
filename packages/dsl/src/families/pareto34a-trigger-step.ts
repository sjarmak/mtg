/**
 * Pareto 34A general CR-faithful effect family for `trigger.step` patterns:
 * - `stepConditionalAction`: CR 603.4 intervening-if and inline-if / if-otherwise step actions
 * - `stepActivePlayerAction`: CR 603.2 active-player ("that player" / each opponent / each player) step actions
 * - `stepOptionalCostAction`: CR 603.2 / 603.12 / 118.12 optional-cost / unless / reflexive step actions
 * - `stepBoardAndResourceAction`: CR 603.2 scaling mana, life, counters, combat buffs, animation, flicker, graveyard/exile return, and mill/draw step actions
 * - `delayedStepTriggerAction`: CR 603.7 delayed step triggers created by resolving spells (end step / next main phase)
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const HAND_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetOpponent',
  'targetPlayer',
  'targetPlayerOrPlaneswalker',
  'targetPermanent',
  'targetArtifactOrEnchantment',
  'targetCardInYourGraveyard',
  'noTarget',
] as const;

const SourceNounSchema = z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']);

function sourceNounLabel(noun: z.infer<typeof SourceNounSchema> | undefined, cardName: string): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

function withIndefiniteArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

const StepPredicateSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('selfTapped') }),
  z.strictObject({ kind: z.literal('selfUntapped') }),
  z.strictObject({
    kind: z.literal('handAtLeast'),
    count: z.int().min(1).max(20),
    who: z.enum(['you', 'opponent', 'activePlayer']),
  }),
  z.strictObject({
    kind: z.literal('handAtMost'),
    count: z.int().min(0).max(20),
    who: z.enum(['you', 'opponent', 'activePlayer']),
  }),
  z.strictObject({ kind: z.literal('moreCardsInHandThanEachOpponent') }),
  z.strictObject({
    kind: z.literal('controlsAtLeast'),
    count: z.int().min(1).max(30),
    who: z.enum(['you', 'activePlayer']),
    cardType: z.enum(['creature', 'land', 'artifact', 'enchantment', 'permanent']).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    distinctNames: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('controlsNoCreatures') }),
  z.strictObject({ kind: z.literal('controlsNoOtherPermanentsAndEmptyHand') }),
  z.strictObject({ kind: z.literal('controlsEnchantedCreature') }),
  z.strictObject({ kind: z.literal('controlsCreatureWithGreatestPower') }),
  z.strictObject({ kind: z.literal('controlsMoreLandsThanEachOtherPlayer') }),
  z.strictObject({ kind: z.literal('controlsNonblackNonland') }),
  z.strictObject({ kind: z.literal('controlsBasicLandTypesAtLeast'), count: z.int().min(1).max(5) }),
  z.strictObject({ kind: z.literal('controlsColorsPair'), colorA: ColorSchema, colorB: ColorSchema }),
  z.strictObject({ kind: z.literal('battlefieldLandsAtLeast'), count: z.int().min(1).max(30) }),
  z.strictObject({ kind: z.literal('graveyardCreaturesAtLeast'), count: z.int().min(1).max(30) }),
  z.strictObject({
    kind: z.literal('lifeAtMost'),
    amount: z.int().min(1).max(40),
    who: z.enum(['you', 'eachPlayer', 'activePlayer']),
  }),
  z.strictObject({ kind: z.literal('moreLifeThanOpponent') }),
  z.strictObject({ kind: z.literal('lifeGreaterThanStarting') }),
  z.strictObject({
    kind: z.literal('selfCountersAtLeast'),
    counter: CounterKindSchema,
    count: z.int().min(1).max(30),
  }),
  z.strictObject({ kind: z.literal('didntPlayLandThisTurn') }),
  z.strictObject({ kind: z.literal('didntCastSpellThisTurn'), who: z.enum(['you', 'activePlayer']) }),
  z.strictObject({ kind: z.literal('castSpellsThisTurnAtLeast'), count: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('anyPlayerLostLifeThisTurnAtLeast'), amount: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal('playerOtherThanYouLostLifeThisTurn') }),
  z.strictObject({ kind: z.literal('youGainedLifeThisTurn') }),
  z.strictObject({ kind: z.literal('creatureDiedThisTurn') }),
  z.strictObject({ kind: z.literal('cardLeftYourGraveyardThisTurn') }),
  z.strictObject({ kind: z.literal('enchantmentPutIntoGraveyardThisTurn') }),
  z.strictObject({ kind: z.literal('descendedThisTurn') }),
  z.strictObject({ kind: z.literal('noCreatureAttackedThisTurn') }),
  z.strictObject({
    kind: z.literal('subtypeAttackedOrEnteredThisTurn'),
    subtype: z.string().regex(SUBTYPE_PATTERN),
  }),
  z.strictObject({ kind: z.literal('selfDealtDamageThisTurn') }),
  z.strictObject({ kind: z.literal('selfAttackedOrBlockedThisTurn') }),
  z.strictObject({ kind: z.literal('isMonarch') }),
  z.strictObject({
    kind: z.literal('activePlayerHandEmptyAndSelfCountersAtLeast'),
    counter: CounterKindSchema,
    count: z.int().min(1).max(10),
  }),
  z.strictObject({
    kind: z.literal('activePlayerIsOpponentAndHandAtLeast'),
    count: z.int().min(1).max(20),
  }),
]);

const StepOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('gainLife'),
    amount: z.int().min(1).max(20),
    who: z.enum(['you', 'activePlayer']).optional(),
  }),
  z.strictObject({
    kind: z.literal('loseLife'),
    amount: z.int().min(1).max(20),
    who: z.enum(['you', 'activePlayer', 'targetPlayer']),
    may: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('dealDamage'),
    amount: z.int().min(1).max(20).optional(),
    amountSource: z.enum(['fixed', 'selfPower']).optional(),
    to: z.enum([
      'you',
      'activePlayer',
      'eachOpponent',
      'targetOpponentOrPlaneswalker',
      'targetPlayerOrPlaneswalker',
    ]),
  }),
  z.strictObject({
    kind: z.literal('draw'),
    amount: z.int().min(1).max(10),
    who: z.enum(['you', 'activePlayer']).optional(),
    may: z.literal(true).optional(),
    alsoLoseLife: z.int().min(1).max(10).optional(),
  }),
  z.strictObject({
    kind: z.literal('putCounter'),
    counter: CounterKindSchema,
    amount: z.int().min(1).max(10),
    targetKind: z.enum(['self', 'targetCreatureYouControl', 'planeswalkerSubtype']),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    may: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('winGame') }),
  z.strictObject({ kind: z.literal('transformSelf') }),
  z.strictObject({ kind: z.literal('sacrificeSelfAndExtraTurn') }),
  z.strictObject({ kind: z.literal('sacrificeSelfAndDestroyAllLands') }),
  z.strictObject({ kind: z.literal('sacrificeSelfAndTargetOpponentDiscardsHand') }),
  z.strictObject({ kind: z.literal('sacrificeSelfAndReturnLinkedExiled') }),
  z.strictObject({
    kind: z.literal('returnFromGraveyardToHand'),
    scope: z.enum(['selfCard', 'targetCreatureCard']),
    may: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('shuffleSelfIntoLibrary') }),
  z.strictObject({
    kind: z.literal('grantKeywordUntilEot'),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('animateSelfUntilEot'),
    power: z.int().min(0).max(20),
    toughness: z.int().min(1).max(20),
    subtype: z.string().regex(SUBTYPE_PATTERN),
    keyword: GrantableKeywordSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('createToken'),
    power: z.int().min(0).max(20),
    toughness: z.int().min(1).max(20),
    color: ColorSchema,
    subtype: z.string().regex(SUBTYPE_PATTERN),
    who: z.enum(['you', 'activePlayer']),
  }),
  z.strictObject({ kind: z.literal('activePlayerSacrificesCreature') }),
  z.strictObject({ kind: z.literal('gainLifeAndDistributeCountersEqualToDeaths') }),
  z.strictObject({ kind: z.literal('distributeCountersEqualToLifeGained') }),
]);

function renderPredicate(pred: z.infer<typeof StepPredicateSchema>, src: string): string {
  switch (pred.kind) {
    case 'selfTapped':
      return `${src} is tapped`;
    case 'selfUntapped':
      return `${src} is untapped`;
    case 'handAtLeast': {
      const subj =
        pred.who === 'you' ? 'you have' : pred.who === 'opponent' ? 'an opponent has' : 'that player has';
      return `${subj} ${numberWord(pred.count)} or more cards in hand`;
    }
    case 'handAtMost': {
      const subj =
        pred.who === 'you' ? 'you have' : pred.who === 'opponent' ? 'an opponent has' : 'that player has';
      return pred.count === 0
        ? `${subj} no cards in hand`
        : `${subj} ${numberWord(pred.count)} or fewer cards in hand`;
    }
    case 'moreCardsInHandThanEachOpponent':
      return 'you have more cards in hand than each opponent';
    case 'controlsAtLeast': {
      const subj = pred.who === 'you' ? 'you control' : 'that player controls';
      const what = pred.subtype ?? pred.cardType ?? 'permanent';
      if (pred.count === 1) return `${subj} ${withIndefiniteArticle(what)}`;
      return `${subj} ${numberWord(pred.count)} or more ${what}s${pred.distinctNames ? ' with different names' : ''}`;
    }
    case 'controlsNoCreatures':
      return 'you control no creatures';
    case 'controlsNoOtherPermanentsAndEmptyHand':
      return `you control no permanents other than ${src} and have no cards in hand`;
    case 'controlsEnchantedCreature':
      return 'you control an enchanted creature';
    case 'controlsCreatureWithGreatestPower':
      return 'you control a creature with the greatest power among creatures on the battlefield';
    case 'controlsMoreLandsThanEachOtherPlayer':
      return 'that player controls more lands than each other player';
    case 'controlsNonblackNonland':
      return 'that player controls a nonblack, nonland permanent';
    case 'controlsBasicLandTypesAtLeast':
      return `there are ${numberWord(pred.count)} or more basic land types among lands that player controls`;
    case 'controlsColorsPair':
      return `you control a ${COLOR_WORDS[pred.colorA]} or ${COLOR_WORDS[pred.colorB]} permanent`;
    case 'battlefieldLandsAtLeast':
      return `there are ${numberWord(pred.count)} or more lands on the battlefield`;
    case 'graveyardCreaturesAtLeast':
      return `${numberWord(pred.count)} or more creature cards are in your graveyard`;
    case 'lifeAtMost': {
      const subj =
        pred.who === 'you' ? 'you have' : pred.who === 'eachPlayer' ? 'each player has' : 'that player has';
      return `${subj} ${String(pred.amount)} or less life`;
    }
    case 'moreLifeThanOpponent':
      return 'you have more life than an opponent';
    case 'lifeGreaterThanStarting':
      return 'your life total is greater than your starting life total';
    case 'selfCountersAtLeast':
      return `${src} has ${numberWord(pred.count)} or more ${COUNTER_DECLARATIONS[pred.counter].printName} counters on it`;
    case 'didntPlayLandThisTurn':
      return "you didn't play a land this turn";
    case 'didntCastSpellThisTurn':
      return `${pred.who === 'you' ? 'you' : 'that player'} didn't cast a spell this turn`;
    case 'castSpellsThisTurnAtLeast':
      return `you've cast ${numberWord(pred.count)} or more spells this turn`;
    case 'anyPlayerLostLifeThisTurnAtLeast':
      return `a player lost ${String(pred.amount)} or more life this turn`;
    case 'playerOtherThanYouLostLifeThisTurn':
      return 'a player other than you lost life this turn';
    case 'youGainedLifeThisTurn':
      return 'you gained life this turn';
    case 'creatureDiedThisTurn':
      return 'a creature died this turn';
    case 'cardLeftYourGraveyardThisTurn':
      return 'a card left your graveyard this turn';
    case 'enchantmentPutIntoGraveyardThisTurn':
      return 'an enchantment was put into your graveyard from the battlefield this turn';
    case 'descendedThisTurn':
      return 'you descended this turn';
    case 'noCreatureAttackedThisTurn':
      return 'no creatures attacked this turn';
    case 'subtypeAttackedOrEnteredThisTurn':
      return `you attacked with ${withIndefiniteArticle(pred.subtype)} this turn or ${withIndefiniteArticle(pred.subtype)} entered the battlefield under your control this turn`;
    case 'selfDealtDamageThisTurn':
      return `${src} was dealt damage this turn`;
    case 'selfAttackedOrBlockedThisTurn':
      return `${src} attacked or blocked this turn`;
    case 'isMonarch':
      return "you're the monarch";
    case 'activePlayerHandEmptyAndSelfCountersAtLeast':
      return `that player has no cards in hand and ${src} has ${numberWord(pred.count)} or more ${COUNTER_DECLARATIONS[pred.counter].printName} counters on it`;
    case 'activePlayerIsOpponentAndHandAtLeast':
      return `the player is your opponent and has ${numberWord(pred.count)} or more cards in hand`;
  }
}

function renderOutcome(outcome: z.infer<typeof StepOutcomeSchema>, src: string): string {
  switch (outcome.kind) {
    case 'gainLife':
      return `${outcome.who === 'activePlayer' ? 'they gain' : 'you gain'} ${String(outcome.amount)} life`;
    case 'loseLife': {
      const subj =
        outcome.who === 'activePlayer'
          ? 'that player loses'
          : outcome.who === 'targetPlayer'
            ? 'target player loses'
            : 'you lose';
      return outcome.may
        ? `you may have ${outcome.who === 'activePlayer' ? 'that player' : 'target player'} lose ${String(outcome.amount)} life`
        : `${subj} ${String(outcome.amount)} life`;
    }
    case 'dealDamage': {
      const amt =
        outcome.amountSource === 'selfPower'
          ? 'damage equal to its power'
          : `${String(outcome.amount ?? 1)} damage`;
      const dest =
        outcome.to === 'you'
          ? 'to you'
          : outcome.to === 'activePlayer'
            ? 'to that player'
            : outcome.to === 'eachOpponent'
              ? 'to each opponent'
              : outcome.to === 'targetOpponentOrPlaneswalker'
                ? 'to target opponent or planeswalker'
                : 'to target player or planeswalker';
      return `${src} deals ${amt} ${dest}`;
    }
    case 'draw': {
      const who = outcome.who === 'activePlayer' ? 'that player' : 'you';
      const drawPhrase =
        outcome.amount === 1
          ? `${who} ${outcome.may ? 'may ' : ''}draw${outcome.who === 'activePlayer' && !outcome.may ? 's' : ''} a card`
          : `${who} ${outcome.may ? 'may ' : ''}draw${outcome.who === 'activePlayer' && !outcome.may ? 's' : ''} ${numberWord(outcome.amount)} cards`;
      return outcome.alsoLoseLife !== undefined
        ? `you lose ${String(outcome.alsoLoseLife)} life and ${drawPhrase}`
        : drawPhrase;
    }
    case 'putCounter': {
      const cName = COUNTER_DECLARATIONS[outcome.counter].printName;
      const qty =
        outcome.amount === 1
          ? withIndefiniteArticle(`${cName} counter`)
          : `${numberWord(outcome.amount)} ${cName} counters`;
      const dest =
        outcome.targetKind === 'self'
          ? `on ${src}`
          : outcome.targetKind === 'planeswalkerSubtype'
            ? `on a ${outcome.subtype ?? 'Liliana'} planeswalker you control`
            : 'on target creature you control';
      return `${outcome.may ? 'you may ' : ''}put ${qty} ${dest}`;
    }
    case 'winGame':
      return 'you win the game';
    case 'transformSelf':
      return `transform ${src}`;
    case 'sacrificeSelfAndExtraTurn':
      return `sacrifice ${src} and take an extra turn after this one`;
    case 'sacrificeSelfAndDestroyAllLands':
      return `sacrifice ${src} and destroy all lands`;
    case 'sacrificeSelfAndTargetOpponentDiscardsHand':
      return `sacrifice ${src} and target opponent discards their hand`;
    case 'sacrificeSelfAndReturnLinkedExiled':
      return `sacrifice ${src} and return all cards exiled with it to the battlefield under your control`;
    case 'returnFromGraveyardToHand':
      return outcome.scope === 'selfCard'
        ? `${outcome.may ? 'you may ' : ''}return this card from your graveyard to your hand`
        : `${outcome.may ? 'you may ' : ''}return target creature card from your graveyard to your hand`;
    case 'shuffleSelfIntoLibrary':
      return `its owner shuffles ${src} into their library`;
    case 'grantKeywordUntilEot':
      return `${src} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[outcome.keyword]} until end of turn`;
    case 'animateSelfUntilEot':
      return `${src} becomes a ${String(outcome.power)}/${String(outcome.toughness)} ${outcome.subtype} creature${outcome.keyword ? ` with ${GRANTABLE_KEYWORD_PRINT_NAMES[outcome.keyword]}` : ''} in addition to its other types until end of turn`;
    case 'createToken':
      return `${outcome.who === 'activePlayer' ? 'that player creates' : 'create'} a ${String(outcome.power)}/${String(outcome.toughness)} ${COLOR_WORDS[outcome.color]} ${outcome.subtype} creature token`;
    case 'activePlayerSacrificesCreature':
      return 'that player sacrifices a creature of their choice';
    case 'gainLifeAndDistributeCountersEqualToDeaths':
      return 'you gain that much life and distribute that many +1/+1 counters among any number of creatures you control';
    case 'distributeCountersEqualToLifeGained':
      return 'distribute up to that many +1/+1 counters among any number of other target creatures';
  }
}

export const pareto34aTriggerStepFamily = [
  /** 1. CR 603.4 / 603.2: Conditional step-triggered action (intervening-if, inline-if, if-otherwise). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('stepConditionalAction'),
      predicate: StepPredicateSchema,
      action: StepOutcomeSchema,
      fallbackAction: StepOutcomeSchema.optional(),
      placement: z.enum(['interveningIf', 'inlineIf', 'thenIf']),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const pred = renderPredicate(effect.predicate, src);
      const act = renderOutcome(effect.action, src);
      const fb = effect.fallbackAction ? renderOutcome(effect.fallbackAction, src) : undefined;
      if (effect.placement === 'inlineIf') {
        const base = `${cap(act)} if ${pred}.`;
        return fb ? `${base} Otherwise, ${fb}.` : base;
      }
      if (effect.placement === 'thenIf') {
        return fb ? `${cap(fb)}. If ${pred}, ${act}.` : `If ${pred}, ${act}.`;
      }
      const base = `If ${pred}, ${act}.`;
      return fb ? `${base} Otherwise, ${fb}.` : base;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [...HAND_TARGETS], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 2. CR 603.2: Active-player / each-player / each-opponent step scaling, tax & punishment actions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('stepActivePlayerAction'),
      mode: z.enum([
        'millEqualToHand',
        'sacrificeChoice',
        'destroyNonartifactCreature',
        'damageEqualToCount',
        'loseLifeEqualToCount',
        'damageUnless',
        'bouncePermanentUnlessPayLife',
        'payManaOrLifeGainControlSelf',
        'addManaKeepUntilEot',
        'loseLifeAndPutCounterOnTarget',
        'putCounterOnTargetCreature',
        'bounceCreaturesPowerGreaterThanHand',
        'tapSubtypeLandsAndDamage',
        'eachOpponentLosesLifeUnlessDiscards',
        'activePlayerCreatesAttackingToken',
        'drawAdditionalWithSpellTax',
        'targetOpponentGainsControlSelf',
      ]),
      amount: z.int().min(1).max(20).optional(),
      secondaryAmount: z.int().min(1).max(20).optional(),
      countKind: z
        .enum([
          'swamps',
          'snowLands',
          'untappedLands',
          'chosenColorNontoken',
          'handSize',
          'handDiffOpponentMinusYou',
          'handDiffYouMinusOpponent',
          'lifeLostThisTurn',
        ])
        .optional(),
      unlessKind: z
        .enum(['payManaOrMana', 'controlTwoBasicLands', 'opponentDealtDamageThisTurn', 'handSizeThreeOrFour'])
        .optional(),
      recipient: z.enum(['you', 'activePlayer', 'eachOpponent', 'targetOpponent', 'eachPlayer']).optional(),
      mana: ManaCostSchema.optional(),
      manaAlt: ManaCostSchema.optional(),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      color: ColorSchema.optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(1).max(20).optional(),
      sacrificeFilter: z.enum(['artifactCreatureOrLand', 'creature', 'nonland', 'permanent']).optional(),
      alsoGainLife: z.literal(true).optional(),
      may: z.literal(true).optional(),
      monarchEnhanced: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'millEqualToHand':
          return 'That player mills X cards, where X is the number of cards in their hand.';
        case 'sacrificeChoice':
          return `That player sacrifices ${effect.sacrificeFilter === 'artifactCreatureOrLand' ? 'an artifact, creature, or land' : 'a permanent'} of their choice.`;
        case 'destroyNonartifactCreature':
          return "Destroy target nonartifact creature that player controls of their choice. It can't be regenerated.";
        case 'damageEqualToCount':
          return `${cap(src)} deals damage to ${effect.recipient === 'targetOpponent' ? 'target opponent' : 'that player'} equal to the counted value.`;
        case 'loseLifeEqualToCount': {
          const who =
            effect.recipient === 'you'
              ? 'You lose'
              : effect.recipient === 'eachOpponent'
                ? 'Each opponent loses'
                : 'That player loses';
          return `${who} life equal to the counted value.${effect.alsoGainLife ? ' You gain life equal to the life lost this way.' : ''}`;
        }
        case 'damageUnless':
          return `${cap(src)} deals ${String(effect.amount ?? 1)} damage to ${effect.recipient === 'eachPlayer' ? 'each player' : 'that player'} unless the condition is met.`;
        case 'bouncePermanentUnlessPayLife':
          return `That player returns a permanent they control to its owner's hand unless they pay ${String(effect.amount ?? 2)} life.`;
        case 'payManaOrLifeGainControlSelf':
          return `That player may pay ${effect.mana ? formatManaCost(effect.mana) : '{R}{R}'} or ${String(effect.amount ?? 2)} life. If they do, they gain control of ${src}.`;
        case 'addManaKeepUntilEot':
          return `That player adds ${effect.mana ? formatManaCost(effect.mana) : '{G}{G}{G}'}. Until end of turn, they don't lose this mana as steps and phases end.`;
        case 'loseLifeAndPutCounterOnTarget':
          return `That player loses ${String(effect.amount ?? 1)} life and you put a ${COUNTER_DECLARATIONS[effect.counter ?? 'minusOneMinusOne'].printName} counter on up to one target creature they control.`;
        case 'putCounterOnTargetCreature':
          return `That player ${effect.may ? 'may put' : 'puts'} a ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counter on target creature.`;
        case 'bounceCreaturesPowerGreaterThanHand':
          return "Return to its owner's hand each creature that player controls with power greater than the number of cards in their hand.";
        case 'tapSubtypeLandsAndDamage':
          return `Tap all untapped ${effect.subtype ?? 'Island'}s that player controls and ${src} deals X damage to that player, where X is the number tapped this way.`;
        case 'eachOpponentLosesLifeUnlessDiscards':
          return `Each opponent loses ${String(effect.amount ?? 3)} life unless they discard ${numberWord(effect.secondaryAmount ?? 1)} card.`;
        case 'activePlayerCreatesAttackingToken':
          return `That player creates a ${String(effect.power ?? 1)}/${String(effect.toughness ?? 1)} ${COLOR_WORDS[effect.color ?? 'R']} ${effect.subtype ?? 'Goblin'} creature token.`;
        case 'drawAdditionalWithSpellTax':
          return `That player may draw an additional card. If they do, spells they cast this turn cost {${String(effect.amount ?? 2)}} more to cast.`;
        case 'targetOpponentGainsControlSelf':
          return `Target opponent gains control of ${src}.`;
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [...HAND_TARGETS], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** 3. CR 603.2 / 603.12 / 118.12: Optional-cost / unless / reflexive step trigger actions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('stepOptionalCostAction'),
      costKind: z.enum([
        'payMana',
        'payEnergy',
        'removeCounterFromSelf',
        'sacrifice',
        'exileFromGraveyard',
        'blight',
        'tapUntapped',
        'discardCard',
        'opponentMayExileFromGraveyard',
        'exileTargetArtifactOrEnchantment',
        'gainControlTargetPermanentUntilEot',
        'payXLifeOpponentsDealtCombatDamage',
        'payXManaLifeGainedThisTurn',
      ]),
      mana: ManaCostSchema.optional(),
      life: z.int().min(1).max(20).optional(),
      amount: z.int().min(1).max(20).optional(),
      counter: CounterKindSchema.optional(),
      sacrificeFilter: z
        .enum([
          'creature',
          'otherCreature',
          'nonartifactCreature',
          'artifact',
          'artifactEnchantmentOrToken',
          'self',
        ])
        .optional(),
      graveyardFilter: z.enum(['any', 'land', 'creature']).optional(),
      anyGraveyard: z.literal(true).optional(),
      ifDoKind: z.enum([
        'none',
        'transformSelf',
        'gainLife',
        'putCounterSelf',
        'putCounterTarget',
        'supportN',
        'dealDamageFixed',
        'dealDamageShrines',
        'dealDamageDiscardedCardTypes',
        'destroyCreatureToughnessAtMostShrines',
        'returnGraveyardCreatureMaxPower',
        'returnLinkedExiledToBattlefield',
        'grantKeywordTargetUntilEot',
        'drawFixed',
        'drawX',
        'putCounterSelfAndImpulseExile',
        'searchBasicLandToHandSkipDraw',
        'searchSubtypeToHand',
        'untapAndHasteTarget',
        'opponentGainsControlSelf',
      ]),
      ifDontKind: z
        .enum(['tapSelf', 'tapSelfAndDamageYou', 'loseLife', 'sacrificeSelf', 'mayDraw'])
        .optional(),
      outcomeAmount: z.int().min(1).max(20).optional(),
      outcomeCounter: CounterKindSchema.optional(),
      outcomeKeyword: GrantableKeywordSchema.optional(),
      outcomeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      reflexive: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const link = effect.reflexive ? 'When you do' : 'If you do';
      const costText =
        effect.costKind === 'payMana'
          ? `you may pay ${effect.mana ? formatManaCost(effect.mana) : '{1}'}${effect.life ? ` and ${String(effect.life)} life` : ''}`
          : effect.costKind === 'payEnergy'
            ? `tap ${src} unless you pay ${'{E}'.repeat(effect.amount ?? 1)}`
            : effect.costKind === 'removeCounterFromSelf'
              ? `you may remove a ${COUNTER_DECLARATIONS[effect.counter ?? 'charge'].printName} counter from ${src}`
              : effect.costKind === 'sacrifice'
                ? `you may sacrifice a ${effect.sacrificeFilter ?? 'creature'}`
                : effect.costKind === 'exileFromGraveyard'
                  ? `you may exile ${numberWord(effect.amount ?? 1)} card from your graveyard`
                  : effect.costKind === 'blight'
                    ? `you may blight ${String(effect.amount ?? 1)}`
                    : effect.costKind === 'tapUntapped'
                      ? `you may tap ${numberWord(effect.amount ?? 2)} untapped creatures and/or Treasures you control`
                      : effect.costKind === 'discardCard'
                        ? 'you may discard a card'
                        : effect.costKind === 'opponentMayExileFromGraveyard'
                          ? 'target opponent may exile a card from their graveyard'
                          : effect.costKind === 'exileTargetArtifactOrEnchantment'
                            ? 'you may exile target artifact or enchantment'
                            : effect.costKind === 'gainControlTargetPermanentUntilEot'
                              ? 'you may gain control of target permanent until end of turn'
                              : effect.costKind === 'payXLifeOpponentsDealtCombatDamage'
                                ? 'you may pay X life, where X is the number of opponents that were dealt combat damage this turn'
                                : 'you may pay {X}, where X is at most the life you gained this turn';
      const outAmt = effect.outcomeAmount ?? 1;
      const outCounter = COUNTER_DECLARATIONS[effect.outcomeCounter ?? 'plusOnePlusOne'].printName;
      const outCounterPhrase =
        outAmt === 1
          ? `${/^[aeiou]/iu.test(outCounter) ? 'an' : 'a'} ${outCounter} counter`
          : `${numberWord(outAmt)} ${outCounter} counters`;
      const targetPhrase = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      const renderIfDont = (kind: NonNullable<typeof effect.ifDontKind>): string => {
        switch (kind) {
          case 'tapSelf':
            return `tap ${src}`;
          case 'tapSelfAndDamageYou':
            return `tap ${src} and it deals ${String(outAmt)} damage to you`;
          case 'loseLife':
            return `you lose ${String(outAmt)} life`;
          case 'sacrificeSelf':
            return `sacrifice ${src}`;
          case 'mayDraw':
            return 'you may draw a card';
        }
      };
      const renderIfDo = (kind: Exclude<typeof effect.ifDoKind, 'none'>): string => {
        switch (kind) {
          case 'transformSelf':
            return `transform ${src}`;
          case 'gainLife':
            return `you gain ${String(outAmt)} life`;
          case 'putCounterSelf':
            return `put ${outCounterPhrase} on ${src}`;
          case 'putCounterTarget':
            return `put ${outCounterPhrase} on ${targetPhrase}`;
          case 'supportN':
            return `support ${String(outAmt)}`;
          case 'dealDamageFixed':
            return `${src} deals ${String(outAmt)} damage to ${targetPhrase}`;
          case 'dealDamageShrines':
            return `${src} deals damage equal to the number of Shrines you control to ${targetPhrase}`;
          case 'dealDamageDiscardedCardTypes':
            return `${src} deals damage equal to the number of card types among cards in your graveyard to ${targetPhrase}`;
          case 'destroyCreatureToughnessAtMostShrines':
            return 'destroy target creature with toughness less than or equal to the number of Shrines you control';
          case 'returnGraveyardCreatureMaxPower':
            return `return target creature card with power ${String(outAmt)} or less from your graveyard to the battlefield`;
          case 'returnLinkedExiledToBattlefield':
            return 'return the exiled card to the battlefield under your control';
          case 'grantKeywordTargetUntilEot':
            return `${targetPhrase} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.outcomeKeyword ?? 'flying']} until end of turn`;
          case 'drawFixed':
            return `draw ${outAmt === 1 ? 'a card' : `${numberWord(outAmt)} cards`}`;
          case 'drawX':
            return 'draw X cards';
          case 'putCounterSelfAndImpulseExile':
            return `put ${outCounterPhrase} on ${src} and exile the top card of your library. You may play that card this turn`;
          case 'searchBasicLandToHandSkipDraw':
            return 'search your library for a basic land card, reveal it, put it into your hand, then shuffle. Skip your draw step this turn';
          case 'searchSubtypeToHand': {
            const sub = effect.outcomeSubtype ?? 'creature';
            const art = /^[aeiou]/iu.test(sub) ? 'an' : 'a';
            return `search your library for ${art} ${sub} card, reveal it, put it into your hand, then shuffle`;
          }
          case 'untapAndHasteTarget':
            return `untap ${targetPhrase}. It gains haste until end of turn`;
          case 'opponentGainsControlSelf':
            return `its controller gains control of ${src}`;
        }
      };
      if (effect.ifDoKind === 'none') {
        return effect.ifDontKind !== undefined
          ? `${cap(costText)}. If you don't, ${renderIfDont(effect.ifDontKind)}.`
          : `${cap(costText)}.`;
      }
      const doClause = `${link}, ${renderIfDo(effect.ifDoKind)}.`;
      const dontClause =
        effect.ifDontKind !== undefined ? ` If you don't, ${renderIfDont(effect.ifDontKind)}.` : '';
      return `${cap(costText)}. ${doClause}${dontClause}`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [...HAND_TARGETS], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 4. CR 603.2: Scaling mana, life, counters, combat buffs, animation, flicker, graveyard/exile return, and mill/draw step actions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('stepBoardAndResourceAction'),
      mode: z.enum([
        'addManaForCount',
        'addRestrictedMana',
        'scalingDiscard',
        'scalingDrain',
        'scalingDrawThenDiscard',
        'putCounterEachControlledCreatureAndUntap',
        'putCounterForCreaturesDiedThisTurn',
        'putCounterSelfThenDrawPerCounter',
        'putCountersTargetEqualLifeGainedPlusOne',
        'putCountersTargetAndOpponentTarget',
        'putCounterTargetAndMaybeTransform',
        'distributeCountersAndMonarchDouble',
        'moveAnyNumberCountersFromSelf',
        'pumpSubtypesAndDebuffOpponents',
        'animateOtherSubtypeUntilEot',
        'animateTargetArtifactWithCounters',
        'attachAllOwnedToTarget',
        'flickerTarget',
        'returnFromGraveyardFiltered',
        'returnLinkedExiledToHand',
        'millAndDrawForLands',
        'dealDamageEqualToSelfCounters',
        'mayDealFixedDamage',
        'destroyLowestManaValue',
        'damageLeastToughness',
        'millAndMaybePayToHand',
        'randomGraveyardToBattlefieldOrHand',
        'lookTopOpponentLibraryMayBottom',
        'combatForceAndPrevent',
        'destroyUntappedDidntAttack',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-20).max(20).optional(),
      toughness: z.int().min(-20).max(20).optional(),
      oppPower: z.int().min(-20).max(0).optional(),
      oppToughness: z.int().min(-20).max(0).optional(),
      mana: ManaCostSchema.optional(),
      manaAlt: ManaCostSchema.optional(),
      anyOneColor: z.literal(true).optional(),
      spendRestriction: z.enum(['noSpells', 'instantsAndSorceries', 'notFromHand']).optional(),
      countKind: z
        .enum(['subtype', 'creaturesPower4OrGreater', 'opponentsLostLifeThisTurn', 'opponentSubtype'])
        .optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      counter: CounterKindSchema.optional(),
      destination: z.enum(['battlefield', 'hand']).optional(),
      attachKind: z.enum(['equipment', 'aurasAndEquipment']).optional(),
      onEachControlled: z.literal(true).optional(),
      all: z.literal(true).optional(),
      alsoDraw: z.literal(true).optional(),
      may: z.literal(true).optional(),
      life: z.int().min(1).max(20).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'addManaForCount': {
          const manaText = effect.anyOneColor
            ? 'one mana of any color'
            : effect.mana !== undefined
              ? formatManaCost(effect.mana)
              : 'one mana';
          if (effect.countKind === 'creaturesPower4OrGreater') {
            return `Add ${manaText} for each creature you control with power 4 or greater.`;
          }
          if (effect.countKind === 'opponentsLostLifeThisTurn') {
            return `If an opponent lost life this turn, add ${manaText}.`;
          }
          if (effect.countKind === 'opponentSubtype') {
            return `Add ${manaText} for each ${effect.subtype ?? 'Island'} your opponents control.`;
          }
          return `Add ${manaText} for each ${effect.subtype ?? 'Shrine'} you control.`;
        }
        case 'addRestrictedMana':
          return `${effect.may ? 'You may add' : 'Add'} ${effect.mana ? formatManaCost(effect.mana) : '{C}{C}'}.`;
        case 'scalingDiscard':
          return `Target opponent discards a card for each ${effect.subtype ?? 'Shrine'} you control.`;
        case 'scalingDrain':
          return `Each opponent loses X life and you gain X life, where X is the number of ${effect.subtype ?? 'Shrine'}s you control.`;
        case 'scalingDrawThenDiscard':
          return `You may draw X cards, where X is the number of ${effect.subtype ?? 'Shrine'}s you control. If you do, discard a card.`;
        case 'putCounterEachControlledCreatureAndUntap':
          return `Put a ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counter on each creature you control. Untap those creatures.`;
        case 'putCounterForCreaturesDiedThisTurn':
          return `Put a ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counter on ${effect.onEachControlled ? 'each creature you control' : src} for each creature that died under your control this turn.`;
        case 'putCounterSelfThenDrawPerCounter':
          return `Put a ${COUNTER_DECLARATIONS[effect.counter ?? 'charge'].printName} counter on ${src}, then draw a card for each ${COUNTER_DECLARATIONS[effect.counter ?? 'charge'].printName} counter on ${src}.`;
        case 'putCountersTargetEqualLifeGainedPlusOne':
          return 'Put X +1/+1 counters on target creature you control, where X is one plus the amount of life you gained this turn.';
        case 'putCountersTargetAndOpponentTarget':
          return `Put ${numberWord(effect.amount ?? 3)} +1/+1 counters on target creature you control and ${numberWord(effect.amount ?? 3)} +1/+1 counters on target creature an opponent controls.`;
        case 'putCounterTargetAndMaybeTransform':
          return `Put a +1/+1 counter on target creature you control. Then if that creature has ${numberWord(effect.amount ?? 3)} or more +1/+1 counters on it, transform ${src}.`;
        case 'distributeCountersAndMonarchDouble':
          return `Distribute ${numberWord(effect.amount ?? 2)} +1/+1 counters among up to two target creatures. Then if you're the monarch, double the number of +1/+1 counters on each creature you control.`;
        case 'moveAnyNumberCountersFromSelf':
          return `You may move any number of +1/+1 counters from ${src} onto other creatures.`;
        case 'pumpSubtypesAndDebuffOpponents': {
          const fmtDelta = (n: number) => (n >= 0 ? `+${String(n)}` : String(n));
          const subs = effect.subtypes ?? (effect.subtype !== undefined ? [effect.subtype] : []);
          const teamSubject = subs.length > 0 ? `Other ${subs.join(' and ')} creatures` : 'Other creatures';
          const p = fmtDelta(effect.power ?? 2);
          const t = fmtDelta(effect.toughness ?? 2);
          const ownClause = `${teamSubject} you control get ${p}/${t} until end of turn.`;
          if (effect.oppPower === undefined && effect.oppToughness === undefined) return ownClause;
          const op = fmtDelta(effect.oppPower ?? -1);
          const ot = fmtDelta(effect.oppToughness ?? -1);
          return `${ownClause} Creatures your opponents control get ${op}/${ot} until end of turn.`;
        }
        case 'animateOtherSubtypeUntilEot':
          return `Other ${effect.subtype ?? 'Clue'}s you control become ${String(effect.power ?? 6)}/${String(effect.toughness ?? 6)} creatures in addition to their other types until end of turn.`;
        case 'animateTargetArtifactWithCounters':
          return `You may have target noncreature artifact you control become a 0/0 artifact creature. If you do, put ${numberWord(effect.amount ?? 4)} +1/+1 counters on it.`;
        case 'attachAllOwnedToTarget':
          return `You may attach any number of ${effect.attachKind === 'aurasAndEquipment' ? 'Auras and Equipment' : 'Equipment'} you control to target creature.`;
        case 'flickerTarget':
          return "Exile up to one target artifact or creature you control, then return that card to the battlefield under its owner's control.";
        case 'returnFromGraveyardFiltered': {
          const dest = effect.destination === 'battlefield' ? 'the battlefield' : 'your hand';
          const count = effect.amount ?? 1;
          const subs = effect.subtypes ?? (effect.subtype !== undefined ? [effect.subtype] : []);
          const plural = count === 1 ? '' : 's';
          const noun =
            subs.length > 0
              ? `${subs.join(' or ')} card${plural}`
              : effect.power !== undefined
                ? `creature card${plural} with power ${String(effect.power)} or less`
                : `creature card${plural}`;
          const countPrefix = count === 1 ? 'a' : `up to ${numberWord(count)}`;
          const counterClause =
            effect.destination === 'battlefield' && effect.counter !== undefined
              ? ` with a ${COUNTER_DECLARATIONS[effect.counter].printName} counter on it`
              : '';
          return `Return ${countPrefix} ${noun} from your graveyard to ${dest}${counterClause}.`;
        }
        case 'returnLinkedExiledToHand':
          return `${effect.may ? 'You may put' : 'Return'} ${effect.all ? 'all cards' : 'a card'} you own exiled with ${src} into your hand${effect.alsoDraw ? ', then draw a card' : ''}.`;
        case 'millAndDrawForLands':
          return `Target opponent mills ${numberWord(effect.amount ?? 3)} cards, then you draw a card for each land card put into their graveyard this way.`;
        case 'dealDamageEqualToSelfCounters':
          return `You may have ${src} deal damage equal to the number of ${COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName} counters on it to target player or planeswalker.`;
        case 'mayDealFixedDamage':
          return `You may have ${src} deal ${String(effect.amount ?? 1)} damage to target player or planeswalker.`;
        case 'destroyLowestManaValue':
          return 'Destroy target nonland permanent with the lowest mana value.';
        case 'damageLeastToughness':
          return `${cap(src)} deals ${String(effect.amount ?? 2)} damage to the creature with the least toughness.`;
        case 'millAndMaybePayToHand':
          return `Mill ${numberWord(effect.amount ?? 3)} cards. Then you may pay ${effect.mana ? formatManaCost(effect.mana) : '{1}'} and ${String(effect.life ?? 3)} life. If you do, put a card from among those cards into your hand.`;
        case 'randomGraveyardToBattlefieldOrHand':
          return "Choose a card at random in your graveyard. If it's a creature card, put it onto the battlefield. Otherwise, put it into your hand.";
        case 'lookTopOpponentLibraryMayBottom':
          return "You may look at the top card of target opponent's library. If you do, you may put that card on the bottom of that player's library.";
        case 'combatForceAndPrevent':
          return "Up to one target creature attacks or blocks this combat if able and up to one target creature can't attack or block this combat.";
        case 'destroyUntappedDidntAttack':
          return "Destroy all untapped creatures that didn't attack this turn.";
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [...HAND_TARGETS], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 5. CR 603.7: Delayed step triggers created by resolving spells (end step / next main phase). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('delayedStepTriggerAction'),
      mode: z.enum([
        'extraTurnThenLoseAtEndStep',
        'exileGraveyardAtNextEndStep',
        'exileTargetReturnAtNextEndStep',
        'counterSpellAddManaAtNextMain',
      ]),
      amount: z.int().min(1).max(20).optional(),
      withCounter: CounterKindSchema.optional(),
      anyColor: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'extraTurnThenLoseAtEndStep':
          return "Take an extra turn after this one. At the beginning of that turn's end step, you lose the game.";
        case 'exileGraveyardAtNextEndStep':
          return `At the beginning of the next end step, exile ${numberWord(effect.amount ?? 7)} cards from your graveyard.`;
        case 'exileTargetReturnAtNextEndStep':
          return `Exile target creature. At the beginning of the next end step, return that card to the battlefield under its owner's control${effect.withCounter ? ` with a ${COUNTER_DECLARATIONS[effect.withCounter].printName} counter on it` : ''}.`;
        case 'counterSpellAddManaAtNextMain':
          return `Counter target spell. At the beginning of your next first main phase, add X mana${effect.anyColor ? ' in any combination of colors' : ' of {C}'}, where X is that spell's mana value.`;
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [...HAND_TARGETS], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
