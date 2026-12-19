import type { EffectExecution } from '../effects';

export const chooseFromRevealedHandExecution = {
  chooseFromRevealedHand: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('chooseFromRevealedHand must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly chooseFromRevealedHand: EffectExecution<'chooseFromRevealedHand'> };
