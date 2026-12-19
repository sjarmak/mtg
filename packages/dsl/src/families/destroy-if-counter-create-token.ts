import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { ColorSchema, KeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const SimpleTokenSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(1).max(20),
  colors: z.array(ColorSchema).min(0).max(5),
  subtypes: z.array(z.string().min(1)).min(1),
  keywords: z.array(KeywordSchema),
});

const COLOR_NAME: Readonly<Record<string, string>> = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
};

export const destroyIfCounterCreateTokenFamily = [
  defineEffectKind({
    /**
     * CR 608.2h: destroy target creature; if it had at least one counter of the
     * named kind on it (read via LKI before destruction), create a token (Rite of the Serpent).
     */
    schema: z.strictObject({
      kind: z.literal('destroyTargetIfCounterCreateToken'),
      target: TargetSpecSchema,
      counter: CounterKindSchema,
      token: SimpleTokenSchema,
    }),
    render: (effect, ctx) => {
      const colorWords = effect.token.colors.map((c) => COLOR_NAME[c] ?? c).join(' and ');
      const counterText = effect.counter === 'plusOnePlusOne' ? '+1/+1' : effect.counter;
      return `Destroy ${ctx.who(effect.target)}. If that creature had a ${counterText} counter on it, create a ${String(effect.token.power)}/${String(effect.token.toughness)} ${colorWords} ${effect.token.subtypes.join(' ')} creature token.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
] as const;
