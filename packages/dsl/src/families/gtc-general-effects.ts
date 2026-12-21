import { z } from 'zod';
import { ChosenXSchema } from '../amount';
import { CounterKindSchema, counterPhrase } from '../counters';
import { TargetSpecSchema } from '../targets';
import { COLOR_WORDS, CardKindSchema, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'] as const;
function wordCount(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function withArt(word: string): string {
  return /^[aeiou]/iu.test(word) ? `an ${word}` : `a ${word}`;
}

export const gtcGeneralEffectsFamily = [
  defineEffectKind({
    /** CR 613.4b: set base power and toughness of creatures you control to X/X until end of turn. */
    schema: z.strictObject({
      kind: z.literal('setTeamBasePtUntilEndOfTurn'),
      power: ChosenXSchema,
      toughness: ChosenXSchema,
    }),
    render: () => 'Creatures you control have base power and toughness X/X until end of turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 400.7 / 107.3a: return each creature card with mana value X from your graveyard to the battlefield. */
    schema: z.strictObject({
      kind: z.literal('returnCreaturesWithManaValue'),
      manaValue: ChosenXSchema,
    }),
    render: () => 'Return each creature card with mana value X from your graveyard to the battlefield.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 111.3: create an X/X creature token whose P/T is derived at resolution. */
    schema: z.strictObject({
      kind: z.literal('createDynamicPtToken'),
      colors: z.array(ColorSchema).min(0).max(5),
      subtype: z.string().min(1),
      ptSource: z.enum([
        'greatestPowerAmongControlledCreatures',
        'counteredSpellManaValue',
        'paidCountersRemoved',
      ]),
    }),
    render: (effect) => {
      const colorText = effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const body = colorText === '' ? effect.subtype : `${colorText} ${effect.subtype}`;
      const sourceText =
        effect.ptSource === 'greatestPowerAmongControlledCreatures'
          ? 'the greatest power among creatures you control'
          : effect.ptSource === 'counteredSpellManaValue'
            ? "that spell's mana value"
            : 'the number of +1/+1 counters removed this way';
      return `Create an X/X ${body} creature token, where X is ${sourceText}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 101.2 / 615: prevent life gain and damage prevention for the rest of the turn. */
    schema: z.strictObject({
      kind: z.literal('turnLifeAndPreventionLock'),
    }),
    render: () => "Players can't gain life this turn. Damage can't be prevented this turn.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 615.1a: prevent all combat damage this turn by creatures without a named counter. */
    schema: z.strictObject({
      kind: z.literal('preventCombatDamageByCreaturesWithoutCounter'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Prevent all combat damage that would be dealt this turn by creatures with no ${counterPhrase(effect.counter, 2).replace(/^two /u, '')} on them.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.8 / 400.7: return target permanent to its owner's hand, then that player discards a card. */
    schema: z.strictObject({
      kind: z.literal('returnPermanentAndOwnerDiscards'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Return ${ctx.who(effect.target)} to its owner's hand, then that player discards a card.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'bounce' },
  }),
  defineEffectKind({
    /** CR 119.3: gain life equal to target controlled creature's power plus its toughness. */
    schema: z.strictObject({
      kind: z.literal('gainLifeEqualToTargetPowerPlusToughness'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose ${ctx.who(effect.target)}. You gain life equal to that creature's power plus its toughness.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.17a: target player sacrifices one permanent of each named type and takes damage. */
    schema: z.strictObject({
      kind: z.literal('sacrificeMultipleTypesAndDamage'),
      cardTypes: z.array(CardKindSchema).min(2).max(3),
      damage: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const typesText = effect.cardTypes.map(withArt).join(' and ');
      const who = ctx.who(effect.target).replace(/^./u, (c) => c.toUpperCase());
      return `${who} sacrifices ${typesText} of their choice. ${ctx.cardName} deals ${String(effect.damage)} damage to that player.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** CR 701.13: target player mills N cards; controller draws a card for each matching card milled. */
    schema: z.strictObject({
      kind: z.literal('millAndDrawPerMatching'),
      millCount: z.int().min(1).max(20),
      matchCardType: CardKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const who = ctx.who(effect.target).replace(/^./u, (c) => c.toUpperCase());
      const cardsWord = effect.millCount === 1 ? 'a card' : `${wordCount(effect.millCount)} cards`;
      return `${who} mills ${cardsWord}. You draw a card for each ${effect.matchCardType} card put into their graveyard this way.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'mill' },
  }),
  defineEffectKind({
    /** CR 509.1c: target opponent's creature blocks this turn if able, untaps, and their other creatures can't block. */
    schema: z.strictObject({
      kind: z.literal('forceBlockUntapOthersCantBlock'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const who = ctx.who(effect.target).replace(/^./u, (c) => c.toUpperCase());
      return `${who} blocks this turn if able. Untap that creature. Other creatures that player controls can't block this turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'lure' },
  }),
  defineEffectKind({
    /** CR 613.1b: gain control of all permanents you own. */
    schema: z.strictObject({
      kind: z.literal('gainControlOfAllPermanentsYouOwn'),
    }),
    render: () => 'Gain control of all permanents you own.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: exile this creature and return it at the beginning of your next upkeep with haste. */
    schema: z.strictObject({
      kind: z.literal('exileSelfReturnAtNextUpkeepWithHaste'),
      printedNameBeforeComma: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const ref =
        effect.printedNameBeforeComma === true
          ? (ctx.cardName.split(',')[0] ?? ctx.cardName)
          : 'this creature';
      return `Exile ${ref}. If you do, return it to the battlefield under its owner's control at the beginning of your next upkeep. It gains haste.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.20: shuffle this spell and up to N cards from a single graveyard into their owners' libraries. */
    schema: z.strictObject({
      kind: z.literal('shuffleSelfAndTargetGraveyardCards'),
      upTo: z.int().min(1).max(6),
    }),
    render: (effect, ctx) =>
      `Shuffle ${ctx.cardName} and up to ${wordCount(effect.upTo)} target cards from a single graveyard into their owners' libraries.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613.4c: source creature gets +P/+T until end of turn for each creature it is blocking. */
    schema: z.strictObject({
      kind: z.literal('pumpSelfPerBlockedCreature'),
      powerPer: z.int().min(-8).max(8),
      toughnessPer: z.int().min(-8).max(8),
    }),
    render: (effect) => {
      const p = effect.powerPer >= 0 ? `+${String(effect.powerPer)}` : String(effect.powerPer);
      const t = effect.toughnessPer >= 0 ? `+${String(effect.toughnessPer)}` : String(effect.toughnessPer);
      return `It gets ${p}/${t} until end of turn for each creature it's blocking.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 614.1c: this turn, each creature you control enters with an additional counter. */
    schema: z.strictObject({
      kind: z.literal('creaturesYouControlEnterWithAdditionalCounterThisTurn'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `This turn, each creature you control enters with an additional ${counterPhrase(effect.counter, effect.count).replace(/^(?:a|an) /u, '')} on it.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
