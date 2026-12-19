import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const adjustEachCounterKindFamily = [
  defineEffectKind({
    /**
     * Quarry Hauler's CR 122.1 resolution choice: for each kind of counter on a
     * target permanent, put another counter of that kind on it or remove one from it.
     */
    schema: z.strictObject({
      kind: z.literal('adjustEachCounterKind'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `For each kind of counter on ${ctx.who(
        effect.target,
      )}, put another counter of that kind on it or remove one from it.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'adjustEachCounterKind' },
  }),
] as const;
