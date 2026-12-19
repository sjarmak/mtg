import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { violation } from '../violations';
import { defineEffectKind } from './family';

export const grantCastFromGraveyardThisTurnFamily = [
  defineEffectKind({
    /**
     * CR 601.3 / CR 614.1a: grants permission to cast the targeted card from
     * your graveyard this turn, optionally exiling the resulting spell if it
     * would be put into your graveyard.
     */
    schema: z.strictObject({
      kind: z.literal('grantCastFromGraveyardThisTurn'),
      target: TargetSpecSchema,
      exileIfWouldGoToGraveyard: z.literal(true).optional(),
      printedChooseLead: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const replacement =
        effect.exileIfWouldGoToGraveyard === true
          ? ' If that spell would be put into your graveyard, exile it instead.'
          : '';
      if (effect.printedChooseLead === true) {
        return `Choose ${ctx.who(effect.target)}. You may cast that card this turn.${replacement}`;
      }
      return `You may cast ${ctx.who(effect.target)} this turn.${replacement}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: (effect, path) =>
        effect.target.kind === 'targetCardInYourGraveyard'
          ? []
          : [
              violation(
                'ILLEGAL_TARGET_FOR_EFFECT',
                `${path}.target`,
                'grantCastFromGraveyardThisTurn requires targetCardInYourGraveyard',
              ),
            ],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
