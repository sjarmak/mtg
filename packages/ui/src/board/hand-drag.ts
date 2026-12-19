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

/** Dropping a held card onto a ready on-table avatar button (e.g. Momir). */
export interface AvatarDrop {
  /** Hand card keys that may be dropped onto a ready avatar button. */
  readonly cardKeys: ReadonlySet<string>;
  /** Called when a qualifying card is released over `.mtg-avatar-action[data-ready='true']`. */
  readonly onDrop: (key: string, avatarKey?: string) => void;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top?: number;
  readonly bottom?: number;
  readonly width?: number;
  readonly height?: number;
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
  cloneNode?(deep?: boolean): unknown;
}

interface GhostNode extends Styled {
  setAttribute(name: string, value: string): void;
  remove?(): void;
}

interface AvatarTargetNode {
  getBoundingClientRect(): Box;
  getAttribute?(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

interface HostDoc {
  readonly body?: {
    appendChild(node: unknown): void;
  };
  querySelector?(selector: string): unknown;
  querySelectorAll?(selector: string): ArrayLike<unknown>;
}

interface RowNode extends Styled {
  readonly children: ArrayLike<SlotNode>;
  readonly scrollWidth?: number;
  readonly clientWidth?: number;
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
const READY_AVATAR_BUTTON = ".mtg-avatar-action[data-ready='true']";
const AVATAR_DROP_SLOP_PX = 16;

function hostDoc(): HostDoc | null {
  const doc = (globalThis as unknown as { readonly document?: HostDoc }).document;
  return doc ?? null;
}

function readyAvatarButtonAt(x: number, y: number): AvatarTargetNode | null {
  const doc = hostDoc();
  if (doc === null) return null;
  if (typeof doc.querySelectorAll === 'function') {
    const list = doc.querySelectorAll(READY_AVATAR_BUTTON);
    for (let i = 0; i < list.length; i += 1) {
      const candidate = list[i];
      if (typeof candidate === 'object' && candidate !== null && pointHitsAvatar(candidate as AvatarTargetNode, x, y)) {
        return candidate as AvatarTargetNode;
      }
    }
    return null;
  }
  const found = doc.querySelector?.(READY_AVATAR_BUTTON);
  if (typeof found !== 'object' || found === null) return null;
  return pointHitsAvatar(found as AvatarTargetNode, x, y) ? (found as AvatarTargetNode) : null;
}

function pointHitsAvatar(button: AvatarTargetNode, x: number, y: number): boolean {
  const box = button.getBoundingClientRect();
  const top = box.top ?? 0;
  const bottom = box.bottom ?? 0;
  return (
    x >= box.left - AVATAR_DROP_SLOP_PX &&
    x <= box.right + AVATAR_DROP_SLOP_PX &&
    y >= top - AVATAR_DROP_SLOP_PX &&
    y <= bottom + AVATAR_DROP_SLOP_PX
  );
}

function rowScrollsHorizontally(row: RowNode): boolean {
  if (row.scrollWidth === undefined || row.clientWidth === undefined) return true;
  return row.scrollWidth > row.clientWidth + 2;
}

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
  readonly canReorder: boolean;
  readonly canAvatarDrop: boolean;
  /** The other cards' centers when the drag began, before anything moved. */
  centers: readonly number[] | null;
  ghost: GhostNode | null;
  hoveredAvatar: AvatarTargetNode | null;
}

/** Everything one row needs to recognize a drag; the ref callback attaches it. */
function attach(
  row: RowNode,
  onMove: () => HandMove | undefined,
  onAvatar: () => AvatarDrop | undefined,
  refocus: (key: string) => void,
): () => void {
  let drag: Drag | null = null;
  let swallowClick = false;

  const clearAvatarHover = (held: Drag): void => {
    if (held.hoveredAvatar !== null) {
      held.hoveredAvatar.removeAttribute('data-drop-hover');
      held.hoveredAvatar = null;
    }
  };

  const lift = (held: Drag): void => {
    held.centers = heldSlots(row)
      .filter((slot) => slot !== held.slot)
      .map(center);
    held.slot.setAttribute('data-dragging', 'true');
    row.setPointerCapture?.(held.pointer);

    // When a card can be dropped on an on-table avatar button (e.g. Momir),
    // mount a fixed-position ghost so the card glides past the rail's overflow clip.
    const body = hostDoc()?.body;
    const box = held.slot.getBoundingClientRect();
    if (
      held.canAvatarDrop &&
      body !== undefined &&
      held.slot.cloneNode !== undefined &&
      box.width !== undefined &&
      box.height !== undefined &&
      box.width > 0 &&
      box.height > 0
    ) {
      const cloned = held.slot.cloneNode(true) as GhostNode;
      cloned.setAttribute('data-drag-ghost', 'true');
      cloned.style['position'] = 'fixed';
      cloned.style['left'] = `${String(box.left)}px`;
      cloned.style['top'] = `${String(box.top ?? 0)}px`;
      cloned.style['width'] = `${String(box.width)}px`;
      cloned.style['height'] = `${String(box.height)}px`;
      cloned.style['margin'] = '0';
      cloned.style['pointerEvents'] = 'none';
      cloned.style['zIndex'] = '80';
      cloned.style['transform'] = 'translate3d(0px, 0px, 0px) scale(1.04)';
      body.appendChild(cloned);
      held.ghost = cloned;
      held.slot.style['opacity'] = '0.32';
      return;
    }

    held.slot.style['zIndex'] = '5';
  };

  const release = (): void => {
    if (drag === null) return;
    clearAvatarHover(drag);
    drag.ghost?.remove?.();
    drag.ghost = null;
    drag.slot.removeAttribute('data-dragging');
    drag.slot.style['transform'] = '';
    drag.slot.style['zIndex'] = '';
    drag.slot.style['opacity'] = '';
    drag = null;
  };

  const down = (event: PointerRead): void => {
    const moveCb = onMove();
    const avatarCb = onAvatar();
    if (
      (moveCb === undefined && (avatarCb === undefined || avatarCb.cardKeys.size === 0)) ||
      (event.pointerType === 'mouse' && event.button !== 0)
    ) {
      return;
    }
    const slot = slotOf(event.target);
    const key = slot?.getAttribute('data-permanent-key') ?? null;
    if (slot === null || key === null) return;
    const canReorder = moveCb !== undefined;
    const canAvatarDrop = avatarCb?.cardKeys.has(key) === true;
    if (!canReorder && !canAvatarDrop) return;
    release();
    drag = {
      key,
      slot,
      pointer: event.pointerId,
      touch: event.pointerType === 'touch',
      startX: event.clientX,
      startY: event.clientY,
      canReorder,
      canAvatarDrop,
      centers: null,
      ghost: null,
      hoveredAvatar: null,
    };
  };

  const move = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (held.centers === null) {
      if (Math.abs(dx) <= PRESS_SLOP_PX && Math.abs(dy) <= PRESS_SLOP_PX) return;
      // When a touch row actually overflows horizontally, a sideways drag scrolls the row.
      if (held.touch && Math.abs(dx) >= Math.abs(dy) && rowScrollsHorizontally(row)) {
        drag = null;
        return;
      }
      lift(held);
    }

    let overAvatar = false;
    if (held.canAvatarDrop) {
      const target = readyAvatarButtonAt(event.clientX, event.clientY);
      if (target !== null) {
        overAvatar = true;
        if (held.hoveredAvatar !== target) {
          clearAvatarHover(held);
          target.setAttribute('data-drop-hover', 'true');
          held.hoveredAvatar = target;
        }
      } else {
        clearAvatarHover(held);
      }
    }

    if (held.ghost !== null) {
      const scale = overAvatar ? '0.88' : '1.04';
      held.ghost.style['transform'] = `translate3d(${String(dx)}px, ${String(dy)}px, 0px) scale(${scale})`;
    } else {
      held.slot.style['transform'] = `translate(${String(dx)}px, ${String(dy)}px)`;
    }
  };

  const up = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    const centers = held.centers;
    const avatarTarget = held.canAvatarDrop ? readyAvatarButtonAt(event.clientX, event.clientY) : null;
    const droppedOnAvatar = centers !== null && held.canAvatarDrop && avatarTarget !== null;
    const avatarKey = avatarTarget?.getAttribute?.('data-avatar-key') ?? undefined;
    const canReorder = held.canReorder;
    const key = held.key;
    release();
    if (centers === null) return;
    swallowClick = true;
    if (droppedOnAvatar) {
      onAvatar()?.onDrop(key, avatarKey);
      return;
    }
    if (canReorder) {
      onMove()?.(key, dropIndex(centers, event.clientX));
    }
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
export function useHandDrag(
  onMove: HandMove | undefined,
  avatarDrop?: AvatarDrop | undefined,
): (node: unknown) => void {
  const latestMove = useRef<HandMove | undefined>(onMove);
  latestMove.current = onMove;
  const latestAvatar = useRef<AvatarDrop | undefined>(avatarDrop);
  latestAvatar.current = avatarDrop;
  const row = useRef<RowNode | null>(null);
  const detach = useRef<(() => void) | null>(null);
  // The card a key moved, so it can be handed the ring back once it has been
  // redrawn in its new place; moving a node out of the document drops focus.
  const refocus = useRef<string | null>(null);

  const active = onMove !== undefined || (avatarDrop !== undefined && avatarDrop.cardKeys.size > 0);

  useEffect(() => {
    const node = row.current;
    if (node !== null) node.style['touchAction'] = active ? 'pan-x' : '';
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
    const isEnabled =
      latestMove.current !== undefined ||
      (latestAvatar.current !== undefined && latestAvatar.current.cardKeys.size > 0);
    next.style['touchAction'] = isEnabled ? 'pan-x' : '';
    detach.current = attach(
      next,
      () => latestMove.current,
      () => latestAvatar.current,
      (key) => {
        refocus.current = key;
      },
    );
  }, []);
}
