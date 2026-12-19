import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const destroyBlockingGrantBlockedTrampleFamily = [
  defineEffectKind({
    /**
     * CR 509.1h / 608.2h: destroy target blocking creature; creatures that were
     * blocked by that creature this combat gain trample until end of turn (Ride Down).
     */
    schema: z.strictObject({
      kind: z.literal('destroyBlockingAndGrantBlockedTrample'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Destroy ${ctx.who(effect.target)}. Creatures that were blocked by that creature this combat gain trample until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
] as const;
