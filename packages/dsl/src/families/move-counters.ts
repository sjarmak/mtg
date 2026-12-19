import { z } from 'zod';
import { CounterKindSchema, counterPhrase } from '../counters';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const moveCountersFamily = [
  defineEffectKind({
    /** CR 122.5: move one or any number of counters of a named kind between creatures. */
    schema: z.strictObject({
      kind: z.literal('moveCounters'),
      counter: CounterKindSchema,
      count: z.union([z.int().min(1).max(20), z.literal('anyNumber')]),
      from: z.enum(['selfCreature', 'targetCreature']),
      sameController: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const amountText =
        effect.count === 'anyNumber'
          ? `any number of ${counterPhrase(effect.counter, 2).replace(/^two /u, '')}`
          : counterPhrase(effect.counter, effect.count);
      if (effect.from === 'selfCreature') {
        return `Move ${amountText} from this creature onto ${ctx.who(effect.target)}.`;
      }
      const sameCtrl = effect.sameController === true ? ' with the same controller' : '';
      return `Move ${amountText} from target creature onto another target creature${sameCtrl}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
