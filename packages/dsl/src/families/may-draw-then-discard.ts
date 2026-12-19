import { z } from 'zod';
import { ConditionSchema } from '../condition';
import { defineEffectKind } from './family';

export const mayDrawThenDiscardFamily = [
  defineEffectKind({
    /**
     * Optional loot ("You may draw a card. If you do, discard a card."), optionally
     * gated by a condition and ability word (Force Away's Ferocious clause).
     */
    schema: z.strictObject({
      kind: z.literal('mayDrawThenDiscard'),
      onlyIf: z
        .strictObject({
          condition: ConditionSchema,
          abilityWord: z.string().min(1).optional(),
          printedConditionFirst: z.literal(true).optional(),
        })
        .optional(),
    }),
    render: (effect, ctx) => {
      if (effect.onlyIf === undefined) return 'You may draw a card. If you do, discard a card.';
      const prefix = effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : '';
      return `${prefix}If ${ctx.conditionPhrase(effect.onlyIf.condition)}, you may draw a card. If you do, discard a card.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
