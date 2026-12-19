import { z } from 'zod';
import { defineEffectKind } from './family';

export const castCopiesOfCardsExiledFamily = [
  defineEffectKind({
    /**
     * Copy every card moved from a graveyard to exile earlier in this resolution,
     * then cast each copy without its mana cost if a complete legal declaration
     * exists. The copies are transient game objects; the exiled cards never move.
     *
     * Hand-authored only. It pauses on full cast declarations and therefore stays
     * outside every model-facing schema.
     */
    schema: z.strictObject({
      kind: z.literal('castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts'),
      /** Epic Experiment's atomic top-X originals, eligibility, and cleanup profile. */
      topXOriginalsProfile: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.topXOriginalsProfile === true
        ? "Exile the top X cards of your library. You may cast instant and sorcery spells with mana value X or less from among them without paying their mana costs. Then put all cards exiled this way that weren't cast into your graveyard."
        : 'Copy those cards. Cast the copies if able without paying their mana costs.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
