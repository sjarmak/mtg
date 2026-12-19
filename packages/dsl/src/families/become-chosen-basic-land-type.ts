import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { capitalize } from '../text-util';
import { violation } from '../violations';
import { defineEffectKind } from './family';

export const becomeChosenBasicLandTypeFamily = [
  defineEffectKind({
    /**
     * CR 305.7 / CR 608.2d: the controller chooses a basic land type on
     * resolution; until end of turn, the targeted land becomes that basic land
     * type (replacing its land subtypes and printed rules-text abilities with
     * the intrinsic mana ability of that basic land type).
     */
    schema: z.strictObject({
      kind: z.literal('becomeChosenBasicLandTypeUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} becomes the basic land type of your choice until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetPermanentYouControl'],
      checkParams: (effect, path) =>
        (effect.target.kind === 'targetPermanent' || effect.target.kind === 'targetPermanentYouControl') &&
        effect.target.filter?.cardTypes?.length === 1 &&
        effect.target.filter.cardTypes[0] === 'land'
          ? []
          : [
              violation(
                'ILLEGAL_TARGET_FOR_EFFECT',
                `${path}.target`,
                'becomeChosenBasicLandTypeUntilEndOfTurn requires a target land',
              ),
            ],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
