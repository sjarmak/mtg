import type { EffectExecution } from '../effects';

/** Rows for `EFFECT_EXECUTION`. Paused and executed inside `scry.ts`. */
export const playTargetFromGraveyardExecution = {
  playTargetFromGraveyardFree: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'playTargetFromGraveyardFree must be applied through the interruptible resolution runner',
      );
    },
  },
} satisfies { readonly playTargetFromGraveyardFree: EffectExecution<'playTargetFromGraveyardFree'> };
