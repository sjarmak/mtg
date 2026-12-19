import { z } from 'zod';
import { CounterKindSchema, counterName } from '../counters';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const doubleEachCounterKindFamily = [
  defineEffectKind({
    /**
     * CR 122.1 / 701.9e: double the number of each kind of counter (or one
     * named counter kind, e.g. Solidarity of Heroes) on target permanent(s).
     */
    schema: z.strictObject({
      kind: z.literal('doubleEachCounterKind'),
      counter: CounterKindSchema.optional(),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      effect.counter !== undefined
        ? effect.target.anyNumber === true
          ? `Choose ${ctx.who(effect.target)}. Double the number of ${counterName(effect.counter)} counters on each of them.`
          : `Double the number of ${counterName(effect.counter)} counters on ${ctx.who(effect.target)}.`
        : `Double the number of each kind of counter on ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature', 'equippedCreature'],
      checkParams: () => [],
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'adjustEachCounterKind' },
  }),
] as const;
