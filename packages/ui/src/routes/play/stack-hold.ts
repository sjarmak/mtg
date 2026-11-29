/**
 * The timed half of a stack beat (issue 359): a bot's spell or ability is held
 * on the stack for `STACK_HOLD_MS` at the table pace, then the table continues
 * by itself.
 *
 * Kernel and Forge tables share it, and each owns its own Continue: the kernel
 * table resumes the settle loop, the Forge table submits the pass the stop
 * settings had already chosen. The hold is the same press made later, so it
 * records nothing a press would not, and Continue before it ends is the press
 * made sooner.
 *
 * `still` is a hold of nothing, for `@mtg/render-spec`'s `pace.ts` reason: a
 * player who turned the table's timing off is told the table does not wait.
 */
import { useEffect, useRef } from 'react';
import { paced } from '../../motion/pace';
import type { Pace } from '../../motion/pace';
import { STACK_HOLD_MS } from '../../motion/timing';

/** How long a stack beat holds at `pace`. */
export function stackHoldMs(pace: Pace): number {
  return paced(STACK_HOLD_MS, pace);
}

/**
 * Calls `onDone` once `held` has stood for the hold, and never for a hold that
 * ended first.
 *
 * `held` names the object being held, so a second object put on the stack starts
 * its own hold and a re-render of the same one does not restart the clock.
 */
export function useStackHold(held: string | null, pace: Pace, onDone: (() => void) | null): void {
  const done = useRef(onDone);
  done.current = onDone;
  const armed = held !== null && onDone !== null;
  useEffect((): (() => void) | void => {
    if (!armed) return;
    const timer = setTimeout(() => done.current?.(), stackHoldMs(pace));
    return () => clearTimeout(timer);
  }, [armed, held, pace]);
}
