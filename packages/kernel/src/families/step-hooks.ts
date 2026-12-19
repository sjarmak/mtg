/**
 * The shape of a family's entry into a turn step. Types only, for the reason
 * `./pause.ts` gives.
 *
 * `enterStep` runs each hook for the step right after `stepBegan` is emitted
 * and before the step's own turn-based action, in registry order. A hook takes
 * the trace and returns it, changed or not; it does not give priority.
 */
import type { Step } from '../state';
import type { Trace } from '../trace';

export type StepEntryHooks = { readonly [S in Step]?: readonly ((trace: Trace) => Trace)[] };
