import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const mustBeBlockedByAllThisTurnFamily = [
  defineEffectKind({
    /** CR 509.1c: all creatures able to block target creature this turn do so (Roar of Challenge). */
    schema: z.strictObject({
      kind: z.literal('mustBeBlockedByAllThisTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `All creatures able to block ${ctx.who(effect.target)} this turn do so.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'selfCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'lure' },
  }),
] as const;
