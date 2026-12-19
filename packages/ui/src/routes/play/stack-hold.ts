import { useEffect, useRef } from 'react';
import { READ_HOLD_MS } from './read-pace';
import type { ReadPace } from './read-pace';

export function useStackHold(held: string | null, pace: ReadPace, onDone: (() => void) | null): void {
  const done = useRef(onDone);
  done.current = onDone;
  const armed = held !== null && onDone !== null;
  useEffect((): (() => void) | void => {
    const duration = READ_HOLD_MS[pace];
    if (!armed || duration === null) return;
    const timer = setTimeout(() => done.current?.(), duration);
    return () => clearTimeout(timer);
  }, [armed, held, pace]);
}
