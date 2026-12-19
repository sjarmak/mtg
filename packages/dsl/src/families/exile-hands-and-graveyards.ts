import { z } from 'zod';
import { defineEffectKind } from './family';

/** Atomic pre-move cohort of every hand and graveyard card (or all opponents' only). */
export const exileHandsAndGraveyardsFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileHandsAndGraveyards'),
      opponentsOnly: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.opponentsOnly === true
        ? "Exile all cards from all opponents' hands and graveyards."
        : 'Exile all cards from all hands and graveyards.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
