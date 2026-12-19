/**
 * Pareto 24C general CR-faithful effect family for remaining keyword/flashback/equipment clauses:
 * - `blinkPermanentWithCounter` (Daydream & blink-with-counter spells)
 * - `doubleTargetPowerUntilEndOfTurn` (Bulk Up & power-doubling spells)
 * - `conditionalCastFromGraveyardDraw` (Plunder the Trollshaws, Twinned Vision)
 * - `investigateIfCastFromGraveyard` (Secrets of the Key)
 * - `putCounterOnTargetAndOthersIfCastFromGraveyard` (Moment of Glory)
 * - `colorsCantBlockThisTurn` (Flash of Defiance & color-based block locks)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { capitalize, numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto24cKeywordsFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('blinkPermanentWithCounter'),
      target: TargetSpecSchema,
      returnController: z.literal('owner').optional(),
      counter: z.literal('plusOnePlusOne'),
      count: z.int().min(1).max(4),
    }),
    render: (effect) => {
      const controller = effect.returnController === 'owner' ? "its owner's" : 'your';
      const counterPhrase =
        effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `Exile target creature you control, then return that card to the battlefield under ${controller} control with ${counterPhrase} on it.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'blink' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('doubleTargetPowerUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () => "Double target creature's power until end of turn.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('conditionalCastFromGraveyardDraw'),
      baseCount: z.int().min(1).max(6),
      bonusCount: z.int().min(1).max(6),
      conditionMode: z.enum(['castFromGraveyard', 'notCastFromHand']),
    }),
    render: (effect) => {
      const base = effect.baseCount === 1 ? 'a card' : `${numberWord(effect.baseCount)} cards`;
      const bonus = effect.bonusCount === 1 ? 'a card' : `${numberWord(effect.bonusCount)} cards`;
      const cond =
        effect.conditionMode === 'notCastFromHand'
          ? "If this spell wasn't cast from your hand"
          : 'If this spell was cast from a graveyard';
      return `Draw ${base}. ${cond}, draw ${bonus} instead.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('investigateIfCastFromGraveyard'),
      baseCount: z.int().min(1).max(4),
      bonusCount: z.int().min(1).max(4),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base =
        effect.baseCount === 1
          ? 'Investigate.'
          : effect.baseCount === 2
            ? 'Investigate twice.'
            : `Investigate ${numberWord(effect.baseCount)} times.`;
      const bonus =
        effect.bonusCount === 2 ? 'investigate twice' : `investigate ${numberWord(effect.bonusCount)} times`;
      const rem =
        effect.printedReminder === true
          ? ' (Create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")'
          : '';
      return `${base} If this spell was cast from a graveyard, ${bonus} instead.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCounterOnTargetAndOthersIfCastFromGraveyard'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(4),
    }),
    render: (effect) => {
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `Put ${counters} on target creature you control. If this spell was cast from a graveyard, also put ${counters} on each other creature you control.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('colorsCantBlockThisTurn'),
      colors: z.array(ColorSchema).min(1).max(5),
    }),
    render: (effect) => {
      const phrases = effect.colors.map((c) => `${COLOR_WORDS[c]} creatures`);
      const joined =
        phrases.length === 1
          ? phrases[0]!
          : phrases.length === 2
            ? `${phrases[0]!} and ${phrases[1]!}`
            : `${phrases.slice(0, -1).join(', ')}, and ${phrases.at(-1)!}`;
      return `${capitalize(joined)} can't block this turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
