/**
 * Which of your picks are main deck and which are sideboard, while you draft.
 *
 * Issue 343. MTGO's draft window keeps the cards you have taken for your main
 * deck under the pack and the rest in a sideboard, and a pick goes to the main
 * deck unless you send it elsewhere: "Double-clicking a card moves it directly
 * to your main deck", and an expired timer adds the reserved card "to your main
 * deck" (mtgo.com, getting-started-play-limited). So the default here is the
 * deck, and only the sideboard is written down.
 *
 * # A preference, not a pick
 *
 * Seed plus picks is the whole draft record (`./draft-session.ts`), and nothing
 * here joins it. The split is kept under its own key beside the session, it is
 * read by the builder as a starting point and by the pool as a view, and a
 * draft replayed without it is the same draft with every pick in the deck.
 *
 * # Position and card, so a stale entry names nothing
 *
 * An entry is a pick position and the key of the card taken there. Position,
 * because a pool can hold two copies of a common; the key, because the record
 * outlives whatever wrote it, and an entry whose position now holds a different
 * card is dropped rather than applied to a card nobody moved.
 */
import { useRef, useState } from 'react';
import { z } from 'zod';
import { readStored, writeStored } from '../deck/local-store';

export const PICK_SPLIT_VERSION = 1;

/** Where one draft's split is kept; the draft's own name follows the colon. */
export const PICK_SPLIT_KEY_PREFIX = 'mtg.draft.split:';

export type PickDestination = 'deck' | 'sideboard';

/** What a pick goes to when nobody chose otherwise, and what an expired clock picks into. */
export const DEFAULT_PICK_DESTINATION: PickDestination = 'deck';

export interface SideboardEntry {
  /** The pick's position in the pool, counting from 0. */
  readonly at: number;
  /** The card taken there, as the draft screen keys it. */
  readonly key: string;
}

const SplitSchema = z.object({
  version: z.literal(PICK_SPLIT_VERSION),
  sideboard: z.array(z.object({ at: z.number().int().min(0), key: z.string().min(1) })),
});

/** The stored sideboard for a draft, or null when this draft has no split on record. */
export function readPickSplit(draftKey: string): readonly SideboardEntry[] | null {
  const raw = readStored(`${PICK_SPLIT_KEY_PREFIX}${draftKey}`);
  if (raw === null || raw === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const read = SplitSchema.safeParse(parsed);
  return read.success ? read.data.sideboard : null;
}

/** False means the split is not kept and the builder will not start from it. */
export function writePickSplit(draftKey: string, sideboard: readonly SideboardEntry[]): boolean {
  return writeStored(
    `${PICK_SPLIT_KEY_PREFIX}${draftKey}`,
    JSON.stringify({ version: PICK_SPLIT_VERSION, sideboard }),
  );
}

/** The entries that still name the card at their position, as a set of positions. */
export function sideboardPositions(
  sideboard: readonly SideboardEntry[],
  keys: readonly string[],
): ReadonlySet<number> {
  return new Set(sideboard.filter((entry) => keys[entry.at] === entry.key).map((entry) => entry.at));
}

/** Puts the card at `at` in the deck or the sideboard, replacing whatever was recorded there. */
export function placePick(
  sideboard: readonly SideboardEntry[],
  entry: SideboardEntry,
  destination: PickDestination,
): readonly SideboardEntry[] {
  const rest = sideboard.filter((held) => held.at !== entry.at);
  return destination === 'sideboard' ? [...rest, entry].sort((a, b) => a.at - b.at) : rest;
}

/**
 * The positions the builder starts with in the deck: every pick the split did
 * not send to the sideboard. Null when the draft has no split on record, which
 * is a draft finished before this existed or a browser that kept nothing, and
 * the builder falls back to its own starting deck.
 */
export function mainDeckPositions(draftKey: string, keys: readonly string[]): readonly number[] | null {
  const sideboard = readPickSplit(draftKey);
  if (sideboard === null) return null;
  const side = sideboardPositions(sideboard, keys);
  return keys.map((_, at) => at).filter((at) => !side.has(at));
}

export interface PickSplitState {
  readonly sideboard: ReadonlySet<number>;
  readonly place: (entry: SideboardEntry, destination: PickDestination) => void;
}

/**
 * The split for the draft on screen, kept under `draftKey` as it changes.
 *
 * Every placement writes, a pick into the deck included, so a draft finished
 * after this change always has a record and its builder opens on the split
 * even when nothing was ever sideboarded. Held beside the key it was read for,
 * so a route that keeps the surface mounted across a New draft reads the new
 * draft's record rather than carrying the old one over. Without a key it lives
 * as long as the screen does, which is what a surface drawn outside a route (a
 * test rig) gets.
 */
export function usePickSplit(draftKey: string | undefined, keys: readonly string[]): PickSplitState {
  const read = (key: string | undefined): readonly SideboardEntry[] =>
    key === undefined ? [] : (readPickSplit(key) ?? []);
  const [held, setHeld] = useState(() => ({ key: draftKey, sideboard: read(draftKey) }));
  const latest = useRef(held);
  const sideboard = held.key === draftKey ? held.sideboard : read(draftKey);
  return {
    sideboard: sideboardPositions(sideboard, keys),
    place: (entry, destination): void => {
      const previous = latest.current.key === draftKey ? latest.current.sideboard : read(draftKey);
      const next = { key: draftKey, sideboard: placePick(previous, entry, destination) };
      latest.current = next;
      setHeld(next);
      if (draftKey !== undefined) writePickSplit(draftKey, next.sideboard);
    },
  };
}
