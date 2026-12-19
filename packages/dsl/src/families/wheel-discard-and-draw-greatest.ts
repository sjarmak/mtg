import { z } from 'zod';
import { defineEffectKind } from './family';

export const wheelDiscardAndDrawGreatestFamily = [
  defineEffectKind({
    /** CR 701.8 / 121: each player discards their hand, then draws cards equal to the greatest number discarded. */
    schema: z.strictObject({
      kind: z.literal('wheelDiscardAndDrawGreatest'),
    }),
    render: () =>
      'Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
