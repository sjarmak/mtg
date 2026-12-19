import type { EffectExecution } from '../effects';

/** Rows for `EFFECT_EXECUTION`. Paused and executed inside `scry.ts`. */
export const mayDrawThenDiscardExecution = {
  mayDrawThenDiscard: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('mayDrawThenDiscard must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly mayDrawThenDiscard: EffectExecution<'mayDrawThenDiscard'> };
