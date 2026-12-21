import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { violation } from '../violations';
import { defineEffectKind } from './family';

export const lookAtFamily = [
  defineEffectKind({
    /**
     * CR 701.16 / CR 708.5: look at a targeted opponent's hand or a targeted
     * face-down permanent without revealing it to other players.
     */
    schema: z.strictObject({
      kind: z.literal('lookAt'),
      aspect: z.enum(['hand', 'faceDownPermanent']),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      if (effect.aspect === 'hand') {
        return `Look at ${ctx.who(effect.target)}'s hand.`;
      }
      return `Look at ${ctx.who(effect.target)}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent', 'targetPlayer', 'targetCreature'],
      checkParams: (effect, path) => {
        if (
          effect.aspect === 'hand' &&
          effect.target.kind !== 'targetOpponent' &&
          effect.target.kind !== 'targetPlayer'
        ) {
          return [
            violation(
              'ILLEGAL_TARGET_FOR_EFFECT',
              `${path}.target.kind`,
              `lookAt hand requires a player target, got ${effect.target.kind}`,
            ),
          ];
        }
        if (effect.aspect === 'faceDownPermanent' && effect.target.kind !== 'targetCreature') {
          return [
            violation(
              'ILLEGAL_TARGET_FOR_EFFECT',
              `${path}.target.kind`,
              `lookAt faceDownPermanent requires a creature target, got ${effect.target.kind}`,
            ),
          ];
        }
        return [];
      },
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
