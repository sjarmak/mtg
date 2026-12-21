/**
 * A place on the table with a card in it, and the whole card on hover.
 *
 * One component for the battlefield and the hand, because the two differ in
 * three attributes and agree about everything that matters: both draw the
 * `board` face, both hand the same face to the same zoom, and a second copy of
 * the zoom wiring is a second copy that can drift.
 *
 * **The zoom.** `docs/research/prior-art-board-layout.md` finds hover-zoom
 * universal (every surveyed client but Cockatrice has one, and Cockatrice is the
 * one that gives up the most) and free in layout terms, which makes it the only
 * detail channel compatible with fitting five zones on one screen. Daybreak say
 * it out loud for Magic Online: the small card is acceptable *because* zoom
 * exists.
 *
 * This docblock used to end that paragraph with "so the board face may drop the
 * rules box, and this is where the rules box went". `mtg-u69` made it false:
 * the board face prints as many lines of its own rules box as its height holds
 * (`../card/anatomy.ts`, `BOARD_REGIONS`), with no pointer event involved. So
 * the zoom is not the only copy of a permanent's rules text; it is the copy
 * that is never clipped, never ellipsized and never cut by a line the box had
 * no room for, which is a smaller claim and the true one. A docblock asserting
 * the board face has no rules box is how the rules box gets dropped again.
 *
 * Four properties it has to hold, and how:
 *
 * - **It must not swallow the click that plays the card.** The panel is a
 *   sibling of the face rather than a child, and it is `pointer-events: none`
 *   in `../styles/card.ts`. Nothing about it is in the hit-test path.
 * - **It must survive the face being a `<button>`.** It is outside the button
 *   entirely, so no interactive element is nested in another and no `div` is
 *   smuggled into phrasing content.
 * - **It must not be clipped by the well it sits in.** Every zone body on the
 *   played table is `overflow: auto`, which clips absolutely positioned
 *   descendants. The panel is `position: fixed`, and a fixed box is clipped only
 *   by an ancestor that is a containing block for it — a transform, a filter, or
 *   layout containment. That is why the slot centers its face with flexbox
 *   rather than the `translate(-50%, -50%)` it used to, and why no ancestor of
 *   a slot may take `container-type: size`.
 * - **It must add no dependency.** It is a second render of the same component
 *   revealed by `:hover` and `:focus-within`, so a keyboard gets it too.
 *
 * The panel itself is `../card/ZoomPanel.ts`, which every surface that
 * abbreviates a card draws — the graveyard browser is the second — so those
 * four properties are stated and held in one place rather than per surface.
 *
 * **A finger reaches the whole card too, and this file has no touch branch.**
 * There is no hover on a touch screen, so for as long as `:hover` was the only
 * trigger this paragraph said a touch user got nothing. Two changes since:
 * `mtg-u69` put a rules box on the board face, so the abbreviation is smaller
 * than it was, and `mtg-yg8` gave the face a long press (`../card/press.ts`)
 * whose first act is to take the focus ring — which is the second trigger
 * already in `../styles/card.ts`, `:focus-within` on the slot. So a gesture
 * reaches the panel through the machinery the keyboard was using.
 *
 * On the played table it deliberately does not: `../styles/card.ts` stands the
 * panel down under `.mtg-board` on a coarse pointer, because `mtg-aqxi.1` gives
 * the tapped card to the rail instead and two answers to one tap is one too
 * many on the screen with the least room. The Cards gallery and the deck tabs
 * keep the panel, having no rail to hand the reading to. The face's `aria-description`
 * (`../card/Card.ts`, `faceDetailText`) is the copy a screen reader hears
 * everywhere, whatever the pointer is.
 */
import { createContext, createElement, useCallback, useContext, useEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import { Card } from '../card/Card';
import type { FaceStats } from '../card/Card';
import { ZoomPanel } from '../card/ZoomPanel';
import type { CardArt } from '../card/ArtSlot';
import { glanceCueStrip } from './glance-cues';
import type { GlanceCue } from './glance-cues';

export const CardSlotPhonePlay = createContext(false);

/** Which kind of place this is. A hand slot never taps; a play slot may. */
export type SlotKind = 'play' | 'hand';

/**
 * How the slot draws the card in it: the board thumbnail every permanent wears,
 * or the art-only tile the mana base wears (`../card/Card.ts`, `CardSize`).
 *
 * A prop rather than a second slot component, because everything this file is
 * for — the zoom's four properties, the picker's placement, the marks over the
 * corner — is the same for a tile as for a face, and a land that lost any of it
 * would be a land you could not tap, could not read and could not see the
 * counters on.
 */
export type SlotFace = 'board' | 'art';

export interface CardSlotProps {
  readonly kind: SlotKind;
  readonly stableFace?: boolean;
  /** Which face the card is drawn as; absent is the board thumbnail. */
  readonly face?: SlotFace;
  readonly card: DslCard;
  readonly art?: CardArt | null;
  readonly selected?: boolean;
  readonly picked?: boolean;
  /** The face's only foot text now that no face on screen prints a collector line. */
  readonly footnote?: string;
  /** Present makes the face a button; absent leaves it inert. */
  readonly onSelect?: () => void;
  /**
   * The other two gestures on the same face: a double click, and a right click
   * or the context key. Both are dropped when the face is inert, because they
   * are gestures on a card you can act on and this slot draws cards you cannot.
   */
  readonly onActivate?: () => void;
  readonly onMenu?: () => void;
  /**
   * The card's own list of moves, drawn when it has more than one on offer.
   *
   * A sibling of the face rather than a child, for the reason the zoom is one:
   * a menu nested inside a button is an interactive element inside another, and
   * the click that picks an option would be a click on the card underneath it.
   * `../styles/board/picker.ts` takes it out of the flow the same way, so a slot in a
   * scrolling zone body cannot clip it.
   */
  readonly picker?: ReactNode;
  readonly tapped?: boolean;
  /** The permanent's current size; absent prints the card's own numbers. */
  readonly stats?: FaceStats;
  /** Current lore counters on a Saga permanent. */
  readonly lore?: number;
  /** Current planeswalker loyalty; absent prints the card's starting loyalty. */
  readonly loyalty?: number;
  /** The kernel object id, so a caller can match a rendered card back. */
  readonly permanentKey?: string;
  /**
   * Whether the reader is currently pointing at this card from somewhere else.
   *
   * `mtg-47o`. A game log line names an object; pressing or hovering that line
   * lights the object here, which is how two of one seat's Gloom Hands are told
   * apart without either of them printing a number. Written as an attribute only
   * when it is true, unlike `data-tapped`: not-pointed-at is the resting state of
   * every card on the table, and an attribute on all of them would be a fact
   * about nothing.
   */
  readonly pointed?: boolean;
  /** Counters, damage and combat flags, drawn over the slot's own corner. */
  readonly marks?: ReactNode;
  /** Visible status facts beside the face; targeting and silent marks stay anchored. */
  readonly status?: ReactNode;
  /** Minimal glanceable board/hand cues (e.g. flying, next Saga chapter), capped at 2. */
  readonly cues?: readonly GlanceCue[];
  /** A control covering the resting face, used by a permanent pile opener. */
  readonly cover?: ReactNode;
}

interface StatusStrip {
  readonly getBoundingClientRect: () => { readonly width: number };
  readonly parentElement: {
    readonly getBoundingClientRect: () => { readonly right: number };
    readonly firstElementChild: {
      readonly querySelectorAll: (selector: string) => Iterable<{
        readonly getBoundingClientRect: () => { readonly right: number };
      }>;
    };
    readonly style: {
      readonly setProperty: (name: string, value: string) => void;
      readonly removeProperty: (name: string) => void;
    };
  };
}

interface StatusHost {
  readonly requestAnimationFrame?: (callback: () => void) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly ResizeObserver?: new (callback: () => void) => {
    readonly observe: (target: unknown) => void;
    readonly disconnect: () => void;
  };
}

interface MarkBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface MarkBox {
  readonly getBoundingClientRect: () => MarkBounds;
}

interface MarkStrip extends MarkBox {
  readonly dataset: { targetGutter?: string };
  readonly querySelectorAll: (selector: string) => Iterable<MarkBox>;
  readonly parentElement: {
    readonly querySelector: (selector: string) => MarkBox | null;
    readonly querySelectorAll: (selector: string) => Iterable<MarkBox>;
  };
  readonly clientHeight: number;
  readonly scrollHeight: number;
  scrollTop: number;
  tabIndex: number;
  readonly removeAttribute: (name: string) => void;
}

function observeTargetMarks(element: unknown): (() => void) | undefined {
  if (element === null) return undefined;
  const strip = element as MarkStrip;
  const marks = [...strip.querySelectorAll('[data-mark^="targeted-"]')];
  const art = strip.parentElement.querySelector(':scope > .mtg-card > .mtg-art');
  if (marks.length < 2 || art === null) {
    delete strip.dataset.targetGutter;
    strip.removeAttribute('tabindex');
    return undefined;
  }
  const ink = [
    ...strip.parentElement.querySelectorAll(
      ':scope > .mtg-card :is(.mtg-card__name, .mtg-card__corner, .mtg-card__stats)',
    ),
  ];
  const host = globalThis as StatusHost & {
    readonly getComputedStyle?: (element: unknown) => { readonly getPropertyValue: (name: string) => string };
  };
  let measureFrame: number | undefined;
  const measure = (): void => {
    const scrollTop = strip.scrollTop;
    delete strip.dataset.targetGutter;
    if (host.getComputedStyle?.(strip).getPropertyValue('--target-fit') === '1') {
      const { left, right, top, bottom } = art.getBoundingClientRect();
      const printed = ink.map((box) => box.getBoundingClientRect());
      const spills = marks.some((mark) => {
        const r = mark.getBoundingClientRect();
        return (
          r.left < left - 0.5 ||
          r.right > right + 0.5 ||
          r.top < top - 0.5 ||
          r.bottom > bottom + 0.5 ||
          printed.some(
            (p) =>
              Math.min(r.right, p.right) - Math.max(r.left, p.left) > 0.5 &&
              Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 0.5,
          )
        );
      });
      if (spills) strip.dataset.targetGutter = '';
    }
    if (scrollTop !== 0 && strip.dataset.targetGutter === '') strip.scrollTop = scrollTop;
  };
  measure();
  const Construct = host.ResizeObserver;
  const observer =
    Construct === undefined
      ? undefined
      : new Construct(() => {
          if (measureFrame !== undefined) host.cancelAnimationFrame?.(measureFrame);
          measureFrame = host.requestAnimationFrame?.(measure);
        });
  observer?.observe(art);
  for (const box of [...ink, ...marks]) observer?.observe(box);
  const focus =
    Construct === undefined
      ? undefined
      : new Construct(() => {
          if (strip.dataset.targetGutter === '' && strip.scrollHeight > strip.clientHeight)
            strip.tabIndex = 0;
          else strip.removeAttribute('tabindex');
        });
  focus?.observe(strip);
  return () => {
    observer?.disconnect();
    focus?.disconnect();
    if (measureFrame !== undefined) host.cancelAnimationFrame?.(measureFrame);
  };
}

interface StatusObserver {
  readonly observe: (target: unknown) => void;
  readonly unobserve: (target: unknown) => void;
  readonly disconnect: () => void;
}

interface StatusBatchHost {
  readonly requestAnimationFrame?: (callback: () => void) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly ResizeObserver?: new (
    callback: (entries: readonly { readonly target: unknown }[]) => void,
  ) => StatusObserver;
}

interface StatusRecord {
  readonly strip: StatusStrip;
  readonly observed: readonly unknown[];
  lastWidth: string | null;
  lastOverhang: string | null;
}

const statusRecords = new Map<StatusStrip, StatusRecord>();
const statusByTarget = new WeakMap<object, StatusStrip>();
const dirtyStatuses = new Set<StatusStrip>();
let statusFrame: number | undefined;
let sharedStatusObserver: StatusObserver | null | undefined;

function flushStatusMeasures(): void {
  statusFrame = undefined;
  if (dirtyStatuses.size === 0) return;
  const batch = [...dirtyStatuses];
  dirtyStatuses.clear();
  // Read all geometry before writing any CSS custom property so multiple status
  // cards on a crowded board never interleave layout reads and writes.
  const writes: (() => void)[] = [];
  for (const strip of batch) {
    const record = statusRecords.get(strip);
    if (record === undefined) continue;
    const width = `${String(strip.getBoundingClientRect().width)}px`;
    const edge = strip.parentElement.getBoundingClientRect().right;
    const printed = strip.parentElement.firstElementChild.querySelectorAll(
      '.mtg-card__name,.mtg-card__type,.mtg-card__corner,.mtg-card__pt',
    );
    const overhang = `${String(
      Math.max(0, ...Array.from(printed, (node) => node.getBoundingClientRect().right - edge)),
    )}px`;
    if (record.lastWidth !== width || record.lastOverhang !== overhang) {
      record.lastWidth = width;
      record.lastOverhang = overhang;
      writes.push(() => {
        strip.parentElement.style.setProperty('--status-width', width);
        strip.parentElement.style.setProperty('--status-overhang', overhang);
      });
    }
  }
  for (const write of writes) write();
}

function scheduleStatusMeasure(strip: StatusStrip): void {
  dirtyStatuses.add(strip);
  const host = globalThis as StatusBatchHost;
  if (host.requestAnimationFrame === undefined) {
    flushStatusMeasures();
    return;
  }
  if (statusFrame === undefined) {
    statusFrame = host.requestAnimationFrame(flushStatusMeasures);
  }
}

function statusObserver(): StatusObserver | null {
  if (sharedStatusObserver !== undefined) return sharedStatusObserver;
  const Construct = (globalThis as StatusBatchHost).ResizeObserver;
  if (Construct === undefined) {
    sharedStatusObserver = null;
    return null;
  }
  sharedStatusObserver = new Construct((entries) => {
    for (const entry of entries) {
      if (entry.target !== null && typeof entry.target === 'object') {
        const strip = statusByTarget.get(entry.target);
        if (strip !== undefined) scheduleStatusMeasure(strip);
      }
    }
  });
  return sharedStatusObserver;
}

function marksSignature(marks: ReactNode): string {
  if (marks === undefined || marks === null || typeof marks === 'boolean') return '';
  if (Array.isArray(marks)) {
    return marks
      .map((item, index) => {
        if (item !== null && typeof item === 'object' && 'key' in item) {
          return String((item as { readonly key?: unknown }).key ?? index);
        }
        return String(index);
      })
      .join('|');
  }
  if (typeof marks === 'object' && 'key' in marks) {
    return String((marks as { readonly key?: unknown }).key ?? '1');
  }
  return '1';
}

export function CardSlot(props: CardSlotProps): ReactElement {
  const marksNodeRef = useRef<unknown>(null);
  const marksRef = useCallback((element: unknown): void => {
    marksNodeRef.current = element;
  }, []);
  const marksKey = marksSignature(props.marks);
  useEffect(() => {
    const element = marksNodeRef.current;
    if (element === null || marksKey === '') return undefined;
    return observeTargetMarks(element);
  }, [marksKey]);

  const statusRef = useCallback((element: unknown) => {
    if (element === null) return undefined;
    const strip = element as StatusStrip;
    const observed: unknown[] = [
      strip,
      strip.parentElement,
      ...strip.parentElement.firstElementChild.querySelectorAll(
        '.mtg-card__name,.mtg-card__type,.mtg-card__corner,.mtg-card__pt',
      ),
    ];
    const record: StatusRecord = { strip, observed, lastWidth: null, lastOverhang: null };
    statusRecords.set(strip, record);
    const observer = statusObserver();
    for (const target of observed) {
      if (target !== null && typeof target === 'object') {
        statusByTarget.set(target, strip);
      }
      observer?.observe(target);
    }
    scheduleStatusMeasure(strip);
    return () => {
      statusRecords.delete(strip);
      dirtyStatuses.delete(strip);
      for (const target of observed) {
        observer?.unobserve(target);
        if (target !== null && typeof target === 'object') {
          statusByTarget.delete(target);
        }
      }
      strip.parentElement.style.removeProperty('--status-width');
      strip.parentElement.style.removeProperty('--status-overhang');
    };
  }, []);
  const art = props.art ?? null;
  const onSelect = props.onSelect;
  const phonePlay = useContext(CardSlotPhonePlay);
  const inspectable = phonePlay && props.permanentKey !== undefined;
  const onActivate = inspectable ? undefined : props.onActivate;
  const onMenu = inspectable ? undefined : props.onMenu;
  const handlersRef = useRef({ onSelect, onActivate, onMenu });
  handlersRef.current = { onSelect, onActivate, onMenu };
  const stableSelect = useCallback((): void => {
    handlersRef.current.onSelect?.();
  }, []);
  const stableActivate = useCallback((): void => {
    handlersRef.current.onActivate?.();
  }, []);
  const stableMenu = useCallback((): void => {
    handlersRef.current.onMenu?.();
  }, []);
  const base = {
    card: props.card,
    size: props.face ?? ('board' as const),
    art,
    ...(phonePlay ? { phoneSlot: props.kind } : {}),
    inspectable,
    ...(props.stableFace === true ? { disabled: onSelect === undefined && !inspectable } : {}),
    selected: props.selected === true || props.picked === true,
    ...(props.footnote === undefined ? {} : { footnote: props.footnote }),
    ...(props.stats === undefined ? {} : { stats: props.stats }),
    ...(props.lore === undefined ? {} : { lore: props.lore }),
    ...(props.loyalty === undefined ? {} : { loyalty: props.loyalty }),
  };
  const face =
    onSelect === undefined
      ? base
      : {
          ...base,
          onSelect: stableSelect,
          ...(onActivate === undefined ? {} : { onActivate: stableActivate }),
          ...(onMenu === undefined ? {} : { onMenu: stableMenu }),
        };
  return createElement(
    'div',
    {
      className: 'mtg-slot',
      'data-slot': props.kind,
      ...(props.tapped === undefined ? {} : { 'data-tapped': props.tapped }),
      ...(props.permanentKey === undefined ? {} : { 'data-permanent-key': props.permanentKey }),
      ...(props.picker === undefined ? {} : { 'data-picking': true }),
      ...(props.pointed === true ? { 'data-pointed': true } : {}),
    },
    createElement(Card, face),
    props.face === 'art' || props.cues === undefined || props.cues.length === 0
      ? null
      : glanceCueStrip(props.cues, props.kind),
    props.picked === true
      ? createElement('span', { className: 'mtg-slot__picked', 'aria-hidden': true }, '✓')
      : null,
    /* A horizontal identity ribbon for a rotated card when narrow crowded rows
       fan over their lower edges. Hidden in every ordinary layout and hidden
       from assistive technology because Card already carries the full name. */
    props.tapped === true
      ? createElement('span', { className: 'mtg-slot__fan-name', 'aria-hidden': true }, props.card.name)
      : null,
    // After the face rather than before it, and that is load-bearing rather
    // than tidy: `../styles/board/slot.ts` anchors the badges to the card's own
    // art window, and an anchor is only an acceptable one for a positioned
    // element that comes after it in tree order (CSS Anchor Positioning §3.2).
    // Measured in chrome-headless-shell 151: with the row first, every
    // `position-anchor` declaration is dropped and the badges stay in the
    // slot's corner. It reads better too — a screen reader now hears the card
    // and then what has happened to it, rather than the other way round.
    props.marks === undefined
      ? null
      : createElement('span', { className: 'mtg-slot__marks', ref: marksRef }, props.marks),
    props.status === undefined
      ? null
      : createElement('span', { className: 'mtg-slot__status', ref: statusRef }, props.status),
    createElement(ZoomPanel, {
      card: props.card,
      art,
      ...(props.stats === undefined ? {} : { stats: props.stats }),
      ...(props.lore === undefined ? {} : { lore: props.lore }),
      ...(props.loyalty === undefined ? {} : { loyalty: props.loyalty }),
    }),
    props.picker ?? null,
    props.cover ?? null,
  );
}
