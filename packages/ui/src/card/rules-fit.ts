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

/** The smallest share of its starting size the type may reach. */
const FLOOR_SCALE = 0.5;

/** Bisection rounds; 2^-7 of the range is under a tenth of a pixel. */
const ROUNDS = 7;

interface FitElement {
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly clientWidth: number;
  readonly style: { fontSize: string };
  readonly setAttribute: (name: string, value: string) => void;
  readonly removeAttribute: (name: string) => void;
}

interface Observer {
  readonly observe: (target: unknown) => void;
  readonly unobserve: (target: unknown) => void;
}

interface Host {
  readonly ResizeObserver?: new (callback: (entries: readonly { target: unknown }[]) => void) => Observer;
  readonly getComputedStyle?: (element: unknown) => { readonly fontSize: string };
}

const overflows = (element: FitElement): boolean => element.scrollHeight > element.clientHeight + 0.5;

/** Sets `element` at the largest size at or under its sheet size that holds its text. */
function fit(element: FitElement, styleOf: NonNullable<Host['getComputedStyle']>): void {
  element.style.fontSize = '';
  element.removeAttribute('data-shrunk');
  if (element.clientHeight === 0 || !overflows(element)) return;
  const base = Number.parseFloat(styleOf(element).fontSize);
  if (!Number.isFinite(base) || base <= 0) return;
  let low = FLOOR_SCALE;
  let high = 1;
  for (let round = 0; round < ROUNDS; round += 1) {
    const middle = (low + high) / 2;
    element.style.fontSize = `${String(base * middle)}px`;
    if (overflows(element)) high = middle;
    else low = middle;
  }
  element.style.fontSize = `${String(base * low)}px`;
  element.setAttribute('data-shrunk', 'true');
}

/** The box each face was last fitted at, so a resize to the same box is free. */
const fittedAt = new WeakMap<object, string>();
/** Every box being watched, refitted once web fonts arrive and change the wrap. */
const watched = new Set<FitElement>();
let shared: Observer | null | undefined;

interface FontsHost {
  readonly document?: { readonly fonts?: { readonly ready?: Promise<unknown> } };
}

function observer(): Observer | null {
  if (shared !== undefined) return shared;
  const host = globalThis as Host;
  const Construct = host.ResizeObserver;
  const styleOf = host.getComputedStyle;
  if (Construct === undefined || styleOf === undefined) {
    shared = null;
    return shared;
  }
  shared = new Construct((entries) => {
    for (const { target } of entries) {
      const element = target as FitElement;
      const box = `${String(element.clientWidth)}x${String(element.clientHeight)}`;
      if (fittedAt.get(element) === box) continue;
      fittedAt.set(element, box);
      fit(element, styleOf);
    }
  });
  void (globalThis as FontsHost).document?.fonts?.ready?.then(() => {
    for (const element of watched) fit(element, styleOf);
  });
  return shared;
}

/**
 * A ref for a full face's rules box, stable for as long as `text` is: React
 * calls it again only when the text changes, so a face handed another card is
 * fitted again rather than kept at the old card's size, and a re-render does not
 * observe the box afresh.
 */
export function useRulesFit(text: string): (element: unknown) => (() => void) | undefined {
  return useCallback(
    (element: unknown) => {
      const watching = observer();
      if (element === null || watching === null) return undefined;
      const box = element as FitElement;
      fittedAt.delete(box);
      watched.add(box);
      watching.observe(box);
      return () => {
        watching.unobserve(box);
        watched.delete(box);
        fittedAt.delete(box);
      };
    },
    [text],
  );
}
