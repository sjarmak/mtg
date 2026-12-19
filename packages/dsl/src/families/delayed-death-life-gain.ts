import { z } from 'zod';
import { defineEffectKind } from './family';

export const delayedDeathLifeGainFamily = [
  defineEffectKind({
    /** CR 603.7: turn-scoped delayed trigger gaining life whenever a creature dies this turn (Death Frenzy). */
    schema: z.strictObject({
      kind: z.literal('thisTurnOnCreatureDeathGainLife'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `Whenever a creature dies this turn, you gain ${String(effect.amount)} life.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
