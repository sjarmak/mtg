import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const shuffleTargetGraveyardFamily = [
  defineEffectKind({
    /** CR 701.22: target player shuffles their graveyard into their library (Cranial Archive). */
    schema: z.strictObject({
      kind: z.literal('shuffleTargetGraveyardIntoLibrary'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const who = ctx.who(effect.target);
      return `${who.charAt(0).toUpperCase()}${who.slice(1)} shuffles their graveyard into their library.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
