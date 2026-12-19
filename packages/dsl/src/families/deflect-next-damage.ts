import { z } from 'zod';
import { defineEffectKind } from './family';

export const deflectNextDamageFamily = [
  defineEffectKind({
    /**
     * CR 615.1 / 615.7: the next time a source of your choice would deal damage to you this turn,
     * prevent that damage; if damage is prevented this way, this spell deals that much damage
     * to that source's controller (Deflecting Palm).
     */
    schema: z.strictObject({
      kind: z.literal('preventNextDamageFromChosenSourceToYouAndRetaliate'),
    }),
    render: (_effect, ctx) =>
      `The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, ${ctx.cardName} deals that much damage to that source's controller.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),
] as const;
