import { z } from 'zod';
import { joinWithAnd } from '../text-util';
import { defineEffectKind } from './family';

export const payXRevealMatchingFamily = [
  defineEffectKind({
    /**
     * CR 107.3 / CR 701.20: optionally pay {X}, reveal the top X cards of your
     * library, put all cards matching any listed subtype into your hand, and put
     * the rest on the bottom of your library in a random order.
     */
    schema: z.strictObject({
      kind: z.literal('payXRevealMatchingToHand'),
      subtypes: z.array(z.string()).min(1),
    }),
    render: (effect) =>
      `You may pay {X}. If you do, reveal the top X cards of your library, put all ${joinWithAnd(
        effect.subtypes,
      )} cards from among them into your hand, then put the rest on the bottom of your library in a random order.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
