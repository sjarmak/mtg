import { z } from 'zod';
import { defineEffectKind } from './family';

export const revealTopCardPutLandOntoBattlefieldOtherwiseHandFamily = [
  defineEffectKind({
    /**
     * Reveal the top card of your library. If it's a land card, put it onto
     * the battlefield; otherwise, put it into your hand.
     */
    schema: z.strictObject({
      kind: z.literal('revealTopCardPutLandOntoBattlefieldOtherwiseHand'),
    }),
    render: () =>
      "Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put it into your hand.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
