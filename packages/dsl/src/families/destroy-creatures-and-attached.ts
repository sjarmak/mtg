import { z } from 'zod';
import { defineEffectKind } from './family';

export const destroyCreaturesAndAttachedFamily = [
  defineEffectKind({
    /** CR 701.7 / 301.5 / 303.4: destroy all creatures and all permanents attached to creatures (End Hostilities). */
    schema: z.strictObject({
      kind: z.literal('destroyAllCreaturesAndAttached'),
    }),
    render: () => 'Destroy all creatures and all permanents attached to creatures.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
