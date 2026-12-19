import {
  advance,
  objectRecord,
  objectTable,
  replaySession,
  STATE_SCHEMA_VERSION,
  stateFingerprint,
  STEPS,
} from '@mtg/kernel';
import type { AutoPassSettings, BeatSet, Choice, GameSession, GameSetup, PlayerId, Seat } from '@mtg/kernel';
import { z } from 'zod';
import {
  inspectStored,
  listStoredKeys,
  readStored,
  removeStored,
  storeAbsent,
  writeStored,
} from '../deck/local-store';

const CHECKPOINT_PREFIX = 'mtg.play.checkpoint.v1:';

type SessionSnapshot = Omit<GameSession, 'seats' | 'state'> & {
  readonly state: Omit<GameSession['state'], 'objects'> & {
    readonly objects: ReturnType<typeof objectRecord>;
  };
};

// The snapshot is private to this browser and this version of the kernel state.
// Keep the exact pending decision or beat: choices alone cannot recover a pause
// that happened while the bot was still moving, or distinguish it from Continue.
const playerId = z.union([z.literal(0), z.literal(1)]);
const turnCount = z.number().int().nonnegative();
const incarnation = z.looseObject({ oid: z.string(), incarnation: turnCount });
const header = z.object({
  schemaVersion: z.number().int().optional(),
  viewer: playerId,
  rolled: z.boolean(),
  strong: z.boolean(),
  autoPass: z.object({
    enabled: z.boolean(),
    passUnstopped: z.boolean(),
    yourTurn: z.array(z.enum(STEPS)),
    theirTurn: z.array(z.enum(STEPS)),
  }),
  watchBeats: z.array(z.enum(['attackers', 'blockers', 'damage', 'death', 'departure', 'stack'])),
  session: z.looseObject({
    state: z.looseObject({
      config: z.looseObject({ seed: z.string() }),
      objects: z.record(z.string(), z.unknown()),
    }),
    choices: z.array(z.unknown()),
  }),
});
const checkpoint = z.object({
  schemaVersion: z.literal(STATE_SCHEMA_VERSION),
  viewer: playerId,
  rolled: z.boolean(),
  strong: z.boolean(),
  autoPass: z.object({
    enabled: z.boolean(),
    passUnstopped: z.boolean(),
    yourTurn: z.array(z.enum(STEPS)),
    theirTurn: z.array(z.enum(STEPS)),
  }),
  watchBeats: z.array(z.enum(['attackers', 'blockers', 'damage', 'death', 'departure', 'stack'])),
  session: z.looseObject({
    state: z.looseObject({
      config: z.looseObject({ seed: z.string() }),
      objects: z.record(z.string(), z.object({ oid: z.string() }).loose()),
      players: z.tuple([z.object({ life: z.number() }).loose(), z.object({ life: z.number() }).loose()]),
      turn: z.looseObject({
        number: turnCount,
        active: playerId,
        step: z.enum(STEPS),
        priority: playerId.nullable(),
        passes: turnCount,
        landsPlayed: turnCount,
        lifeLostThisTurn: z.tuple([turnCount, turnCount]),
        playersDealtDamageThisTurn: z.array(playerId),
        damageSourcesThisTurn: z.array(incarnation),
        playersWhoCastSpellThisTurn: z.array(playerId),
        playersWhoAttackedWithCreatureThisTurn: z.array(playerId),
        battlefieldToGraveyardThisTurn: z.array(incarnation),
        awaiting: z.string().nullable(),
        awaitingPlayer: playerId.nullable(),
      }),
    }),
    events: z.array(z.unknown()),
    choices: z.array(z.unknown()),
    decisions: z.number().int().nonnegative(),
  }),
});

export interface LocalCheckpoint {
  readonly viewer: PlayerId;
  readonly rolled: boolean;
  readonly strong: boolean;
  readonly autoPass: AutoPassSettings;
  readonly watchBeats: BeatSet;
  readonly session: Omit<GameSession, 'seats'>;
}

export function localCheckpointKey(set: string, deck: string, against: string, seed: string): string {
  return `${CHECKPOINT_PREFIX}${JSON.stringify([set, deck, against, seed])}`;
}

/** The deal a saved game was played from, rebuilt from what the save says about its opponent. */
export type Rebuild = (saved: { readonly strong: boolean }) => {
  readonly setup: GameSetup;
  readonly seats: readonly [Seat, Seat];
};

export type Opened = { readonly saved: LocalCheckpoint | null } | { readonly refused: 'older' };

const OLDER: Opened = { refused: 'older' };

function settingsOf(autoPass: z.infer<typeof header>['autoPass']): AutoPassSettings {
  const { yourTurn, theirTurn, ...settings } = autoPass;
  return { ...settings, stops: { yourTurn: new Set(yourTurn), theirTurn: new Set(theirTurn) } };
}

/**
 * A save written under another state version is trusted only if replaying its seed and choices
 * under today's rules, settled the way a resume settles them, lands on the position it holds.
 */
function replayed(saved: z.infer<typeof header>, rebuild: Rebuild | undefined): Opened {
  if (rebuild === undefined) return OLDER;
  try {
    const { setup, seats } = rebuild(saved);
    const autoPass = settingsOf(saved.autoPass);
    const watchBeats = new Set(saved.watchBeats);
    const session = advance(replaySession(setup, seats, saved.session.choices as Choice[]), {
      autoPass,
      watchBeats,
    });
    const held = {
      ...saved.session.state,
      objects: objectTable(saved.session.state.objects as ReturnType<typeof objectRecord>),
    };
    if (stateFingerprint(session.state) !== stateFingerprint(held as unknown as GameSession['state']))
      return OLDER;
    const { seats: _seats, ...game } = session;
    return {
      saved: {
        viewer: saved.viewer,
        rolled: saved.rolled,
        strong: saved.strong,
        autoPass,
        watchBeats,
        session: game,
      },
    };
  } catch {
    return OLDER;
  }
}

export function openCheckpoint(key: string, seed: string, rebuild: Rebuild | undefined): Opened {
  const raw = readStored(key);
  if (raw === null) return { saved: null };
  try {
    const json: unknown = JSON.parse(raw);
    const head = header.parse(json);
    if (head.session.state.config.seed !== seed) return { saved: null };
    if (head.schemaVersion !== STATE_SCHEMA_VERSION) return replayed(head, rebuild);
    const saved = checkpoint.parse(json);
    // Use the original kernel payload after checking the envelope, so the
    // checkpoint does not strip optional fields introduced by game mechanics.
    const session = saved.session as unknown as SessionSnapshot;
    return {
      saved: {
        ...saved,
        autoPass: settingsOf(saved.autoPass),
        watchBeats: new Set(saved.watchBeats),
        session: { ...session, state: { ...session.state, objects: objectTable(session.state.objects) } },
      },
    };
  } catch {
    return OLDER;
  }
}

/** The save to resume, or null when there is none or it is not for this seed or cannot be reopened. */
export function readCheckpoint(key: string, seed: string, rebuild?: Rebuild): LocalCheckpoint | null {
  const opened = openCheckpoint(key, seed, rebuild);
  return 'saved' in opened ? opened.saved : null;
}

export type CheckpointRefusal = 'unreadable' | 'missing' | 'older';

export const OLDER_RULES_MESSAGE = 'This game was saved on older rules and cannot be reopened.';
export const START_OVER_LABEL = 'Start over';

/**
 * Why a table must not be dealt fresh over `key`, or null when it may be.
 * A store that throws is `unreadable`; a save that is corrupt or from rules that no longer replay it is `older`. A
 * reopening link with no save is `missing`. A fresh deal with nothing stored,
 * or on a page with no store at all, has nothing to protect.
 */
export function checkpointRefusal(
  key: string,
  seed: string,
  reopening: boolean,
  rebuild?: Rebuild,
): CheckpointRefusal | null {
  const raw = inspectStored(key);
  if (raw === undefined) {
    if (!storeAbsent()) return 'unreadable';
    return reopening ? 'missing' : null;
  }
  if (raw === null) return reopening ? 'missing' : null;
  return 'refused' in openCheckpoint(key, seed, rebuild) ? 'older' : null;
}

// Saves are kept per match so a saved link still reopens after another game is
// played. Only the most recent few stay, to bound what WKWebView's quota holds;
// an evicted match is refused on reopen, never restarted.
const RECENT_KEY = 'mtg.play.checkpoint.recent.v1';
const KEEP_CHECKPOINTS = 8;

/** Saved checkpoint keys that are still stored, newest first. */
export function storedRecentCheckpointKeys(): readonly string[] {
  return recentKeys().filter((key) => readStored(key) !== null);
}

function recentKeys(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(readStored(RECENT_KEY) ?? 'null');
    if (Array.isArray(parsed)) return parsed.filter((key): key is string => typeof key === 'string');
  } catch {
    // An unreadable list is rebuilt from the saves themselves below.
  }
  return listStoredKeys(CHECKPOINT_PREFIX);
}

function evictOlder(recent: readonly string[], keep: number): readonly string[] {
  const kept = recent.slice(0, keep);
  for (const key of listStoredKeys(CHECKPOINT_PREFIX)) {
    if (!kept.includes(key)) removeStored(key);
  }
  writeStored(RECENT_KEY, JSON.stringify(kept));
  return kept;
}

/**
 * Writes a small record, dropping the oldest saved checkpoints one at a time when the store is
 * full. A checkpoint is far larger than the record that names its match, so a full store must not
 * stop a new match from being recorded; an evicted match is refused on reopen, never restarted.
 */
export function writeEvicting(key: string, value: string): boolean {
  if (writeStored(key, value)) return true;
  let recent = recentKeys().filter((other) => readStored(other) !== null);
  while (recent.length > 0) {
    removeStored(recent[recent.length - 1]!);
    recent = recent.slice(0, -1);
    writeStored(RECENT_KEY, JSON.stringify(recent));
    if (writeStored(key, value)) return true;
  }
  return false;
}

/** Forgets one save so the same deal can be played again from the start. */
export function discardCheckpoint(key: string): void {
  removeStored(key);
}

export function saveCheckpoint(key: string, saved: LocalCheckpoint): boolean {
  const { stops, ...settings } = saved.autoPass;
  const { state, ...game } = saved.session;
  // The live session's agent functions are attached by the dealer, never saved.
  const serialized = JSON.stringify({
    ...saved,
    schemaVersion: STATE_SCHEMA_VERSION,
    autoPass: { ...settings, yourTurn: [...stops.yourTurn], theirTurn: [...stops.theirTurn] },
    watchBeats: [...saved.watchBeats],
    session: { ...game, state: { ...state, objects: objectRecord(state.objects) } },
  });
  let recent: readonly string[] = [key, ...recentKeys().filter((other) => other !== key)];
  recent = evictOlder(recent, KEEP_CHECKPOINTS);
  if (writeStored(key, serialized)) return true;
  // Quota is full: drop the oldest other saves one at a time until this one fits.
  removeStored(key);
  for (let keep = recent.length - 1; keep >= 1; keep -= 1) {
    recent = evictOlder(recent, keep);
    if (writeStored(key, serialized)) return true;
  }
  return writeStored(key, serialized);
}
