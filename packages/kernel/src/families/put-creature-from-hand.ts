import type { EffectExecution } from '../effects';

/** Rows for `EFFECT_EXECUTION`. Paused and executed inside `scry.ts`. */
export const putCreatureFromHandExecution = {
  putCreatureFromHand: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('putCreatureFromHand must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly putCreatureFromHand: EffectExecution<'putCreatureFromHand'> };
