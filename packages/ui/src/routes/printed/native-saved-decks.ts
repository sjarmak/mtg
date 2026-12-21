import { z } from 'zod';
import { NativeConstructedSavedDeckSchema } from '../../lab/native-constructed';
import type { NativeConstructedDeckSelection } from '../../lab/native-constructed';
import { inspectStored, listStoredKeys, readStored, removeStored, writeStored } from '../deck/local-store';
import { localCheckpointKey, storedRecentCheckpointKeys, writeEvicting } from '../play/local-checkpoint';
import { listSavedGameRecords } from '../../replay/saved-games';

const shelfKey = (formatId: string): string => `mtg.${formatId}.saved-decks.v1`;
const matchKeyPrefix = (formatId: string): string => `mtg.${formatId}.match.v1:`;
const matchKey = (formatId: string, id: string): string => `${matchKeyPrefix(formatId)}${id}`;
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
  readonly seed?: string;
  readonly requested: readonly [string | null, string | null];
  readonly decks: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection];
}

type CheckpointActivity = 'unstarted' | 'in-progress' | 'finished';

function checkpointActivity(checkpointKey: string): CheckpointActivity {
  const raw = readStored(checkpointKey);
  if (raw === null) return 'unstarted';
  try {
    const parsed = JSON.parse(raw) as {
      readonly session?: {
        readonly choices?: unknown;
        readonly result?: unknown;
      };
    };
    const choices = parsed?.session?.choices;
    const result = parsed?.session?.result;
    if (result !== null && result !== undefined) return 'finished';
    if (!Array.isArray(choices) || choices.length === 0) return 'unstarted';
    return 'in-progress';
  } catch {
    return 'unstarted';
  }
}

function matchIdFromCheckpointKey(checkpointKey: string): string | null {
  try {
    const [set] = JSON.parse(checkpointKey.slice(checkpointKey.indexOf(':') + 1)) as [string];
    const [, id] = JSON.parse(set) as [string, unknown];
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/**
 * The saved matches of one format whose checkpoint is still stored and genuinely
 * in progress (at least 1 choice made and not finished), newest first.
 */
export function listNativeMatches(formatId: string, limit = 5): readonly NativeMatchEntry[] {
  const savedBySeed = new Map(listSavedGameRecords().map((record) => [record.seed, record]));
  const found: NativeMatchEntry[] = [];
  for (const key of storedRecentCheckpointKeys()) {
    const id = matchIdFromCheckpointKey(key);
    if (id === null || found.some((entry) => entry.id === id)) continue;
    const match = readNativeMatch(formatId, id);
    if (match === null) continue;
    const activity = checkpointActivity(key);
    if (activity !== 'in-progress') continue;
    const saved = savedBySeed.get(match.seed);
    if (
      saved !== undefined &&
      (saved.result !== null || saved.status === 'finished' || saved.choices.length === 0)
    ) {
      continue;
    }
    found.push({ id, seed: match.seed, requested: match.requested, decks: match.decks });
    if (found.length === limit) break;
  }
  return found;
}

/** Removes a saved native match record and its associated local checkpoints. */
export function clearNativeMatch(formatId: string, id: string): void {
  removeStored(matchKey(formatId, id));
  for (const key of storedRecentCheckpointKeys()) {
    if (matchIdFromCheckpointKey(key) === id) removeStored(key);
  }
}

/**
 * Removes all stacked native match records and associated checkpoints for one format,
 * returning the seeds of any cleared match records so caller caches/replays can sync.
 */
export function clearAllNativeMatches(formatId: string): readonly string[] {
  const prefix = matchKeyPrefix(formatId);
  const ids = new Set<string>();
  const seeds = new Set<string>();

  for (const storageKey of listStoredKeys(prefix)) {
    const id = storageKey.slice(prefix.length);
    const match = readNativeMatch(formatId, id);
    if (match !== null) seeds.add(match.seed);
    ids.add(id);
    removeStored(storageKey);
  }
  for (const ckKey of storedRecentCheckpointKeys()) {
    const id = matchIdFromCheckpointKey(ckKey);
    if (id === null) continue;
    if (ids.has(id)) {
      removeStored(ckKey);
      continue;
    }
    const match = readNativeMatch(formatId, id);
    if (match !== null) {
      seeds.add(match.seed);
      ids.add(id);
    }
  }
  for (const id of ids) {
    clearNativeMatch(formatId, id);
  }
  return [...seeds];
}
