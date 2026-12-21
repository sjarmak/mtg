import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { LONG_PRESS_MS, PRESS_SLOP_PX } from '../../card/press';
import { asClosest } from './focus';
import { inspectedKey } from './inspect';

interface Point {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

export function phoneCardKey(target: unknown): string | null {
  const card = asClosest(target)?.closest('.mtg-slot > .mtg-card, .mtg-stack__thumb');
  return inspectedKey(card);
}

export function usePhoneCard(
  enabled: boolean,
  revision: string,
  open: (event: { readonly target: unknown }) => void,
): {
  readonly onPointerDownCapture: (event: PointerEvent) => void;
  readonly onPointerMoveCapture: (event: PointerEvent) => void;
  readonly onPointerUpCapture: (event: PointerEvent) => void;
  readonly onPointerCancelCapture: (event: PointerEvent) => void;
  readonly onTouchClick: (event: MouseEvent) => void;
} {
  const down = useRef<Point | null>(null);
  const suppressClick = useRef(false);
  const movedPress = useRef(false);
  const moveClearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      clearTimeout(down.current?.timer);
      if (moveClearTimer.current !== null) clearTimeout(moveClearTimer.current);
    },
    [enabled, revision],
  );

  function endPress(event: PointerEvent): void {
    if (down.current?.id !== event.pointerId) return;
    clearTimeout(down.current.timer);
    down.current = null;
  }

  return {
    onPointerDownCapture(event): void {
      clearTimeout(down.current?.timer);
      if (moveClearTimer.current !== null) {
        clearTimeout(moveClearTimer.current);
        moveClearTimer.current = null;
      }
      down.current = null;
      suppressClick.current = false;
      movedPress.current = false;
      if (!enabled) return;
      const { target, pointerId, pointerType, isPrimary, clientX, clientY } = event;
      if (pointerType !== 'touch' || !isPrimary || phoneCardKey(target) === null) return;
      const timer = setTimeout(() => {
        suppressClick.current = true;
        open({ target });
      }, LONG_PRESS_MS);
      down.current = { id: pointerId, x: clientX, y: clientY, timer };
    },
    onPointerMoveCapture(event): void {
      const start = down.current;
      if (start?.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) <= PRESS_SLOP_PX) return;
      suppressClick.current = true;
      movedPress.current = true;
      endPress(event);
    },
    onPointerUpCapture(event): void {
      endPress(event);
      if (movedPress.current) {
        if (moveClearTimer.current !== null) clearTimeout(moveClearTimer.current);
        moveClearTimer.current = setTimeout(() => {
          movedPress.current = false;
          moveClearTimer.current = null;
        }, 80);
      }
    },
    onPointerCancelCapture(event): void {
      if (down.current?.id === event.pointerId) {
        suppressClick.current = false;
        movedPress.current = false;
      }
      endPress(event);
    },
    onTouchClick(event): void {
      if (!enabled) return;
      if (movedPress.current || (event.detail > 0 && suppressClick.current)) {
        movedPress.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const face = asClosest(event.target);
      if (event.detail === 0 && face?.closest('.mtg-slot > .mtg-card[data-interactive="false"]')) {
        event.stopPropagation();
        open(event);
      }
    },
  };
}
