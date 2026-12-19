import { z } from 'zod';
import { defineEffectKind } from './family';

export const delayedLifeGainLossFamily = [
  defineEffectKind({
    /**
     * CR 603.7a/c: creates a delayed triggered ability for the rest of the turn —
     * whenever you gain life this turn, each opponent loses that much life.
     * Multiple resolutions create independent stacked delayed triggers.
     */
    schema: z.strictObject({
      kind: z.literal('thisTurnOnLifeGainOpponentsLose'),
    }),
    render: () => 'Whenever you gain life this turn, each opponent loses that much life.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
