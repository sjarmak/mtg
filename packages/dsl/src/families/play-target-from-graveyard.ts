import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const playTargetFromGraveyardFamily = [
  defineEffectKind({
    /**
     * CR 601.2 / CR 118.9: you may play the targeted card of a named subtype
     * from your graveyard without paying its mana cost (Horde of Notions).
     */
    schema: z.strictObject({
      kind: z.literal('playTargetFromGraveyardFree'),
      subtype: z.string().min(1).max(40),
      optional: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const lead = effect.optional === true ? 'You may play' : 'Play';
      return `${lead} target ${effect.subtype} card from your graveyard without paying its mana cost.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'targetedGraveyard', targetScoring: 'zero' },
  }),
] as const;
