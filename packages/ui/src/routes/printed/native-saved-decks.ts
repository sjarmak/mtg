import { z } from 'zod';
import { NativeConstructedSavedDeckSchema } from '../../lab/native-constructed';
import type { NativeConstructedDeckSelection } from '../../lab/native-constructed';
import { inspectStored, writeStored } from '../deck/local-store';
import { localCheckpointKey, storedRecentCheckpointKeys, writeEvicting } from '../play/local-checkpoint';

const shelfKey = (formatId: string): string => `mtg.${formatId}.saved-decks.v1`;
const matchKey = (formatId: string, id: string): string => `mtg.${formatId}.match.v1:${id}`;
const shelf = z.array(
  z.strictObject({
    id: z.string().startsWith('saved/'),
    deck: NativeConstructedSavedDeckSchema,
  }),
);

export type NativeSavedDecks = z.infer<typeof shelf>;
export const NATIVE_MATCH_PARAM = 'nativeMatch';

const selection = z.union([z.string(), NativeConstructedSavedDeckSchema]);
const match = z.strictObject({
  seed: z.string(),
  requested: z.tuple([z.string().nullable(), z.string().nullable()]),
  decks: z.tuple([selection, selection]),
});

export function readNativeMatch(formatId: string, id: string): z.infer<typeof match> | null {
  const raw = inspectStored(matchKey(formatId, id));
  try {
    return typeof raw === 'string' ? match.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** A new match owns its ordered lists; subsequent shelf saves never touch them. */
export function saveNativeMatch(formatId: string, id: string, snapshot: z.input<typeof match>): boolean {
  const key = matchKey(formatId, id);
  return inspectStored(key) === null && writeEvicting(key, JSON.stringify(snapshot));
}

export const unreadableShelf = (formatId: string): string =>
  `Saved ${formatId.toUpperCase()} decks could not be read. No saved decks were changed.`;

export function readNativeSavedDecks(formatId: string): NativeSavedDecks | null {
  const raw = inspectStored(shelfKey(formatId));
  if (raw === undefined) return null;
  try {
    return raw === null ? [] : shelf.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveNativeDeck(formatId: string, entry: NativeSavedDecks[number]): NativeSavedDecks | string {
  const current = readNativeSavedDecks(formatId);
  if (current === null) return unreadableShelf(formatId);
  const next = current.some(({ id }) => id === entry.id)
    ? current.map((row) => (row.id === entry.id ? entry : row))
    : [...current, entry];
  return writeStored(shelfKey(formatId), JSON.stringify(next))
    ? next
    : 'This device could not save your deck.';
}

function nativeDeckCheckpointId(deck: NativeConstructedDeckSelection): string {
  // The dealer consumes slots in order. Names are labels and do not affect the deal.
  return typeof deck === 'string'
    ? deck
    : JSON.stringify([deck.formatId, deck.slots.map(({ cardId, count }) => [cardId, count])]);
}

export function nativeMatchCheckpointKey(
  source: string,
  id: string,
  decks: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection],
  seed: string,
): string {
  return localCheckpointKey(
    JSON.stringify([source, id]),
    nativeDeckCheckpointId(decks[0]),
    nativeDeckCheckpointId(decks[1]),
    seed,
  );
}

export interface NativeMatchEntry {
  readonly id: string;
  readonly requested: readonly [string | null, string | null];
  readonly decks: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection];
}

/** The saved matches of one format whose checkpoint is still stored, newest first. */
export function listNativeMatches(formatId: string, limit = 5): readonly NativeMatchEntry[] {
  const found: NativeMatchEntry[] = [];
  for (const key of storedRecentCheckpointKeys()) {
    try {
      const [set] = JSON.parse(key.slice(key.indexOf(':') + 1)) as [string];
      const [, id] = JSON.parse(set) as [string, unknown];
      if (typeof id !== 'string' || found.some((entry) => entry.id === id)) continue;
      const match = readNativeMatch(formatId, id);
      if (match !== null) found.push({ id, requested: match.requested, decks: match.decks });
    } catch {
      continue;
    }
    if (found.length === limit) break;
  }
  return found;
}
