import { useEffect, useRef } from 'react';
import { READ_HOLD_MS } from './read-pace';
import type { ReadPace } from './read-pace';

export interface StackHoldStatus {
  /** True when the current stack beat is waiting for Continue (no auto-advance timer). */
  readonly waitingForContinue: boolean;
  /** True when `learning` pace is holding this beat because it is the first presentation in this run. */
  readonly learningFirstTime: boolean;
}

/**
 * Resolves the hold duration for a bot stack beat without mutating game state,
 * priority, legal actions, bot logic, or replay choices.
 *
 * Under `learning` pace, the first presentation of a `(card + face/mode)` key
 * in the current local run holds until Continue (`null`); any repeat of that
 * same presentation key flows normally (`0` ms).
 */
export function resolveStackHoldDuration(pace: ReadPace, isFirstPresentation: boolean): number | null {
  if (pace === 'learning') return isFirstPresentation ? null : 0;
  return READ_HOLD_MS[pace];
}

export function useStackHold(
  held: string | null,
  pace: ReadPace,
  onDone: (() => void) | null,
  presentationKey?: string | null,
): StackHoldStatus {
  const done = useRef(onDone);
  done.current = onDone;
  // Maps presentationKey -> the first `held` object id that presented it in this
  // local run. Storing the originating `held` id makes re-renders (including
  // React StrictMode double-renders) idempotent while the same beat is active.
  const seen = useRef<Map<string, string>>(new Map());
  const armed = held !== null && onDone !== null;
  const effectiveKey = held === null ? null : (presentationKey ?? held);

  let isFirstPresentation = false;
  if (held !== null && effectiveKey !== null) {
    const firstHeld = seen.current.get(effectiveKey);
    if (firstHeld === undefined) {
      seen.current.set(effectiveKey, held);
      isFirstPresentation = true;
    } else {
      isFirstPresentation = firstHeld === held;
    }
  }

  const duration = armed ? resolveStackHoldDuration(pace, isFirstPresentation) : null;

  useEffect((): (() => void) | void => {
    if (!armed || duration === null) return;
    const timer = setTimeout(() => done.current?.(), duration);
    return () => clearTimeout(timer);
  }, [armed, held, duration]);

  return {
    waitingForContinue: armed && duration === null,
    learningFirstTime: armed && pace === 'learning' && isFirstPresentation,
  };
}
