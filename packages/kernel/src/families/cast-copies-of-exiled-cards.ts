import type { EffectExecution } from '../effects';

export const castCopiesOfCardsExiledExecution = {
  castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: {
    recheck: 'untargeted',
    // The interruptible resolution runner owns this instruction because each
    // copy needs a complete cast declaration before the resolution can resume.
    apply: (_effect, ctx) => ctx.trace,
  },
} satisfies {
  readonly castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: EffectExecution<'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts'>;
};
