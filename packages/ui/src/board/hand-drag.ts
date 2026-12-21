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
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRESS_SLOP_PX } from '../card/press';
import { triggerHaptic } from '../haptics';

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

/** Vertical lift-to-play shortcut for playable hand cards on touch pointers. */
export interface LiftToPlay {
  /** Hand card keys that currently have legal actions (`playable !== false`). */
  readonly playableKeys: ReadonlySet<string>;
  /** Called once on release past the play-zone threshold. */
  readonly onPlay: (key: string) => void;
}

export interface HandLiftCue {
  readonly key: string;
  readonly ready: boolean;
}

export interface HandDragResult {
  readonly ref: (node: unknown) => void;
  readonly scrubKey: string | null;
  readonly liftCue: HandLiftCue | null;
  readonly rowTopPx: number | null;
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
  removeAttribute?(name: string): void;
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
  addEventListener?(
    type: string,
    listener: (event: never) => void,
    options?: boolean | { capture?: boolean; once?: boolean },
  ): void;
  removeEventListener?(
    type: string,
    listener: (event: never) => void,
    options?: boolean | { capture?: boolean; once?: boolean },
  ): void;
}

interface RowNode extends Styled {
  readonly children: ArrayLike<SlotNode>;
  readonly scrollWidth?: number;
  readonly clientWidth?: number;
  getBoundingClientRect?(): Box;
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
const AVATAR_DROP_SLOP_PX = 24;
const MIN_LIFT_PLAY_DY_PX = 48;
const PLAY_ZONE_CLEARANCE_PX = 24;
const FALLBACK_LIFT_PLAY_DY_PX = 64;
const SCRUB_GAP_SLOP_PX = 8;
const SCRUB_ROW_SLOP_PX = 20;
const TRAILING_CLICK_GUARD_MS = 80;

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
      if (
        typeof candidate === 'object' &&
        candidate !== null &&
        pointHitsAvatar(candidate as AvatarTargetNode, x, y)
      ) {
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

function slotAtPoint(row: RowNode, x: number, y: number, target: unknown): string | null {
  const slots = heldSlots(row);
  let hasGeometry = false;
  let nearestKey: string | null = null;
  let nearestDist = Infinity;
  for (const slot of slots) {
    const box = slot.getBoundingClientRect();
    const top = box.top ?? 0;
    const bottom = box.bottom ?? 0;
    const width = box.width ?? box.right - box.left;
    const height = box.height ?? bottom - top;
    if (width <= 0 && height <= 0) continue;
    hasGeometry = true;
    if (x >= box.left && x <= box.right && y >= top && y <= bottom) {
      return slot.getAttribute('data-permanent-key');
    }
    if (y >= top - SCRUB_ROW_SLOP_PX && y <= bottom + SCRUB_ROW_SLOP_PX) {
      const gapDist = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
      if (gapDist <= SCRUB_GAP_SLOP_PX && gapDist < nearestDist) {
        nearestDist = gapDist;
        nearestKey = slot.getAttribute('data-permanent-key');
      }
    }
  }
  if (hasGeometry) return nearestKey;
  return slotOf(target)?.getAttribute('data-permanent-key') ?? null;
}

function rowTopEdge(row: RowNode, slot: SlotNode): number | null {
  const rowBox = row.getBoundingClientRect?.();
  if (rowBox !== undefined) {
    const height = rowBox.height ?? (rowBox.bottom ?? 0) - (rowBox.top ?? 0);
    if (height > 0 || (rowBox.top ?? 0) > 0) return rowBox.top ?? 0;
  }
  const slotBox = slot.getBoundingClientRect();
  const slotHeight = slotBox.height ?? (slotBox.bottom ?? 0) - (slotBox.top ?? 0);
  if (slotHeight > 0 || (slotBox.top ?? 0) > 0) return slotBox.top ?? 0;
  return null;
}

function isPastPlayThreshold(row: RowNode, slot: SlotNode, clientY: number, dy: number): boolean {
  const top = rowTopEdge(row, slot);
  if (top === null) return dy <= -FALLBACK_LIFT_PLAY_DY_PX;
  return dy <= -MIN_LIFT_PLAY_DY_PX && clientY <= top - PLAY_ZONE_CLEARANCE_PX;
}

function isTouchPointer(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

type DragMode = 'pending' | 'scrub' | 'lift';

interface Drag {
  readonly key: string;
  readonly slot: SlotNode;
  readonly pointer: number;
  readonly touch: boolean;
  readonly startX: number;
  readonly startY: number;
  readonly revision: string | number | undefined;
  readonly canReorder: boolean;
  readonly canAvatarDrop: boolean;
  readonly canLiftPlay: boolean;
  mode: DragMode;
  /** The other cards' centers when the lift began, before anything moved. */
  centers: readonly number[] | null;
  ghost: GhostNode | null;
  hoveredAvatar: AvatarTargetNode | null;
  reachedPlayZone: boolean;
  lastScrubKey: string | null;
  lastCueReady: boolean | null;
}

/** Everything one row needs to recognize scrub, lift-to-play, avatar drop, and reorder. */
function attach(
  row: RowNode,
  onMove: () => HandMove | undefined,
  onAvatar: () => AvatarDrop | undefined,
  onLiftPlay: () => LiftToPlay | undefined,
  getRevision: () => string | number | undefined,
  onScrub: (key: string | null, rowTopPx: number | null) => void,
  onLiftCue: (cue: HandLiftCue | null, rowTopPx: number | null) => void,
  refocus: (key: string) => void,
): { readonly detach: () => void; readonly abortForRevision: () => void } {
  let drag: Drag | null = null;
  let swallowClick = false;
  let swallowTimer: ReturnType<typeof setTimeout> | null = null;

  const disarmSwallow = (): void => {
    swallowClick = false;
    if (swallowTimer !== null) {
      clearTimeout(swallowTimer);
      swallowTimer = null;
    }
  };

  const armSwallow = (): void => {
    disarmSwallow();
    swallowClick = true;
    swallowTimer = setTimeout(disarmSwallow, TRAILING_CLICK_GUARD_MS);
  };

  const clearAvatarHover = (held: Drag): void => {
    if (held.hoveredAvatar !== null) {
      held.hoveredAvatar.removeAttribute('data-drop-hover');
      held.hoveredAvatar = null;
    }
  };

  const lift = (held: Drag): void => {
    held.mode = 'lift';
    held.centers = heldSlots(row)
      .filter((slot) => slot !== held.slot)
      .map(center);
    held.slot.setAttribute('data-dragging', 'true');
    row.setPointerCapture?.(held.pointer);

    // Mount a fixed-position ghost when the card can leave the hand rail (Momir drop
    // or vertical lift-to-play) so the card glides past the rail's overflow clip.
    const body = hostDoc()?.body;
    const box = held.slot.getBoundingClientRect();
    if (
      (held.canAvatarDrop || held.canLiftPlay) &&
      body !== undefined &&
      held.slot.cloneNode !== undefined &&
      box.width !== undefined &&
      box.height !== undefined &&
      box.width > 0 &&
      box.height > 0
    ) {
      const cloned = held.slot.cloneNode(true) as GhostNode;
      cloned.setAttribute('data-drag-ghost', 'true');
      cloned.removeAttribute?.('data-dragging');
      cloned.removeAttribute?.('data-permanent-key');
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
    const wasScrub = drag.mode === 'scrub';
    const hadCue = drag.lastCueReady !== null;
    clearAvatarHover(drag);
    drag.ghost?.remove?.();
    drag.ghost = null;
    drag.slot.removeAttribute('data-dragging');
    drag.slot.style['transform'] = '';
    drag.slot.style['zIndex'] = '';
    drag.slot.style['opacity'] = '';
    drag = null;
    if (wasScrub) onScrub(null, null);
    if (hadCue) onLiftCue(null, null);
  };

  const abortStale = (): void => {
    if (drag === null) return;
    const activeGesture = drag.mode !== 'pending';
    release();
    if (activeGesture) {
      armSwallow();
    }
  };

  const down = (event: PointerRead): void => {
    disarmSwallow();
    const touch = isTouchPointer(event.pointerType);
    const moveCb = onMove();
    const avatarCb = onAvatar();
    const playCb = onLiftPlay();
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const slot = slotOf(event.target);
    const key = slot?.getAttribute('data-permanent-key') ?? null;
    if (slot === null || key === null) return;
    const canReorder = moveCb !== undefined;
    const canAvatarDrop = avatarCb?.cardKeys.has(key) === true;
    const canLiftPlay = touch && playCb?.playableKeys.has(key) === true;
    if (!touch && !canReorder && !canAvatarDrop) return;
    release();
    drag = {
      key,
      slot,
      pointer: event.pointerId,
      touch,
      startX: event.clientX,
      startY: event.clientY,
      revision: getRevision(),
      canReorder,
      canAvatarDrop,
      canLiftPlay,
      mode: 'pending',
      centers: null,
      ghost: null,
      hoveredAvatar: null,
      reachedPlayZone: false,
      lastScrubKey: null,
      lastCueReady: null,
    };
  };

  const move = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    if (getRevision() !== held.revision) {
      abortStale();
      return;
    }
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (held.mode === 'pending') {
      if (Math.abs(dx) <= PRESS_SLOP_PX && Math.abs(dy) <= PRESS_SLOP_PX) return;
      // Sideways touch travel enters read-first hand scrub, unless dragging a drop-eligible card
      // directly onto the ready avatar button (or dragging the rightmost card right toward it).
      const slots = heldSlots(row);
      const isRightmost = slots.length > 0 && slots[slots.length - 1] === held.slot;
      const intendsAvatarDrop =
        held.canAvatarDrop &&
        (readyAvatarButtonAt(event.clientX, event.clientY) !== null || (dx > 0 && isRightmost));
      if (held.touch && Math.abs(dx) >= Math.abs(dy) && !intendsAvatarDrop) {
        held.mode = 'scrub';
        const nextKey = slotAtPoint(row, event.clientX, event.clientY, event.target) ?? held.key;
        held.lastScrubKey = nextKey;
        onScrub(nextKey, rowTopEdge(row, held.slot));
        triggerHaptic('selection');
        return;
      }
      // Touch downward drag without reorder has nothing to lift.
      if (held.touch && dy > 0 && !held.canReorder && !held.canAvatarDrop) {
        drag = null;
        return;
      }
      if (!held.canReorder && !held.canAvatarDrop && !(held.canLiftPlay && dy < 0)) {
        drag = null;
        return;
      }
      lift(held);
    }

    if (held.mode === 'scrub') {
      if (held.canAvatarDrop && readyAvatarButtonAt(event.clientX, event.clientY) !== null) {
        onScrub(null, null);
        held.lastScrubKey = null;
        lift(held);
      } else {
        const nextKey = slotAtPoint(row, event.clientX, event.clientY, event.target);
        if (nextKey !== held.lastScrubKey) {
          held.lastScrubKey = nextKey;
          onScrub(nextKey, rowTopEdge(row, held.slot));
          if (nextKey !== null) triggerHaptic('selection');
        }
        return;
      }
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

    let playReady = false;
    if (held.canLiftPlay && !overAvatar) {
      playReady = isPastPlayThreshold(row, held.slot, event.clientY, dy);
      if (playReady) held.reachedPlayZone = true;
      if (held.lastCueReady !== playReady) {
        held.lastCueReady = playReady;
        onLiftCue({ key: held.key, ready: playReady }, rowTopEdge(row, held.slot));
        if (playReady) triggerHaptic('selection');
      }
      held.ghost?.setAttribute('data-play-ready', playReady ? 'true' : 'false');
    } else if (held.lastCueReady !== null) {
      held.lastCueReady = null;
      onLiftCue(null, null);
      held.ghost?.removeAttribute?.('data-play-ready');
    }

    if (held.ghost !== null) {
      const scale = overAvatar ? '0.88' : playReady ? '1.08' : '1.04';
      held.ghost.style['transform'] = `translate3d(${String(dx)}px, ${String(dy)}px, 0px) scale(${scale})`;
    } else {
      held.slot.style['transform'] = `translate(${String(dx)}px, ${String(dy)}px)`;
    }
  };

  const up = (event: PointerRead): void => {
    const held = drag;
    if (held === null || held.pointer !== event.pointerId) return;
    if (getRevision() !== held.revision) {
      abortStale();
      return;
    }
    const mode = held.mode;
    const centers = held.centers;
    const dy = event.clientY - held.startY;
    const avatarTarget = held.canAvatarDrop ? readyAvatarButtonAt(event.clientX, event.clientY) : null;
    const droppedOnAvatar =
      mode === 'lift' && centers !== null && held.canAvatarDrop && avatarTarget !== null;
    const avatarKey = avatarTarget?.getAttribute?.('data-avatar-key') ?? undefined;
    const pastZone = isPastPlayThreshold(row, held.slot, event.clientY, dy);
    const playCb = onLiftPlay();
    const pastThreshold =
      mode === 'lift' &&
      held.canLiftPlay &&
      !droppedOnAvatar &&
      pastZone &&
      playCb?.playableKeys.has(held.key) === true;
    const canReorder = held.canReorder && !held.reachedPlayZone && !pastZone;
    const key = held.key;
    release();
    if (mode === 'pending') return;
    armSwallow();
    if (mode === 'scrub') return;
    if (centers === null) return;
    if (droppedOnAvatar) {
      onAvatar()?.onDrop(key, avatarKey);
      return;
    }
    if (pastThreshold) {
      playCb?.onPlay(key);
      return;
    }
    if (canReorder) {
      onMove()?.(key, dropIndex(centers, event.clientX));
    }
  };

  const cancel = (event: PointerRead): void => {
    if (drag?.pointer === event.pointerId) {
      disarmSwallow();
      release();
    }
  };

  const click = (event: Stoppable): void => {
    if (!swallowClick) return;
    disarmSwallow();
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
    disarmSwallow();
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
  return {
    abortForRevision: abortStale,
    detach: (): void => {
      disarmSwallow();
      release();
      for (const [type, listener, capture] of listeners) row.removeEventListener(type, listener, capture);
    },
  };
}

/**
 * The row's drag, touch scrub, vertical lift-to-play, and keyboard twin.
 *
 * `onMove` absent means the hand is sorted, and then nothing reorders. The
 * callbacks and `decisionRevision` are read off refs so a render mid-gesture
 * can abort safely without detaching the row listeners.
 */
export function useHandDrag(
  onMove: HandMove | undefined,
  avatarDrop?: AvatarDrop | undefined,
  liftToPlay?: LiftToPlay | undefined,
  decisionRevision?: string | number | undefined,
): HandDragResult {
  const latestMove = useRef<HandMove | undefined>(onMove);
  latestMove.current = onMove;
  const latestAvatar = useRef<AvatarDrop | undefined>(avatarDrop);
  latestAvatar.current = avatarDrop;
  const latestLiftPlay = useRef<LiftToPlay | undefined>(liftToPlay);
  latestLiftPlay.current = liftToPlay;
  const latestRevision = useRef<string | number | undefined>(decisionRevision);
  latestRevision.current = decisionRevision;
  const row = useRef<RowNode | null>(null);
  const controller = useRef<{ readonly detach: () => void; readonly abortForRevision: () => void } | null>(
    null,
  );
  // The card a key moved, so it can be handed the ring back once it has been
  // redrawn in its new place; moving a node out of the document drops focus.
  const refocus = useRef<string | null>(null);
  const [scrubKey, setScrubKey] = useState<string | null>(null);
  const [liftCue, setLiftCue] = useState<HandLiftCue | null>(null);
  const [rowTopPx, setRowTopPx] = useState<number | null>(null);

  const active =
    onMove !== undefined ||
    (avatarDrop !== undefined && avatarDrop.cardKeys.size > 0) ||
    (liftToPlay !== undefined && liftToPlay.playableKeys.size > 0);

  useEffect(() => {
    controller.current?.abortForRevision();
    setScrubKey(null);
    setLiftCue(null);
    setRowTopPx(null);
  }, [decisionRevision]);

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
      controller.current?.detach();
      controller.current = null;
    },
    [],
  );

  // Stable, so React does not detach and reattach the row on every render,
  // which would drop a drag in progress whenever the table redraws under it.
  const ref = useCallback((node: unknown): void => {
    const next = isRow(node) ? node : null;
    if (next === row.current) return;
    controller.current?.detach();
    controller.current = null;
    row.current = next;
    if (next === null) return;
    const isEnabled =
      latestMove.current !== undefined ||
      (latestAvatar.current !== undefined && latestAvatar.current.cardKeys.size > 0) ||
      (latestLiftPlay.current !== undefined && latestLiftPlay.current.playableKeys.size > 0);
    next.style['touchAction'] = isEnabled ? 'pan-x' : '';
    controller.current = attach(
      next,
      () => latestMove.current,
      () => latestAvatar.current,
      () => latestLiftPlay.current,
      () => latestRevision.current,
      (nextKey, topPx) => {
        setScrubKey(nextKey);
        setRowTopPx(topPx);
      },
      (nextCue, topPx) => {
        setLiftCue(nextCue);
        setRowTopPx(topPx);
      },
      (key) => {
        refocus.current = key;
      },
    );
  }, []);

  return { ref, scrubKey, liftCue, rowTopPx };
}
