/**
 * General effect primitives introduced by Pareto 22A (Ben Stark Battle Box & Scryfall Pareto closure).
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function formatPt(p: number, t: number): string {
  const sp = p >= 0 ? `+${String(p)}` : String(p);
  const st = t >= 0 ? `+${String(t)}` : String(t);
  return `${sp}/${st}`;
}

const noParams = () => [];

export const pareto22aBattleboxFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpPerBasicLandTypeControlled'),
      powerPer: z.int().min(-10).max(10),
      toughnessPer: z.int().min(-10).max(10),
      target: TargetSpecSchema,
      domainWord: z.literal(true).optional(),
    }),
    render: (effect, ctx) =>
      `${effect.domainWord === true ? 'Domain — ' : ''}${ctx.who(effect.target).replace(/^t/u, 'T')} gets ${formatPt(effect.powerPer, effect.toughnessPer)} until end of turn for each basic land type among lands you control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl', 'selfCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'pump' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawCardsAtNextUpkeep'),
      count: z.int().min(1).max(7),
    }),
    render: (effect) =>
      effect.count === 1
        ? "Draw a card at the beginning of the next turn's upkeep."
        : `Draw ${numberWord(effect.count)} cards at the beginning of the next turn's upkeep.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessManaColorSpent'),
      color: ColorSchema,
    }),
    render: (effect) => `Sacrifice it unless {${effect.color}} was spent to cast it.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureDamagedPlayerControlsToHand'),
      target: TargetSpecSchema,
    }),
    render: () => "Return target creature that player controls to its owner's hand.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'bounce' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureYouOwnToHand'),
      target: TargetSpecSchema,
    }),
    render: () => 'Return target creature you own to your hand.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'bounce' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopThreeOneHandOneTopOneBottom'),
    }),
    render: () =>
      'Look at the top three cards of your library. Put one of those cards into your hand, one on top of your library, and one on the bottom of your library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reorderTopCardsOfTargetPlayerLibrary'),
      count: z.int().min(2).max(6),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Look at the top ${numberWord(effect.count)} cards of target player's library, then put them back in any order.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureUnlessPays'),
      generic: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Then return ${ctx.who(effect.target)} to its owner's hand unless its controller pays {${String(effect.generic)}}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'bounce' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerDiscardsOrMorbidChooseDiscard'),
      count: z.int().min(1).max(4),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Target player discards ${numberWord(effect.count)} cards.\nMorbid — If a creature died this turn, instead that player reveals their hand, you choose ${numberWord(effect.count)} cards from it, then that player discards those cards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exchangeLifeTotalWithSourceToughness'),
    }),
    render: () => "Exchange your life total with this creature's toughness.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpSelfAndBecomeChosenColorUntilEndOfTurn'),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) =>
      `This creature gets ${formatPt(effect.power, effect.toughness)} and becomes the color of your choice until end of turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('untapTargetAttackingAndPreventCombatDamage'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'lure' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfTransformedAtNextEndStep'),
    }),
    render: () =>
      'Return it to the battlefield transformed under your control at the beginning of the next end step.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileGraveyardCreatureBecomeCopyKeepingAbility'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile target creature card from a graveyard. This creature becomes a copy of that card, except it has this ability.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'graveyardExile' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTargetSpellExileWithSuspend'),
      timeCounters: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Counter target spell. If the spell is countered this way, exile it with ${numberWord(effect.timeCounters)} time counters on it instead of putting it into its owner's graveyard. If it doesn't have suspend, it gains suspend.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('changeSingleTargetSpellTarget'),
    }),
    render: () => 'Change the target of target spell with a single target.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
