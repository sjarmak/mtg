import { z } from 'zod';
import { defineEffectKind } from './family';

export const chooseUpToOneDestroyRestFamily = [
  defineEffectKind({
    /** CR 608.2d: choose up to one creature on resolution; destroy all other creatures (Duneblast). */
    schema: z.strictObject({
      kind: z.literal('chooseUpToOneCreatureDestroyRest'),
    }),
    render: () => 'Choose up to one creature. Destroy the rest.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
