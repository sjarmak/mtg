/**
 * Undo and redo for a deck under construction.
 *
 * `issue 328`. A cut made by mistake used to be permanent unless the deck had
 * been saved, and then the only way back was to reopen the saved copy and lose
 * every other edit since. Every builder already holds its deck as an immutable
 * value, so a history needs no record of *operations*: it is the values
 * themselves, the ones before the present and the ones an undo has stepped back
 * over. Nothing here knows what a deck is.
 *
 * # Three ways the present can change, and only one of them is an edit
 *
 * - **An edit** is something the person did: add a card, cut one, move a basic,
 *   clear the deck, start from a written list. It goes on the history and drops
 *   whatever redo was waiting, because a redo after a different edit would
 *   replay a change onto a deck it was never made to.
 * - **A rewrite** is something the page did to every version at once: the
 *   Constructed pool widens when another staged set arrives, and the build is
 *   re-seated onto it (`./build.ts`'s `restage`). It changes the present *and*
 *   every step behind and ahead of it. Re-seating only the present would leave
 *   an undo that steps back onto the narrower pool, with nothing left to widen
 *   it again.
 * - **A restart** opens a different deck. It begins a new history rather than
 *   adding to the old one: undoing past an open would draw one deck under the
 *   name of another, and *Save changes* would then write it there.
 *
 * # An edit that changes no card is not recorded
 *
 * The test is the tally (`./deck-diff.ts`), not identity. Resuggesting a mana
 * base that already stood, or swapping one copy of a common for its twin from
 * the same pool, leaves the deck reading exactly as it did. An undo step that
 * changes nothing on screen is a press that seems broken.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { changesSentence, deckChanges, sameTally } from './deck-diff';
import type { DeckChange, Tally } from './deck-diff';

/**
 * How many steps back an undo can go.
 *
 * A bound so that a long session's history stays a fixed cost. A hundred is more
 * than anybody undoes by hand, and a step is one immutable value that mostly
 * shares its pool with its neighbors.
 */
export const HISTORY_DEPTH = 100;

export interface EditHistory<T> {
  /** Oldest first; the last entry is what an undo returns to. */
  readonly past: readonly T[];
  readonly present: T;
  /** Nearest first; the first entry is what a redo returns to. */
  readonly future: readonly T[];
}

export function startHistory<T>(present: T): EditHistory<T> {
  return { past: [], present, future: [] };
}

/** Records an edit, unless it changes no card. */
export function recordEdit<T>(history: EditHistory<T>, next: T, tally: (value: T) => Tally): EditHistory<T> {
  if (next === history.present || sameTally(tally(next), tally(history.present))) {
    return next === history.present ? history : { ...history, present: next };
  }
  const past = [...history.past, history.present].slice(-HISTORY_DEPTH);
  return { past, present: next, future: [] };
}

export function undoEdit<T>(history: EditHistory<T>): EditHistory<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
}

export function redoEdit<T>(history: EditHistory<T>): EditHistory<T> {
  const [next, ...future] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future };
}

/** Applies a change the page made, not the person, to every step at once. */
export function rewriteHistory<T>(history: EditHistory<T>, change: (value: T) => T): EditHistory<T> {
  const present = change(history.present);
  if (present === history.present) return history;
  return { past: history.past.map(change), present, future: history.future.map(change) };
}

/** What the undo and redo controls need, and nothing about the deck's shape. */
export interface EditHistoryControls {
  /** Null when there is nothing to undo. */
  readonly undo: (() => void) | null;
  readonly redo: (() => void) | null;
  /** What an undo would change, from the present to the step behind it. */
  readonly undoChanges: readonly DeckChange[];
  readonly redoChanges: readonly DeckChange[];
}

/** The verb and what it reverses, for a button's accessible name. */
export function undoName(controls: EditHistoryControls): string {
  return controls.undo === null ? 'Undo: nothing to undo' : `Undo ${changesSentence(controls.undoChanges)}`;
}

export function redoName(controls: EditHistoryControls): string {
  return controls.redo === null ? 'Redo: nothing to redo' : `Redo ${changesSentence(controls.redoChanges)}`;
}

type Update<T> = T | ((current: T) => T);

function applyUpdate<T>(update: Update<T>, current: T): T {
  return typeof update === 'function' ? (update as (current: T) => T)(current) : update;
}

export interface EditHistoryState<T> {
  readonly value: T;
  /** Takes the place of a `useState` setter for every change the person makes. */
  readonly edit: (update: Update<T>) => void;
  readonly rewrite: (change: (current: T) => T) => void;
  readonly restart: (value: T) => void;
  readonly controls: EditHistoryControls;
}

/**
 * A `useState` with a history behind it.
 *
 * `tally` should be a stable function (module scope or memoized), because it is
 * part of what the controls are computed from.
 */
export function useEditHistory<T>(initial: T | (() => T), tally: (value: T) => Tally): EditHistoryState<T> {
  const [history, setHistory] = useState<EditHistory<T>>(() =>
    startHistory(typeof initial === 'function' ? (initial as () => T)() : initial),
  );
  const edit = useCallback(
    (update: Update<T>): void => {
      setHistory((current) => recordEdit(current, applyUpdate(update, current.present), tally));
    },
    [tally],
  );
  const rewrite = useCallback((change: (current: T) => T): void => {
    setHistory((current) => rewriteHistory(current, change));
  }, []);
  const restart = useCallback((value: T): void => {
    setHistory(startHistory(value));
  }, []);
  const undo = useCallback((): void => {
    setHistory(undoEdit);
  }, []);
  const redo = useCallback((): void => {
    setHistory(redoEdit);
  }, []);
  const controls = useMemo<EditHistoryControls>(() => {
    const behind = history.past[history.past.length - 1];
    const ahead = history.future[0];
    const now = tally(history.present);
    return {
      undo: behind === undefined ? null : undo,
      redo: ahead === undefined ? null : redo,
      undoChanges: behind === undefined ? [] : deckChanges(now, tally(behind)),
      redoChanges: ahead === undefined ? [] : deckChanges(now, tally(ahead)),
    };
  }, [history, redo, tally, undo]);
  return { value: history.present, edit, rewrite, restart, controls };
}

/** The parts of a keyboard event the shortcuts read. */
interface KeyPress {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: unknown;
  preventDefault?: () => void;
}

interface KeyHost {
  addEventListener(type: 'keydown', handler: (event: KeyPress) => void): void;
  removeEventListener(type: 'keydown', handler: (event: KeyPress) => void): void;
}

function keyHost(): KeyHost | null {
  const document = (globalThis as { readonly document?: unknown }).document;
  if (typeof document !== 'object' || document === null) return null;
  const partial = document as Partial<KeyHost>;
  if (typeof partial.addEventListener !== 'function' || typeof partial.removeEventListener !== 'function') {
    return null;
  }
  return document as KeyHost;
}

/**
 * Whether the press belongs to a text field, which has an undo of its own.
 *
 * Ctrl+Z in the deck name box takes back the last letters typed. Taking back the
 * last card instead would be two different undos on one key, and the one a
 * person did not mean would be the one that happened.
 */
function inTextField(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const { tagName, isContentEditable } = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
  };
  if (isContentEditable === true) return true;
  return typeof tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName.toUpperCase());
}

/** Which way a press goes: Ctrl/Cmd+Z back, Ctrl/Cmd+Shift+Z or Ctrl+Y forward. */
export function historyKey(event: KeyPress): 'undo' | 'redo' | null {
  if (event.altKey === true || inTextField(event.target)) return null;
  const modified = event.ctrlKey === true || event.metaKey === true;
  if (!modified) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey === true ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey === true && event.shiftKey !== true) return 'redo';
  return null;
}

/** Binds the shortcuts for as long as the builder holding them is on screen. */
export function useHistoryKeys(controls: EditHistoryControls | undefined): void {
  const undo = controls?.undo ?? null;
  const redo = controls?.redo ?? null;
  const bound = controls !== undefined;
  useEffect((): (() => void) | undefined => {
    const host = keyHost();
    if (host === null || !bound) return undefined;
    const onKeyDown = (event: KeyPress): void => {
      const way = historyKey(event);
      if (way === null) return;
      // Taken even when there is nothing to undo, so the browser does not run
      // its own page-level undo in a place nobody is typing.
      event.preventDefault?.();
      (way === 'undo' ? undo : redo)?.();
    };
    host.addEventListener('keydown', onKeyDown);
    return (): void => {
      host.removeEventListener('keydown', onKeyDown);
    };
  }, [bound, redo, undo]);
}
