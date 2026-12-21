import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema, COUNTER_DECLARATIONS } from '../counters';
import { TargetSpecSchema } from '../targets';
import { capitalize, englishPlural, numberWord, withArticle } from '../text-util';
import { ColorSchema, COLOR_WORDS } from '../vocabulary';
import { defineEffectKind } from './family';

const SUBTYPE_RE = /^[A-Za-z][A-Za-z0-9-]*$/u;

/**
 * General, CR-faithful effect primitives for Innistrad (ISD) Limited coverage.
 * Every primitive models a general Magic rules operation with no card-name checks.
 */
export const wave20hIsdLimitedFamily = [
  defineEffectKind({
    /** CR 400.7 / 701.1: return N cards matching optional filter at random from your graveyard. */
    schema: z.strictObject({
      kind: z.literal('returnRandomFromGraveyard'),
      count: z.int().min(1).max(10),
      filter: CardFilterSchema.optional(),
      destination: z.enum(['hand', 'battlefield']),
      exileSelfFirst: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const noun =
        effect.filter !== undefined
          ? effect.count === 1
            ? ctx.cardFilterPhrase(effect.filter)
            : `${numberWord(effect.count)} ${ctx
                .cardFilterPhrase(effect.filter)
                .replace(/^an? /u, '')
                .replace(/ card$/u, ' cards')}`
          : effect.count === 1
            ? 'a card'
            : `${numberWord(effect.count)} cards`;
      const dest = effect.destination === 'hand' ? 'to your hand' : 'to the battlefield';
      const returnClause = `return ${noun} at random from your graveyard ${dest}.`;
      return effect.exileSelfFirst === true ? `Exile it, then ${returnClause}` : capitalize(returnClause);
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 122.1 / 701.28: put a counter on source; if at least N of that kind, remove all and transform. */
    schema: z.strictObject({
      kind: z.literal('putCounterAndIfAtLeastRemoveAndTransform'),
      counter: CounterKindSchema,
      atLeast: z.int().min(1).max(20),
    }),
    render: (effect) => {
      const name = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Put ${withArticle(name)} counter on this creature. Then if there are ${numberWord(effect.atLeast)} or more ${name} counters on it, remove all of them and transform it.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.28 / Delver: look at top card of library, may reveal it; if matching card revealed, transform self. */
    schema: z.strictObject({
      kind: z.literal('lookTopMayRevealMatchingTransform'),
      filter: CardFilterSchema,
    }),
    render: (effect, ctx) =>
      `Look at the top card of your library. You may reveal that card. If ${ctx.cardFilterPhrase(effect.filter)} is revealed this way, transform this creature.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 120.3: source deals damage equal to triggering combat damage to each creature that player controls. */
    schema: z.strictObject({
      kind: z.literal('dealTriggeringDamageToDamagedPlayersCreatures'),
    }),
    render: () => 'It deals that much damage to each creature that player controls.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 101.4 / 701.7: in APNAP order each player chooses a creature they control, then destroy the rest. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerChoosesCreatureDestroyRest'),
    }),
    render: () => 'Each player chooses a creature they control. Destroy the rest.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose a permanent type; return all cards of the chosen type from your graveyard to your hand. */
    schema: z.strictObject({
      kind: z.literal('choosePermanentTypeReturnFromGraveyard'),
    }),
    render: () =>
      'Choose a permanent type. Return all cards of the chosen type from your graveyard to your hand.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.13 / 120.3: target any target, mill N cards, deal damage equal to greatest mana value milled. */
    schema: z.strictObject({
      kind: z.literal('millAndDealGreatestManaValueDamage'),
      count: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose ${ctx.who(effect.target)}, then mill ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'}. This enchantment deals damage to that permanent or player equal to the greatest mana value among the milled cards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Owner shuffles source into library; if so, reveals until card with same name, puts it onto battlefield, mills rest. */
    schema: z.strictObject({
      kind: z.literal('shuffleSelfRevealSameNameToBattlefieldMillRest'),
    }),
    render: (_effect, ctx) =>
      `This creature's owner shuffles it into their library. If that player does, they reveal cards from the top of that library until a card named ${ctx.cardName} is revealed. The player puts that card onto the battlefield and all other cards revealed this way into their graveyard.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.10 / 119.7: exchange controller's life total with source creature's current toughness. */
    schema: z.strictObject({
      kind: z.literal('exchangeLifeWithSourceToughness'),
    }),
    render: () => "Exchange your life total with this creature's toughness.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target player puts bottom card of library into graveyard; if creature card, controller creates a token. */
    schema: z.strictObject({
      kind: z.literal('millBottomIfCreatureCreateToken'),
      target: TargetSpecSchema,
      tokenName: z.string().min(1).max(40),
      power: z.int().min(0).max(20),
      toughness: z.int().min(1).max(20),
      color: ColorSchema,
      subtype: z.string().regex(SUBTYPE_RE),
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} puts the bottom card of their library into their graveyard. If it's a creature card, you create a ${effect.power}/${effect.toughness} ${COLOR_WORDS[effect.color]} ${effect.subtype} creature token.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target player exiles a card from their graveyard; if creature card, controller gains N life. */
    schema: z.strictObject({
      kind: z.literal('exileGraveyardCardIfCreatureGainLife'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} exiles a card from their graveyard. If it's a creature card, you gain ${effect.amount} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put all creature cards from all graveyards onto battlefield under your control as black Zombies in addition. */
    schema: z.strictObject({
      kind: z.literal('returnAllCreaturesFromAllGraveyardsAsBlackZombies'),
    }),
    render: () =>
      "Put all creature cards from all graveyards onto the battlefield under your control. They're black Zombies in addition to their other colors and types.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put counter on source permanent, then create a token whose P/T each equal that counter count on source. */
    schema: z.strictObject({
      kind: z.literal('putCounterAndCreateLinkedCounterToken'),
      counter: CounterKindSchema,
      tokenColor: ColorSchema,
      tokenSubtype: z.string().regex(SUBTYPE_RE),
    }),
    render: (effect, ctx) => {
      const counterName = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Put ${withArticle(counterName)} counter on this enchantment, then create ${withArticle(COLOR_WORDS[effect.tokenColor])} ${effect.tokenSubtype} creature token with "This token's power and toughness are each equal to the number of ${counterName} counters on ${ctx.cardName}."`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Defending player reveals until land card; equipped creature gets +1/+0 per revealed card; revealed cards milled. */
    schema: z.strictObject({
      kind: z.literal('defendingPlayerRevealUntilLandMillAndPump'),
    }),
    render: () =>
      'Defending player reveals cards from the top of their library until they reveal a land card. The creature gets +1/+0 until end of turn for each card revealed this way. That player puts the revealed cards into their graveyard.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy all permanents with the named subtype attached to controller. */
    schema: z.strictObject({
      kind: z.literal('destroyAllAttachedToController'),
      subtype: z.string().regex(SUBTYPE_RE),
    }),
    render: (effect) => `Destroy all ${englishPlural(effect.subtype)} attached to you.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source deals N damage to target creature; that creature deals damage equal to its power to source. */
    schema: z.strictObject({
      kind: z.literal('dealDamageAndTargetDealsPowerToSource'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
      printedSourcePronoun: z.enum(['it', 'him']).optional(),
    }),
    render: (effect, ctx) => {
      const shortName = ctx.cardName.split(',')[0] ?? ctx.cardName.split(' ')[0] ?? ctx.cardName;
      const subject = effect.printedSourcePronoun === 'him' ? shortName.split(' ')[0]! : ctx.cardName;
      const pronoun = effect.printedSourcePronoun ?? 'it';
      return `${subject} deals ${effect.amount} damage to ${ctx.who(effect.target)}. That creature deals damage equal to its power to ${pronoun}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Sacrifice a creature; if you do, search your library for a creature card, reveal it, put into hand, shuffle. */
    schema: z.strictObject({
      kind: z.literal('sacrificeCreatureThenSearchCreatureToHand'),
    }),
    render: () =>
      'Sacrifice a creature. If you do, search your library for a creature card, reveal it, put it into your hand, then shuffle.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile the triggering graveyard card and create a creature token. */
    schema: z.strictObject({
      kind: z.literal('exileTriggeringCardAndCreateToken'),
      tokenName: z.string().min(1).max(40),
      power: z.int().min(0).max(20),
      toughness: z.int().min(1).max(20),
      color: ColorSchema,
      subtype: z.string().regex(SUBTYPE_RE),
    }),
    render: (effect) =>
      `Exile that card and create a ${effect.power}/${effect.toughness} ${COLOR_WORDS[effect.color]} ${effect.subtype} creature token.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target/triggering player exiles N cards from their graveyard. */
    schema: z.strictObject({
      kind: z.literal('exileFromGraveyardCount'),
      count: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} exiles ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'} from their graveyard.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringPlayer', 'targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Source Aura deals N damage to enchanted player or a planeswalker that player controls. */
    schema: z.strictObject({
      kind: z.literal('dealDamageToEnchantedPlayerOrPlaneswalker'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `This Aura deals ${effect.amount} damage to that player or a planeswalker that player controls.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** CR 702.16: creatures you control gain protection from non-<Subtype> creatures until end of turn. */
    schema: z.strictObject({
      kind: z.literal('grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn'),
      subtype: z.string().regex(SUBTYPE_RE),
    }),
    render: (effect) =>
      `Creatures you control gain protection from non-${effect.subtype} creatures until end of turn.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Search library for an Aura card of the named subtype, put it onto battlefield attached to target player, shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryForAuraSubtypeAttachToTargetPlayer'),
      subtype: z.string().regex(SUBTYPE_RE),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Search your library for ${withArticle(effect.subtype)} card, put it onto the battlefield attached to ${ctx.who(effect.target)}, then shuffle.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
