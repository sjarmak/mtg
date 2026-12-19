import { putLoyaltyEmblemTriggers } from '../loyalty-emblems';
import type { StepEntryHooks } from './step-hooks';

/** Loyalty emblem triggers are put on the stack as the beginning of combat step starts. */
export const loyaltyEmblemStepHooks = {
  beginCombat: [putLoyaltyEmblemTriggers],
} satisfies StepEntryHooks;
