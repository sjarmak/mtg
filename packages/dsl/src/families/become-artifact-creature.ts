import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const becomeArtifactCreatureFamily = [
  defineEffectKind({
    /**
     * CR 301.7b / CR 702.122a: animate the source Vehicle/permanent, a targeted Vehicle,
     * or all Vehicles you control into artifact creatures until end of turn without
     * changing printed subtypes or setting P/T (layer 7a applies printed Vehicle P/T).
     */
    schema: z.strictObject({
      kind: z.literal('becomeArtifactCreatureUntilEndOfTurn'),
      printedSourceReference: z.enum(['it', 'thisVehicle', 'thisArtifact']).optional(),
      target: TargetSpecSchema.optional(),
      allVehiclesYouControl: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      if (effect.allVehiclesYouControl === true) {
        return 'Vehicles you control become artifact creatures until end of turn.';
      }
      if (effect.target !== undefined) {
        const who = ctx.who(effect.target);
        return `${who.charAt(0).toUpperCase()}${who.slice(1)} becomes an artifact creature until end of turn.`;
      }
      const subject =
        effect.printedSourceReference === 'thisVehicle'
          ? 'This Vehicle'
          : effect.printedSourceReference === 'thisArtifact'
            ? 'This artifact'
            : 'It';
      return `${subject} becomes an artifact creature until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
