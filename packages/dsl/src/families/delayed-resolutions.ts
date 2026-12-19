import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const delayedResolutionsFamily = [
  defineEffectKind({
    /**
     * CR 603.7: delayed triggered ability returning this card from the graveyard
     * to its owner's hand at the beginning of the next end step (HOU Gods).
     */
    schema: z.strictObject({
      kind: z.literal('returnSelfToHandAtNextEndStep'),
    }),
    render: () => "Return it to its owner's hand at the beginning of the next end step.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 603.7: delayed triggered ability causing controller to lose the game at
     * the beginning of their next end step or next upkeep (optionally unless paying
     * a mana cost; Glorious End, Pact of Negation, Slaughter Pact).
     */
    schema: z.strictObject({
      kind: z.literal('delayedLoseGame'),
      timing: z.enum(['yourNextEndStep', 'yourNextUpkeep']),
      unlessPay: ManaCostSchema.optional(),
    }),
    render: (effect) => {
      if (effect.timing === 'yourNextEndStep') {
        return 'At the beginning of your next end step, you lose the game.';
      }
      if (effect.unlessPay !== undefined) {
        return `At the beginning of your next upkeep, pay ${formatManaCost(effect.unlessPay)}. If you don't, you lose the game.`;
      }
      return 'At the beginning of your next upkeep, you lose the game.';
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 611.2a: lands controller controls don't untap during their next untap step
     * (HOU "Last" spell cycle).
     */
    schema: z.strictObject({
      kind: z.literal('skipControlledLandsNextUntap'),
    }),
    render: () => "Lands you control don't untap during your next untap step.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 119.5: controller's life total becomes equal to their starting life total
     * (Oketra's Last Mercy).
     */
    schema: z.strictObject({
      kind: z.literal('setLifeTotalToStarting'),
    }),
    render: () => 'Your life total becomes equal to your starting life total.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 615.12 / 614.1: for the rest of this turn, damage can't be prevented and
     * sources controller controls deal double damage (Insult).
     */
    schema: z.strictObject({
      kind: z.literal('doubleDamageAndCantPreventThisTurn'),
    }),
    render: () =>
      "Damage can't be prevented this turn. If a source you control would deal damage this turn, it deals double that damage instead.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 201.4 / 101.2: choose a card name; until your next turn, opponents can't
     * cast spells with the chosen name (Comply).
     */
    schema: z.strictObject({
      kind: z.literal('chooseCardNameOpponentsCantCastUntilNextTurn'),
    }),
    render: () =>
      "Choose a card name. Until your next turn, your opponents can't cast spells with the chosen name.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 611.2 / 603.7: until end of turn, target creature gets +P/+T and gains
     * "When this creature dies, return it to the battlefield tapped under its owner's control."
     * (Supernatural Stamina).
     */
    schema: z.strictObject({
      kind: z.literal('grantDeathReturnTappedUntilEndOfTurn'),
      target: TargetSpecSchema,
      power: z.int(),
      toughness: z.int(),
    }),
    render: (effect, ctx) => {
      const p = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
      const t = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
      return `Until end of turn, ${ctx.who(effect.target)} gets ${p}/${t} and gains "When this creature dies, return it to the battlefield tapped under its owner's control."`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /**
     * CR 603.7: target creature you control gets +P/+T and gains haste until end
     * of turn; sacrifice it at the beginning of the next end step (Hazoret's Favor).
     */
    schema: z.strictObject({
      kind: z.literal('pumpHasteAndDelayedSacrifice'),
      target: TargetSpecSchema,
      power: z.int(),
      toughness: z.int(),
    }),
    render: (effect, ctx) => {
      const p = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
      const t = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
      return `${ctx.who(effect.target)} gets ${p}/${t} and gains haste until end of turn. Sacrifice it at the beginning of the next end step.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /**
     * CR 603.7: exile target creature and return that card to the battlefield
     * under its owner's control at the beginning of the next end step (Vizier of Deferment).
     */
    schema: z.strictObject({
      kind: z.literal('exileAndReturnAtNextEndStep'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      effect.target.kind === 'selfCreature'
        ? `Exile ${ctx.cardName}. Return it to the battlefield under its owner's control at the beginning of the next end step.`
        : `Exile ${ctx.who(effect.target)}. Return that card to the battlefield under its owner's control at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'selfCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
