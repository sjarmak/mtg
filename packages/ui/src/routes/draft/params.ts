/** Boundary validation for the URL-backed draft transcript. */
import {
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DEFAULT_PACKS_PER_SEAT,
  DRAFTMANCER_SIMPLE_BOT_POLICY,
} from '@mtg/draft-export';
import type { NativeDraftBotPolicy } from '@mtg/draft-export';

export const MAX_DRAFT_SEED_LENGTH = 128;
export const MAX_PICK_LOG_LENGTH = 16_384;
export const MAX_HUMAN_PICKS = DEFAULT_PACKS_PER_SEAT * 20;
export const MAX_CARD_ID_LENGTH = 128;
export const MAX_CHAOS_STEM_LENGTH = 64;

export const CHAOS_DRAFT_MODE = 'chaos';
export const SUPREME_DRAFT_MODE = 'supreme';
export type DraftMode = 'standard' | typeof CHAOS_DRAFT_MODE | typeof SUPREME_DRAFT_MODE;

export interface DraftRouteParams {
  readonly seed?: string;
  readonly picks?: string;
  /** Optional JSON array of 0-based pack indices matching `picks`, to distinguish duplicate copies (e.g. foil). */
  readonly pickIndices?: string;
  readonly bot?: string;
  /** `review` opens a finished draft's review instead of its builder (`./DraftReview.ts`). */
  readonly view?: string;
  /** Absent or empty is a standard 3-pack pod draft; `chaos` and `supreme` select quick-play modes. */
  readonly mode?: string;
  /** Comma-separated set stems for Chaos Draft Pack 1, Pack 2, Pack 3. */
  readonly packs?: string;
}

/** The `view` value that opens the review. */
export const REVIEW_VIEW = 'review';

export type DraftInputs =
  | {
      readonly ok: true;
      readonly seed: string;
      readonly picks: readonly string[];
      readonly pickIndices?: readonly (number | null)[];
      readonly botPolicy: NativeDraftBotPolicy;
      readonly mode?: typeof CHAOS_DRAFT_MODE | typeof SUPREME_DRAFT_MODE;
      readonly packs?: readonly [string, string, string];
    }
  | { readonly ok: false; readonly message: string };

export function encodePickLog(picks: readonly string[]): string {
  return JSON.stringify(picks);
}

export function encodePickIndices(indices: readonly (number | null)[]): string {
  return JSON.stringify(indices);
}

export function encodeChaosPacks(packs: readonly [string, string, string]): string {
  return packs.join(',');
}

function readMode(value: string | undefined): DraftMode | null {
  if (value === undefined || value.length === 0) return 'standard';
  if (value === CHAOS_DRAFT_MODE || value === SUPREME_DRAFT_MODE) return value;
  return null;
}

export function readChaosPacks(value: string | undefined): readonly [string, string, string] | string {
  if (value === undefined || value.length === 0) {
    return 'Chaos Draft requires three pack set selections.';
  }
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== DEFAULT_PACKS_PER_SEAT) {
    return `Chaos Draft expects ${String(DEFAULT_PACKS_PER_SEAT)} pack sets, got ${String(parts.length)}.`;
  }
  const [first, second, third] = parts;
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    parts.some((part) => part.length === 0 || part.length > MAX_CHAOS_STEM_LENGTH)
  ) {
    return 'Each Chaos Draft pack set must be a valid non-empty set identifier.';
  }
  return [first, second, third];
}

function readSeed(value: string | undefined, fallback: string): string | null {
  const seed = value ?? fallback;
  const control = [...seed].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
  if (seed.length === 0 || seed.length > MAX_DRAFT_SEED_LENGTH || control) {
    return null;
  }
  return seed;
}

function readPicks(value: string | undefined): readonly string[] | string {
  if (value === undefined || value.length === 0) return [];
  if (value.length > MAX_PICK_LOG_LENGTH) return 'The pick log is longer than 16 KiB.';
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return 'The pick log is not valid JSON.';
  }
  if (!Array.isArray(raw)) return 'The pick log must be a JSON array of card ids.';
  if (raw.length > MAX_HUMAN_PICKS) {
    return `The pick log has ${String(raw.length)} entries; at most ${String(MAX_HUMAN_PICKS)} are accepted.`;
  }
  const picks: string[] = [];
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.length > MAX_CARD_ID_LENGTH) {
      return `Pick ${String(index + 1)} must be a card id from 1 to ${String(MAX_CARD_ID_LENGTH)} characters.`;
    }
    picks.push(entry);
  }
  return picks;
}

function readPickIndices(value: string | undefined): readonly (number | null)[] | string | undefined {
  if (value === undefined || value.length === 0) return undefined;
  if (value.length > MAX_PICK_LOG_LENGTH) return 'The pick index log is longer than 16 KiB.';
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return 'The pick index log is not valid JSON.';
  }
  if (!Array.isArray(raw)) return 'The pick index log must be a JSON array.';
  if (raw.length > MAX_HUMAN_PICKS) {
    return `The pick index log has ${String(raw.length)} entries; at most ${String(MAX_HUMAN_PICKS)} are accepted.`;
  }
  const indices: (number | null)[] = [];
  for (const [at, entry] of raw.entries()) {
    if (entry === null) {
      indices.push(null);
      continue;
    }
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0 || entry > 100) {
      return `Pick index ${String(at + 1)} must be null or a non-negative integer.`;
    }
    indices.push(entry);
  }
  return indices;
}

function readBotPolicy(value: string | undefined): NativeDraftBotPolicy | null {
  if (value === undefined || value.length === 0) return DRAFTMANCER_SIMPLE_BOT_POLICY;
  if (value === DEFAULT_NATIVE_DRAFT_BOT_POLICY || value === DRAFTMANCER_SIMPLE_BOT_POLICY) {
    return value;
  }
  return null;
}

export function readDraftInputs(params: DraftRouteParams, fallbackSeed: string): DraftInputs {
  const seed = readSeed(params.seed, fallbackSeed);
  if (seed === null) {
    return {
      ok: false,
      message: `The seed must be 1 to ${String(MAX_DRAFT_SEED_LENGTH)} printable characters.`,
    };
  }
  const mode = readMode(params.mode);
  if (mode === null) {
    return { ok: false, message: 'The draft link names an unknown draft mode.' };
  }
  const botPolicy = readBotPolicy(params.bot);
  if (botPolicy === null) {
    return { ok: false, message: 'The draft link names an unknown bot policy.' };
  }
  const picks = readPicks(params.picks);
  if (typeof picks === 'string') return { ok: false, message: picks };
  const pickIndices = readPickIndices(params.pickIndices);
  if (typeof pickIndices === 'string') return { ok: false, message: pickIndices };
  const indexField = pickIndices === undefined ? {} : { pickIndices };
  if (mode === CHAOS_DRAFT_MODE) {
    const packs = readChaosPacks(params.packs);
    if (typeof packs === 'string') return { ok: false, message: packs };
    return { ok: true, seed, picks, ...indexField, botPolicy, mode, packs };
  }
  if (mode === SUPREME_DRAFT_MODE) {
    return { ok: true, seed, picks, ...indexField, botPolicy, mode };
  }
  return { ok: true, seed, picks, ...indexField, botPolicy };
}
