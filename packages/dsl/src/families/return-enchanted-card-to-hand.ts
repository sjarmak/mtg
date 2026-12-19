import { z } from 'zod';
import { defineEffectKind } from './family';

export const returnEnchantedCardToHandFamily = [
  defineEffectKind({
    /**
     * CR 603.10a / CR 400.3: returns the enchanted permanent card that just died
     * from its owner's graveyard to its owner's hand (Zendikon cycle).
     */
    schema: z.strictObject({
      kind: z.literal('returnEnchantedCardToOwnerHand'),
    }),
    render: () => "Return that card to its owner's hand.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
