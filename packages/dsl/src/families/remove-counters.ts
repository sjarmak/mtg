import { z } from 'zod';
import { CounterKindSchema, counterPhrase } from '../counters';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const removeCountersFamily = [
  defineEffectKind({
    /** CR 122.1: remove a fixed number of counters of a named kind (or any kind) from a target permanent. */
    schema: z
      .strictObject({
        kind: z.literal('removeCounters'),
        counter: CounterKindSchema.optional(),
        anyCounter: z.literal(true).optional(),
        count: z.int().min(1).max(20),
        target: TargetSpecSchema,
        printedPronoun: z.literal('it').optional(),
      })
      .refine((e) => (e.counter !== undefined) !== (e.anyCounter === true), {
        message: 'removeCounters must specify either counter or anyCounter',
      }),
    render: (effect, ctx) => {
      const counterText =
        effect.anyCounter === true
          ? effect.count === 1
            ? 'a counter'
            : `${String(effect.count)} counters`
          : counterPhrase(effect.counter!, effect.count);
      return `Remove ${counterText} from ${
        effect.printedPronoun === 'it' ? 'it' : ctx.who(effect.target)
      }.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'selfCreature',
        'selfPermanent',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
        'thatCreature',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'counterDelta', targetScoring: 'removeCounters' },
  }),
] as const;
