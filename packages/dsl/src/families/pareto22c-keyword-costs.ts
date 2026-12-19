import { z } from 'zod';
import { defineEffectKind } from './family';

export const pareto22cKeywordCostsFamily = [
  defineEffectKind({
    /**
     * CR 702.84a: Unearth resolution — return this card from your graveyard to
     * the battlefield. It gains haste. Exile it at the beginning of the next
     * end step or if it would leave the battlefield.
     */
    schema: z.strictObject({
      kind: z.literal('unearthSelf'),
    }),
    render: () =>
      'Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 702.141a: Encore resolution — for each opponent, create a token copy
     * of this card that attacks that opponent this turn if able. They gain
     * haste. Sacrifice them at the beginning of the next end step.
     */
    schema: z.strictObject({
      kind: z.literal('encoreSelf'),
    }),
    render: () =>
      'For each opponent, create a token copy that attacks that opponent this turn if able. They gain haste. Sacrifice them at the beginning of the next end step.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
