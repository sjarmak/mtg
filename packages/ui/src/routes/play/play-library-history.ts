/**
 * Lightweight preference storage for the most recent Play Library launch.
 *
 * Keeps "Play Again" (fresh seed, remembered decks/seats/mode/opponent)
 * completely distinct from "Resume" (unfinished checkpoint/session save) and
 * "Replay identical deal" (explicit seeded replay).
 */
import { formatJumpstartMashupLabel } from '../../lab/jumpstart';
import type { Opponent } from './availability';
import type { PlayLibraryEntry, PlayLibraryLaunchTarget, PlayLibraryMode } from './play-library-model';
import { formatQuickEmblemSummary } from './quick-emblems';

export const PLAY_LIBRARY_LAST_MATCHUP_KEY = 'mtg.playLibrary.lastMatchup.v1';

export interface PlayLibraryLastMatchup {
  readonly entryId: string;
  readonly title: string;
  readonly summary: string;
  readonly mode: PlayLibraryMode;
  readonly opponent: Opponent;
  readonly target: PlayLibraryLaunchTarget;
  readonly seed?: string;
  readonly updatedAt: number;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storage(): StorageLike | null {
  try {
    const candidate = (globalThis as { readonly localStorage?: unknown }).localStorage;
    if (
      typeof candidate === 'object' &&
      candidate !== null &&
      typeof (candidate as Partial<StorageLike>).getItem === 'function' &&
      typeof (candidate as Partial<StorageLike>).setItem === 'function' &&
      typeof (candidate as Partial<StorageLike>).removeItem === 'function'
    ) {
      return candidate as StorageLike;
    }
  } catch {
    return null;
  }
  return null;
}

let seedCounter = 0;

/** Generate a fresh deterministic-safe seed guaranteed to differ from `previous`. */
export function createFreshSeed(prefix: string, previous?: string): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    seedCounter += 1;
    const rand = Math.random().toString(36).slice(2, 8);
    const candidate = `${prefix}-${Date.now().toString(36)}-${String(seedCounter)}-${rand}`;
    if (candidate !== previous) return candidate;
  }
  seedCounter += 1;
  return `${prefix}-${String(seedCounter)}-${previous === undefined ? '1' : `${previous}-next`}`;
}

export function isSeededLaunchTarget(target: PlayLibraryLaunchTarget): boolean {
  return target.kind !== 'unavailable';
}

export function withLaunchSeed(
  target: PlayLibraryLaunchTarget,
  seed: string | undefined,
  replaySeed?: true,
): PlayLibraryLaunchTarget {
  if (target.kind === 'unavailable') return target;
  const clean: Record<string, unknown> = { ...target };
  delete clean.seed;
  delete clean.replaySeed;
  delete clean.newDraft;
  if (seed !== undefined) clean.seed = seed;
  if (replaySeed === true) clean.replaySeed = true;
  return clean as unknown as PlayLibraryLaunchTarget;
}

export function summarizeMatchupLaunch(
  entry: PlayLibraryEntry,
  target: PlayLibraryLaunchTarget,
  opponent: Opponent,
): string {
  const vsLabel = opponent === 'lan' ? 'LAN' : 'Bot';
  const emblemSummary =
    'quickEmblems' in target && target.quickEmblems !== undefined && target.quickEmblems.length > 0
      ? ` · ${formatQuickEmblemSummary(target.quickEmblems)}`
      : '';
  if (
    entry.contents.kind === 'decklist' &&
    (target.kind === 'historical-match' ||
      target.kind === 'learn-to-play' ||
      target.kind === 'native-constructed' ||
      target.kind === 'precon' ||
      target.kind === 'printed-commander' ||
      (target.kind === 'commander-1v1' && target.deckId !== undefined && target.opponentDeckId !== undefined))
  ) {
    const options = entry.contents.deckOptions ?? [];
    const yourName = options.find((deck) => deck.id === target.deckId)?.name ?? entry.contents.deckName;
    const theirName =
      options.find((deck) => deck.id === target.opponentDeckId)?.name ??
      entry.contents.opponentDeckName ??
      'Opponent';
    return `${yourName} vs ${theirName} · ${vsLabel}${emblemSummary}`;
  }
  if (target.kind === 'jumpstart') {
    return `${formatJumpstartMashupLabel(target.pack1Id, target.pack2Id)} · ${vsLabel}${emblemSummary}`;
  }
  return `${entry.mode} · ${vsLabel}${emblemSummary}`;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isValidOpponent(value: unknown): value is Opponent {
  return value === 'bot' || value === 'lan';
}

export function readLastMatchup(): PlayLibraryLastMatchup | null {
  const store = storage();
  if (store === null) return null;
  try {
    const raw = store.getItem(PLAY_LIBRARY_LAST_MATCHUP_KEY);
    if (raw === null || raw.length === 0) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isObjectRecord(parsed)) return null;
    if (
      typeof parsed.entryId !== 'string' ||
      typeof parsed.title !== 'string' ||
      typeof parsed.summary !== 'string' ||
      typeof parsed.mode !== 'string' ||
      !isValidOpponent(parsed.opponent) ||
      !isObjectRecord(parsed.target) ||
      typeof parsed.target.kind !== 'string' ||
      parsed.target.kind === 'unavailable' ||
      typeof parsed.updatedAt !== 'number'
    ) {
      return null;
    }
    return {
      entryId: parsed.entryId,
      title: parsed.title,
      summary: parsed.summary,
      mode: parsed.mode as PlayLibraryMode,
      opponent: parsed.opponent,
      target: parsed.target as unknown as PlayLibraryLaunchTarget,
      ...(typeof parsed.seed === 'string' && parsed.seed.length > 0 ? { seed: parsed.seed } : {}),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveLastMatchup(entry: PlayLibraryLastMatchup): boolean {
  const store = storage();
  if (store === null) return false;
  try {
    store.setItem(PLAY_LIBRARY_LAST_MATCHUP_KEY, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearLastMatchup(): void {
  const store = storage();
  if (store === null) return;
  try {
    store.removeItem(PLAY_LIBRARY_LAST_MATCHUP_KEY);
  } catch {
    // Ignore restricted storage cleanup failures.
  }
}
