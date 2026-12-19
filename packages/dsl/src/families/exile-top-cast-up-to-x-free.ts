import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const exileTopCastUpToXFreeFamily = [
  defineEffectKind({
    /**
     * CR 701.10 / 118.9: target opponent exiles the top X cards of their library; you may cast
     * any number of spells with mana value X or less from among them without paying their mana costs
     * (Villainous Wealth).
     */
    schema: z.strictObject({
      kind: z.literal('exileTopLibraryCastUpToXFree'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const who = ctx.who(effect.target);
      return `${who.charAt(0).toUpperCase()}${who.slice(1)} exiles the top X cards of their library. You may cast any number of spells with mana value X or less from among them without paying their mana costs.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
