import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const switchPtUntilEotFamily = [
  defineEffectKind({
    /** CR 613.4e: switch target creature's power and toughness until end of turn (Layer 7e). */
    schema: z.strictObject({
      kind: z.literal('switchPowerToughnessUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Switch ${effect.target.kind === 'selfCreature' || effect.target.kind === 'noTarget' ? "this creature's" : `${ctx.who(effect.target)}'s`} power and toughness until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature', 'noTarget', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
