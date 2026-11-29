/**
 * Moving a card within your own hand: a drag, and the keyboard's equivalent.
 *
 * Issue 332. Magic Online lets a player drag a card along the hand to where
 * they want it, and `../routes/play/hand-order.ts` keeps where they put it. This
 * file recognizes the gesture and reports one fact, *move this card to this
 * place in the row*, which is never a game action: the caller rearranges what
 * it draws and the kernel hears nothing.
 *
 * # One pointer stream, read the way `../card/press.ts` reads it
 *
 * The recognizer is the drag `press.ts` names and leaves out: the same Pointer
 * Events stream, and `PRESS_SLOP_PX` as the point where a press stops being a
 * press. Under the slop a press is still a tap, a long press or a repeat, and
 * nothing here touches it. Past the slop this file decides whether it is a drag.
 *
 * **A mouse or a pen** drags on any direction of travel, because neither
 * scrolls the row by moving.
 *
 * **A finger** drags only when it travels up or down first. Sideways is the
 * row's own scroll, and a hand that overflows on a phone has to stay
 * scrollable, so a finger that moves sideways first is left to the browser and
 * this recognizer lets go. That is also why the row carries `touch-action:
 * pan-x` while a drag is possible: the browser keeps the sideways pan and
 * hands the vertical travel to the page, where this file can read it. A card
 * lifted that way then follows the finger in any direction.
 *
 * Listeners are attached to the row rather than to each card, so neither
 * `./CardSlot.ts` nor `../card/Card.ts` learns about reordering, and an inert
 * card (one with no move on offer) can be moved like any other: where a card
 * sits in a hand has nothing to do with whether it can be played.
 *
 * # A drop is not a click
 *
 * A mouse drag ends in a `click` on the card it started on. `press.ts` solved
 * the same problem for the long press by claiming the click that follows the
 * gesture, and this does the same, one level up: the next click inside the row
 * after a drop is stopped in the capture phase before the card sees it, so a
 * drop never also selects the card.
 *
 * # The keyboard
 *
 * A drag with no keyboard route is a gesture some players do not have. With a
 * card focused, Shift with the left or right arrow moves it one place. Not Alt:
 * Alt with an arrow is the browser's back and forward.
 */
import { useCallback, useEffect, useRef } from 'react';
import { PRESS_SLOP_PX } from '../card/press';

/** Where the dragged card lands: how many other cards' centers lie left of `x`. */
export function dropIndex(centers: readonly number[], x: number): number {
  return centers.filter((center) => center < x).length;
}

/** What the row tells its owner. `to` is an index into the row as drawn. */
export type HandMove = (key: string, to: number) => void;

interface Box {
  readonly left: number;
  readonly right: number;
}

interface Styled {
  readonly style: Record<string, string>;
}

interface SlotNode extends Styled {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect(): Box;
  querySelector(selector: string): { focus(): void } | null;
}

interface RowNode extends Styled {
  readonly children: ArrayLike<SlotNode>;
  addEventListener(type: string, listener: (event: never) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: never) => void, capture?: boolean): void;
  setPointerCapture?(id: number): void;
}

interface Closest {
  closest(selector: string): unknown;
}

interface PointerRead {
  readonly pointerType: string;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly target: unknown;
}

interface KeyRead {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly target: unknown;
  preventDefault(): void;
}

interface Stoppable {
  preventDefault(): void;
  stopPropagation(): void;
}

const HELD_SLOT = ".mtg-slot[data-slot='hand'][data-permanent-key]";

function isRow(node: unknown): node is RowNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    typeof (node as Partial<RowNode>).addEventListener === 'function' &&
    typeof (node as Partial<RowNode>).style === 'object'
  );
}

function slotOf(target: unknown): SlotNode | null {
  if (typeof target !== 'object' || target === null) return null;
  if (typeof (target as Partial<Closest>).closest !== 'function') return null;
  const found = (target as Closest).closest(HELD_SLOT);
  return typeof found === 'object' && found !== null ? (found as SlotNode) : null;
}

function heldSlots(row: RowNode): readonly SlotNode[] {
  return Array.from(row.children).filter(
    (child) =>
      child.getAttribute('data-slot') === 'hand' && child.getAttribute('data-permanent-key') !== null,
  );
}

function center(slot: SlotNode): number {
  const box = slot.getBoundingClientRect();
  return (box.left + box.right) / 2;
}

interface Drag {
  readonly key: string;
  readonly slot: SlotNode;
  readonly pointer: number;
  readonly touch: boolean;
  readonly startX: number;
  readonly startY: number;
  /** The other cards' centers when the drag began, before anything moved. */
  centers: readonly number[] | null;
}

/** Everything one row needs to recognize a drag; the ref callback attaches it. */
function attach(
  row: RowNode,
  onMove: () => HandMove | undefined,
  refocus: (key: string) => void,
): () => void {
  let drag: Drag | null = null;
  let swallowClick = false;

  const lift = (held: Drag): void => {
    held.centers = heldSlots(row)
      .filter((slot) => slot !== held.slot)
      .map(center);
    held.slot.setAttribute('data-dragging', 'true');
    held.slot.style['zIndex'] = '5';
    row.setPointerCapture?.(held.pointer);
  };

  const release = (): void => {
    if (drag === null) return;
    drag.slot.removeAttribute('data-dragging');
    drag.slot.style['transform'] = '';
    drag.slot.style['zIndex'] = '';
    drag = null;
  };

  const down = (event: PointerRead): void => {
    if (onMove() === undefined || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const slot = slotOf(event.target);
    const key = slot?.getAttribute('data-permanent-key') ?? null;
    if (slot === null || key === null) return;
    release();
    drag = {
      key,
      slot,
      pointer: event.pointerId,
      touch: event.pointerType === 'touch',
      startX: event.clientX,
      startY: event.clientY,
      centers: null,
    };
  };

  const move = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (held.centers === null) {
      if (Math.abs(dx) <= PRESS_SLOP_PX && Math.abs(dy) <= PRESS_SLOP_PX) return;
      // A finger that goes sideways first is scrolling the row.
      if (held.touch && Math.abs(dx) >= Math.abs(dy)) {
        drag = null;
        return;
      }
      lift(held);
    }
    held.slot.style['transform'] = `translate(${String(dx)}px, ${String(dy)}px)`;
  };

  const up = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    const centers = held.centers;
    release();
    if (centers === null) return;
    swallowClick = true;
    onMove()?.(held.key, dropIndex(centers, event.clientX));
  };

  const cancel = (event: PointerRead): void => {
    if (drag?.pointer === event.pointerId) release();
  };

  const click = (event: Stoppable): void => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const key = (event: KeyRead): void => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (step === 0 || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const report = onMove();
    const slot = slotOf(event.target);
    const moved = slot?.getAttribute('data-permanent-key') ?? null;
    if (report === undefined || slot === null || moved === null) return;
    const at = heldSlots(row).indexOf(slot);
    if (at < 0) return;
    event.preventDefault();
    refocus(moved);
    report(moved, at + step);
  };

  // A pointerdown clears any stale claim: a click that a drop claimed and the
  // browser then never delivered must not swallow the next real one.
  const fresh = (): void => {
    swallowClick = false;
  };

  const listeners: readonly (readonly [string, (event: never) => void, boolean])[] = [
    ['pointerdown', fresh, true],
    ['pointerdown', down, false],
    ['pointermove', move, false],
    ['pointerup', up, false],
    ['pointercancel', cancel, false],
    ['click', click, true],
    ['keydown', key, false],
  ];
  for (const [type, listener, capture] of listeners) row.addEventListener(type, listener, capture);
  return (): void => {
    release();
    for (const [type, listener, capture] of listeners) row.removeEventListener(type, listener, capture);
  };
}

/**
 * The row's drag and its keyboard twin, as a ref callback for the row element.
 *
 * `onMove` absent means the hand is sorted, and then nothing drags and the row
 * gets its ordinary touch behavior back. The callback is read at the moment a
 * move ends, so a drag that spans a re-render reports to the current owner.
 */
export function useHandDrag(onMove: HandMove | undefined): (node: unknown) => void {
  const latest = useRef<HandMove | undefined>(onMove);
  latest.current = onMove;
  const row = useRef<RowNode | null>(null);
  const detach = useRef<(() => void) | null>(null);
  // The card a key moved, so it can be handed the ring back once it has been
  // redrawn in its new place; moving a node out of the document drops focus.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const node = row.current;
    if (node !== null) node.style['touchAction'] = onMove === undefined ? '' : 'pan-x';
    const key = refocus.current;
    refocus.current = null;
    if (node === null || key === null) return;
    const slot = heldSlots(node).find((one) => one.getAttribute('data-permanent-key') === key);
    slot?.querySelector('button')?.focus();
  });

  useEffect(
    () => (): void => {
      detach.current?.();
      detach.current = null;
    },
    [],
  );

  // Stable, so React does not detach and reattach the row on every render,
  // which would drop a drag in progress whenever the table redraws under it.
  return useCallback((node: unknown): void => {
    const next = isRow(node) ? node : null;
    if (next === row.current) return;
    detach.current?.();
    detach.current = null;
    row.current = next;
    if (next === null) return;
    next.style['touchAction'] = latest.current === undefined ? '' : 'pan-x';
    detach.current = attach(
      next,
      () => latest.current,
      (key) => {
        refocus.current = key;
      },
    );
  }, []);
}
