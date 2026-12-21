import { useCallback } from 'react';

/**
 * The last word on a full face's rules text: the browser measures the box and
 * sets the type smaller until every line is inside it.
 *
 * `rulesFitStep` (`@mtg/card-geometry`) chooses a size by arithmetic over the
 * text, which is what lets jsdom, the printed face and the parity suite agree on
 * a step. It never sees the box it fills: the step is the same on a 214px draft
 * face, a 244px one, the gallery and the rail, while the box shrinks with the
 * face, and the box is `overflow-y: clip`. So a card the arithmetic read as
 * fitting lost its last line with no sign, on the draft pack, the gallery, the
 * rail and the viewer (mtg-lab issue 353, measured over every face of the two
 * generated sets and every committed printed catalog).
 *
 * MTGO's answer is that the whole card is always there, so this one is too: the
 * step stays the size a face starts from, and where the laid-out box still
 * overflows, an inline `font-size` sets it as large as fits. A face that already
 * fits is never touched, so nothing that reads well today moves. Inline because
 * a dozen surfaces set the box's size their own way (container units on the
 * rail, the draft pack's printed ladders, the zoom panel's reset), and the one
 * size every one of them yields to is the element's own.
 *
 * One observer for every face rather than one per face, because a gallery draws
 * hundreds. It reacts to the box changing size, which covers a window resize, a
 * rail dragged wider and a hidden zoom panel being shown. Where the environment
 * has no `ResizeObserver` (server rendering, every jsdom suite) nothing here
 * runs and the face is exactly the markup the ladder wrote.
 */

/** Bisection rounds; 2^-7 of the range is under a tenth of a pixel. */
const ROUNDS = 7;

interface FitElement {
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly style: {
    fontSize: string;
    setProperty: (name: string, value: string) => void;
  };
  readonly setAttribute: (name: string, value: string) => void;
  readonly removeAttribute: (name: string) => void;
}

interface RulesBox {
  readonly width: number;
  readonly height: number;
}

interface Observer {
  readonly observe: (target: unknown) => void;
  readonly unobserve: (target: unknown) => void;
}

interface Host {
  readonly ResizeObserver?: new (
    callback: (entries: readonly { target: unknown; contentRect: RulesBox }[]) => void,
  ) => Observer;
  readonly getComputedStyle?: (element: unknown) => {
    readonly fontSize: string;
    readonly lineHeight: string;
    readonly getPropertyValue: (name: string) => string;
  };
  readonly requestAnimationFrame?: (callback: () => void) => number;
}

const overflows = (element: FitElement): boolean => element.scrollHeight > element.clientHeight + 0.5;

interface MiniatureFitState {
  readonly lines: string;
  readonly visibility: string;
}

const miniatureState = new WeakMap<FitElement, MiniatureFitState>();

function fitMiniature(
  element: FitElement,
  styleOf: NonNullable<Host['getComputedStyle']>,
  box: RulesBox,
): (() => void) | null {
  const style = styleOf(element);
  const leading = Number.parseFloat(style.lineHeight);
  const budget = Number.parseInt(style.getPropertyValue('--rules-lines'), 10);
  const lines = Math.min(budget, Math.floor((box.height + 0.1) / leading));
  const nextLines = String(Math.max(1, lines));
  const nextVisibility = lines > 0 ? 'visible' : 'hidden';
  const previous = miniatureState.get(element);
  if (previous?.lines === nextLines && previous.visibility === nextVisibility) return null;
  miniatureState.set(element, { lines: nextLines, visibility: nextVisibility });
  return () => {
    element.style.setProperty('--visible-rules-lines', nextLines);
    element.style.setProperty('--rules-visibility', nextVisibility);
  };
}

function fitFullFaces(elements: readonly FitElement[], styleOf: NonNullable<Host['getComputedStyle']>): void {
  // Write every size before measuring any face. Opening a pool of full cards
  // otherwise forces WebKit to lay out the pool again for each card and round.
  for (const element of elements) {
    element.style.fontSize = '';
    element.removeAttribute('data-shrunk');
  }
  const shrinking = elements.flatMap((element) => {
    if (element.clientHeight === 0 || !overflows(element)) return [];
    const base = Number.parseFloat(styleOf(element).fontSize);
    return Number.isFinite(base) && base > 0 ? [{ element, base, low: 0, high: 1 }] : [];
  });
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const { element, base, low, high } of shrinking) {
      element.style.fontSize = `${String((base * (low + high)) / 2)}px`;
    }
    for (const trial of shrinking) {
      const middle = (trial.low + trial.high) / 2;
      if (overflows(trial.element)) trial.high = middle;
      else trial.low = middle;
    }
  }
  for (const { element, base, low } of shrinking) {
    element.style.fontSize = `${String(base * low)}px`;
    element.setAttribute('data-shrunk', 'true');
  }
}

/** Integer client measurements can miss a resize across a whole-line boundary. */
const fittedAt = new WeakMap<FitElement, RulesBox>();
/** Every box being watched, refitted once web fonts arrive and change the wrap. */
const watched = new Set<FitElement>();
/** Miniatures keep their readable type and fit whole lines, never partial glyphs. */
const miniatures = new WeakSet<FitElement>();
/** Coalesces ResizeObserver and font-arrival refits into one rAF layout pass. */
const pendingBoxes = new Map<FitElement, RulesBox>();
let pendingRaf: number | null = null;
let shared: Observer | null | undefined;
let sharedConstruct: Host['ResizeObserver'] | undefined;

interface FontsHost {
  readonly document?: { readonly fonts?: { readonly ready?: Promise<unknown> } };
}

function observer(): Observer | null {
  const host = globalThis as Host;
  const Construct = host.ResizeObserver;
  const styleOf = host.getComputedStyle;
  if (shared !== undefined && sharedConstruct === Construct) return shared;
  sharedConstruct = Construct;
  pendingBoxes.clear();
  pendingRaf = null;
  if (Construct === undefined || styleOf === undefined) {
    shared = null;
    return shared;
  }
  const fitBoxes = (boxes: Iterable<readonly [FitElement, RulesBox]>): void => {
    const updates: (() => void)[] = [];
    const full: FitElement[] = [];
    for (const [element, box] of boxes) {
      if (box.width === 0 || box.height === 0) continue;
      if (miniatures.has(element)) {
        const update = fitMiniature(element, styleOf, box);
        if (update !== null) updates.push(update);
      } else {
        full.push(element);
      }
    }
    if (full.length > 0) fitFullFaces(full, styleOf);
    for (const update of updates) update();
  };
  const flushPending = (): void => {
    pendingRaf = null;
    if (pendingBoxes.size === 0) return;
    const batch = [...pendingBoxes.entries()];
    pendingBoxes.clear();
    fitBoxes(batch);
  };
  const scheduleFlush = (): void => {
    if (pendingRaf !== null || pendingBoxes.size === 0) return;
    if (typeof host.requestAnimationFrame === 'function') {
      pendingRaf = host.requestAnimationFrame(flushPending);
    } else {
      flushPending();
    }
  };
  shared = new Construct((entries) => {
    for (const { target, contentRect } of entries) {
      const element = target as FitElement;
      const previous = fittedAt.get(element);
      if (previous?.width === contentRect.width && previous.height === contentRect.height) continue;
      fittedAt.set(element, contentRect);
      pendingBoxes.set(element, contentRect);
    }
    scheduleFlush();
  });
  void (globalThis as FontsHost).document?.fonts?.ready?.then(() => {
    for (const element of watched) {
      const box = fittedAt.get(element);
      if (box !== undefined) pendingBoxes.set(element, box);
    }
    scheduleFlush();
  });
  return shared;
}

/**
 * A ref for a rules box, stable for as long as `text` and `size` are: React
 * calls it again when either changes, so a face handed another card is
 * fitted again rather than kept at the old card's size, and a re-render does not
 * observe the box afresh.
 */
export function useRulesFit(
  text: string,
  size: 'full' | 'board',
): (element: unknown) => (() => void) | undefined {
  return useCallback(
    (element: unknown) => {
      const watching = observer();
      if (element === null || watching === null) return undefined;
      const box = element as FitElement;
      fittedAt.delete(box);
      if (size === 'board') miniatures.add(box);
      else miniatures.delete(box);
      watched.add(box);
      watching.observe(box);
      return () => {
        watching.unobserve(box);
        watched.delete(box);
        pendingBoxes.delete(box);
        miniatures.delete(box);
        fittedAt.delete(box);
        miniatureState.delete(box);
      };
    },
    [text, size],
  );
}
