/**
 * Local persistence and deterministic on-demand replay reconstruction for saved
 * and finished native-kernel games.
 *
 * Each record stores the compact deterministic inputs (`setup`, `seed`,
 * `choices`, `setCode`, `format`, `timestamp`, `result`) plus seat metadata so
 * the full `event-log` frames can be reconstructed offline on demand via the
 * native kernel without storing megabytes of serialized board snapshots.
 *
 * Lives under `src/replay/` (outside `src/routes/replay/`) so the replay viewer
 * route keeps its structural no-engine-import guarantee.
 */
import type { Card } from '@mtg/dsl';
import type { Choice, DeckList, GameResult, GameSetup, PlayerId, Seat } from '@mtg/kernel';
import { botSeat, humanSeat } from '@mtg/kernel';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import { z } from 'zod';
import { listStoredKeys, readStored, removeStored, writeStored } from '../routes/deck/local-store';
import { ActionSchema, ResultSchema } from '../routes/replay/log-schema';
import { readEventLog, type EventLog } from '../routes/replay/read-log';
import { recordChoices, writeEventLog, type RecordedGame } from './record-kernel';

export const SAVED_GAME_STORAGE_PREFIX = 'mtg.replay.saved.v1:';
export const SAVED_GAME_SCHEMA_VERSION = 1;
const MAX_STORED_SAVED_GAMES = 40;
const MAX_EPHEMERAL_SAVED_GAMES = 12;
const CHECKPOINT_PREFIX = 'mtg.play.checkpoint.v1:';
const CHECKPOINT_RECENT_KEY = 'mtg.play.checkpoint.recent.v1';

/** In-session fallback when localStorage quota is exhausted (e.g. WKWebView 5 MB cap). */
const ephemeralSavedGames = new Map<string, SavedGameRecord>();

function rememberEphemeralSavedGame(record: SavedGameRecord): void {
  ephemeralSavedGames.delete(record.id);
  ephemeralSavedGames.set(record.id, record);
  while (ephemeralSavedGames.size > MAX_EPHEMERAL_SAVED_GAMES) {
    const oldestKey = ephemeralSavedGames.keys().next().value;
    if (oldestKey === undefined) break;
    ephemeralSavedGames.delete(oldestKey);
  }
}

function evictOldestCheckpointsToFit(key: string, encoded: string): boolean {
  let recent: string[];
  try {
    const parsed: unknown = JSON.parse(readStored(CHECKPOINT_RECENT_KEY) ?? 'null');
    recent = Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [...listStoredKeys(CHECKPOINT_PREFIX)];
  } catch {
    recent = [...listStoredKeys(CHECKPOINT_PREFIX)];
  }
  while (recent.length > 0) {
    const oldest = recent.pop()!;
    removeStored(oldest);
    writeStored(CHECKPOINT_RECENT_KEY, JSON.stringify(recent));
    if (writeStored(key, encoded)) return true;
  }
  return false;
}

export const SAVED_GAME_FORMATS = [
  'constructed',
  'draft',
  'sealed',
  'commander',
  'momir',
  'battle-box',
  'jumpstart',
] as const;
export type SavedGameFormat = (typeof SAVED_GAME_FORMATS)[number];
export type SavedGameBotPolicy = 'greedy' | 'strong' | 'human';
export type SavedGameStatus = 'saved' | 'finished';

const PlayerIdSchema = z.union([z.literal(0), z.literal(1)]);
const ChoiceSchema = z.union([z.number().int().nonnegative(), ActionSchema]);

const StoredSavedGameSchema = z.object({
  schemaVersion: z.literal(SAVED_GAME_SCHEMA_VERSION),
  id: z.string().min(1),
  setup: z.looseObject({
    seed: z.string().min(1),
    decks: z.tuple([
      z.looseObject({ name: z.string(), cards: z.array(z.unknown()) }),
      z.looseObject({ name: z.string(), cards: z.array(z.unknown()) }),
    ]),
  }),
  seed: z.string().min(1),
  choices: z.array(ChoiceSchema),
  setCode: z.string().min(1).nullable(),
  format: z.enum(SAVED_GAME_FORMATS),
  timestamp: z.string().min(1),
  result: ResultSchema.nullable(),
  viewer: PlayerIdSchema,
  names: z.tuple([z.string().min(1), z.string().min(1)]),
  botPolicy: z.enum(['greedy', 'strong', 'human']),
  turns: z.number().int().nonnegative(),
  decisions: z.number().int().nonnegative(),
  status: z.enum(['saved', 'finished']),
  artById: z.record(z.string(), z.string()).optional(),
  backArtById: z.record(z.string(), z.string()).optional(),
});

export interface SavedGameRecord {
  readonly schemaVersion: typeof SAVED_GAME_SCHEMA_VERSION;
  readonly id: string;
  readonly setup: GameSetup;
  readonly seed: string;
  readonly choices: readonly Choice[];
  readonly setCode: string | null;
  readonly format: SavedGameFormat;
  readonly timestamp: string;
  readonly result: GameResult | null;
  readonly viewer: PlayerId;
  readonly names: readonly [string, string];
  readonly botPolicy: SavedGameBotPolicy;
  readonly turns: number;
  readonly decisions: number;
  readonly status: SavedGameStatus;
  readonly artById?: Readonly<Record<string, string>>;
  readonly backArtById?: Readonly<Record<string, string>>;
}

/** Lightweight summary handed to the Replay viewer route (no kernel types needed). */
export interface SavedReplaySummary {
  readonly id: string;
  readonly seed: string;
  readonly setCode: string | null;
  readonly format: SavedGameFormat;
  readonly timestamp: string;
  readonly status: SavedGameStatus;
  readonly seats: readonly [
    { readonly name: string; readonly deck: string },
    { readonly name: string; readonly deck: string },
  ];
  readonly turns: number;
  readonly decisions: number;
  readonly winner: 0 | 1 | null;
  readonly resultLabel: string;
}

export interface SavedGameFilter {
  readonly setCode?: string | null;
  readonly format?: SavedGameFormat | null;
}

const BASIC_NAMES = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes']);

/** Infers the primary set code from a game's decks when the caller did not supply one. */
export function inferSetCodeFromSetup(setup: GameSetup): string | null {
  let fallback: string | null = null;
  const counts = new Map<string, number>();
  for (const deck of setup.decks) {
    const all = deck.commander === undefined ? deck.cards : [deck.commander, ...deck.cards];
    for (const card of all) {
      const code = card.set?.code;
      if (typeof code !== 'string' || code.length === 0) continue;
      if (fallback === null) fallback = code;
      if (!BASIC_NAMES.has(card.name)) {
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    }
  }
  let bestCode: string | null = null;
  let bestCount = 0;
  for (const [code, count] of counts) {
    if (count > bestCount) {
      bestCode = code;
      bestCount = count;
    }
  }
  return bestCode ?? fallback;
}

/** Infers the game format from a game's setup when the caller did not supply one. */
export function inferFormatFromSetup(setup: GameSetup): SavedGameFormat {
  if (setup.momirPool !== undefined) return 'momir';
  if (setup.landStation !== undefined) return 'battle-box';
  if (setup.decks[0].commander !== undefined || setup.decks[1].commander !== undefined) return 'commander';
  if (setup.seed.startsWith('jumpstart')) return 'jumpstart';
  return 'constructed';
}

/** Stable identifier for a locally persisted native-kernel game. */
export function savedGameId(setCode: string | null, format: SavedGameFormat, seed: string): string {
  return `${setCode ?? 'unknown'}:${format}:${seed}`;
}

function storageKeyFor(id: string): string {
  return `${SAVED_GAME_STORAGE_PREFIX}${id}`;
}

function parseSavedGame(raw: string): SavedGameRecord | null {
  try {
    const parsed = StoredSavedGameSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    return parsed.data as unknown as SavedGameRecord;
  } catch {
    return null;
  }
}

function deckCards(deck: DeckList): readonly Card[] {
  return deck.commander === undefined ? deck.cards : [...deck.cards, deck.commander];
}

/** Rebuilds the exact deterministic seats for a saved game record. */
export function seatsForSavedGame(record: SavedGameRecord): readonly [Seat, Seat] {
  const [name0, name1] = record.names;
  if (record.botPolicy === 'human') {
    return [humanSeat(name0), humanSeat(name1)];
  }
  const viewer = record.viewer;
  const botIndex: PlayerId = viewer === 0 ? 1 : 0;
  const human = humanSeat(record.names[viewer]);
  const opponentName = record.names[botIndex];
  const agent =
    record.botPolicy === 'strong'
      ? strongBot(opponentName, {
          ownDeck: deckCards(record.setup.decks[botIndex]),
          opponentPool: deckCards(record.setup.decks[viewer]),
        })
      : greedyBot(opponentName);
  const bot = botSeat(agent);
  return viewer === 0 ? [human, bot] : [bot, human];
}

/**
 * Persists a compact deterministic game record locally.
 *
 * Updates in place when the same `id` already exists (e.g. an in-progress saved
 * game advancing or finishing). Evicts the oldest saved records if localStorage
 * quota is tight or the cap is exceeded.
 */
export function saveLocalGameRecord(record: SavedGameRecord): boolean {
  // Skip huge dynamic-pool setups (e.g. 5000-card Momir pools) only if they fail quota;
  // attempt to write normally first, evicting older entries on quota pressure.
  const key = storageKeyFor(record.id);
  const encoded = JSON.stringify(record);

  const existing = listSavedGameRecords();
  if (existing.length >= MAX_STORED_SAVED_GAMES && !existing.some((entry) => entry.id === record.id)) {
    const toDrop = existing.slice(MAX_STORED_SAVED_GAMES - 1);
    for (const stale of toDrop) removeStored(storageKeyFor(stale.id));
  }

  if (writeStored(key, encoded)) {
    ephemeralSavedGames.delete(record.id);
    return true;
  }

  // Quota eviction: drop oldest other saved games until it fits.
  const others = existing.filter((entry) => entry.id !== record.id).reverse();
  for (const oldest of others) {
    removeStored(storageKeyFor(oldest.id));
    if (writeStored(key, encoded)) {
      ephemeralSavedGames.delete(record.id);
      return true;
    }
  }

  // Retry without cached art URLs (ReplayViewer still resolves art from staged manifests).
  if (record.artById !== undefined) {
    const { artById: _dropped, ...withoutArt } = record;
    if (writeStored(key, JSON.stringify(withoutArt))) {
      ephemeralSavedGames.delete(record.id);
      return true;
    }
  }

  // Evict oldest play checkpoints if WKWebView quota is saturated by checkpoints.
  if (evictOldestCheckpointsToFit(key, encoded)) {
    ephemeralSavedGames.delete(record.id);
    return true;
  }
  if (record.artById !== undefined) {
    const { artById: _dropped, ...withoutArt } = record;
    if (evictOldestCheckpointsToFit(key, JSON.stringify(withoutArt))) {
      ephemeralSavedGames.delete(record.id);
      return true;
    }
  }

  rememberEphemeralSavedGame(record);
  return false;
}

/** Reads one locally persisted saved game record by id, or null if absent/corrupt. */
export function readSavedGameRecord(id: string): SavedGameRecord | null {
  const raw = readStored(storageKeyFor(id));
  if (raw !== null) {
    const parsed = parseSavedGame(raw);
    if (parsed !== null) return parsed;
  }
  return ephemeralSavedGames.get(id) ?? null;
}

/** Removes one locally persisted saved game record by id. */
export function deleteSavedGameRecord(id: string): void {
  removeStored(storageKeyFor(id));
  ephemeralSavedGames.delete(id);
}

/** Lists locally persisted saved & finished games, newest first, optionally filtered by set & format. */
export function listSavedGameRecords(filter?: SavedGameFilter): readonly SavedGameRecord[] {
  const keys = listStoredKeys(SAVED_GAME_STORAGE_PREFIX);
  const byId = new Map<string, SavedGameRecord>();
  const matchesFilter = (record: SavedGameRecord): boolean => {
    if (
      filter?.setCode !== undefined &&
      filter.setCode !== null &&
      filter.setCode !== '' &&
      record.setCode?.toUpperCase() !== filter.setCode.toUpperCase()
    ) {
      return false;
    }
    if (filter?.format !== undefined && filter.format !== null && record.format !== filter.format) {
      return false;
    }
    return true;
  };
  for (const key of keys) {
    const raw = readStored(key);
    if (raw === null) continue;
    const parsed = parseSavedGame(raw);
    if (parsed === null || !matchesFilter(parsed)) continue;
    byId.set(parsed.id, parsed);
  }
  for (const [id, record] of ephemeralSavedGames) {
    if (!byId.has(id) && matchesFilter(record)) {
      byId.set(id, record);
    }
  }
  const records = [...byId.values()];
  records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return records;
}

function summarizeResultLabel(record: SavedGameRecord): string {
  if (record.result === null) {
    return `In progress · turn ${String(record.turns)}`;
  }
  if (record.result.winner === null) {
    return `Draw · ${String(record.result.endedOnTurn)} turns`;
  }
  const winnerName = record.names[record.result.winner];
  return `${winnerName} won · ${String(record.result.endedOnTurn)} turns`;
}

/** Projects a stored game record into the lightweight summary the Replay viewer displays. */
export function summarizeSavedGame(record: SavedGameRecord): SavedReplaySummary {
  return {
    id: record.id,
    seed: record.seed,
    setCode: record.setCode,
    format: record.format,
    timestamp: record.timestamp,
    status: record.status,
    seats: [
      { name: record.names[0], deck: record.setup.decks[0].name },
      { name: record.names[1], deck: record.setup.decks[1].name },
    ],
    turns: record.turns,
    decisions: record.decisions,
    winner: record.result?.winner ?? null,
    resultLabel: summarizeResultLabel(record),
  };
}

/**
 * Reconstructs `event-log` records deterministically on demand via the native
 * kernel from a compact `SavedGameRecord`.
 */
export function reconstructSavedGameRecorded(record: SavedGameRecord): RecordedGame {
  const seats = seatsForSavedGame(record);
  return recordChoices({
    index: 0,
    setup: record.setup,
    seats,
    choices: record.choices,
    allowInProgress: record.result === null,
  });
}

/**
 * Reconstructs a full `EventLog` (with resolved snapshots per step) offline on
 * demand via the native kernel.
 */
export function reconstructSavedGameEventLog(record: SavedGameRecord): EventLog {
  const recorded = reconstructSavedGameRecorded(record);
  const prefix = record.status === 'saved' || record.result === null ? 'local-in-progress:' : 'local:';
  const source = `${prefix}${record.id}`;
  const jsonl = writeEventLog(source, [recorded]);
  return readEventLog(jsonl);
}

/**
 * Serializes a saved game (compact deterministic record + reconstructed
 * event-log frames) into a portable JSON export payload.
 */
export function exportSavedGameReplayJson(record: SavedGameRecord): string {
  const recorded = reconstructSavedGameRecorded(record);
  return JSON.stringify(
    {
      schema: 'mtg-ui/saved-replay-export/1',
      exportedAt: new Date().toISOString(),
      record: {
        id: record.id,
        seed: record.seed,
        setCode: record.setCode,
        format: record.format,
        timestamp: record.timestamp,
        status: record.status,
        viewer: record.viewer,
        names: record.names,
        botPolicy: record.botPolicy,
        choices: record.choices,
        result: record.result,
        setup: record.setup,
        ...(record.artById === undefined ? {} : { artById: record.artById }),
        ...(record.backArtById === undefined ? {} : { backArtById: record.backArtById }),
      },
      eventLog: {
        game: recorded.game,
        steps: recorded.steps,
      },
    },
    null,
    2,
  );
}

/** Serializes an already-loaded `EventLog` (e.g. a staged build-time replay) as JSON. */
export function exportEventLogJson(log: EventLog, gameIndex?: number): string {
  const selected = gameIndex === undefined ? log.games : log.games.filter((g) => g.index === gameIndex);
  return JSON.stringify(
    {
      schema: 'mtg-ui/event-log-export/1',
      exportedAt: new Date().toISOString(),
      source: log.source,
      games: selected.map((game) => ({
        index: game.index,
        seed: game.seed,
        startingPlayer: game.startingPlayer,
        maximumTurns: game.maximumTurns,
        seats: game.seats,
        result: game.result,
        steps: game.steps,
      })),
    },
    null,
    2,
  );
}
