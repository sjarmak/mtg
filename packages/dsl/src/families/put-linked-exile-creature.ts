import { z } from 'zod';
import { defineEffectKind } from './family';

/**
 * CR 607.2a: choose a creature card with mana value X exiled with the source
 * permanent and put it onto the battlefield under your control, adding a
 * printed creature subtype in layer 4 for as long as it remains on the
 * battlefield.
 */
export const putLinkedExileCreatureFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putLinkedExileCreature'),
      manaValue: z.literal('chosenX'),
      addSubtype: z.string().min(1).max(40),
    }),
    render: (effect, ctx) => {
      const sourceShort = ctx.cardName.split(',')[0] ?? ctx.cardName;
      return `Put a creature card with mana value X exiled with ${sourceShort} onto the battlefield under your control. That creature is a ${effect.addSubtype} in addition to its other types.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
