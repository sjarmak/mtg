/**
 * How draft card ratings are shown in the pack and rail, kept across reloads.
 *
 * Three modes:
 * - `'global'`: true 0–5 global format power ratings (17Lands / calibrated Limited ratings).
 * - `'recs'`: pool-adjusted draft pick recommendations alongside global strength.
 * - `'off'`: rating numbers hidden cleanly.
 *
 * Kept in `localStorage` via `../deck/local-store.ts`; a store that cannot
 * keep it falls back to `'global'` on the next reload rather than failing loud
 * over a preference. Legacy boolean values (`'on'`, `'off'`, `'true'`, `'false'`)
 * are migrated transparently on read.
 */
import { useCallback, useState } from 'react';
import { readStored, writeStored } from '../deck/local-store';
import type { PackSortMode } from './pack-order';

export const DRAFT_RATING_MODES = ['global', 'recs', 'off'] as const;
export type DraftRatingMode = (typeof DRAFT_RATING_MODES)[number];
export const DEFAULT_DRAFT_RATING_MODE: DraftRatingMode = 'global';

export const DRAFT_RATINGS_ENABLED_KEY = 'mtg.draft.ratings';
export const DRAFT_PACK_SORT_KEY = 'mtg.draft.packSort';

/**
 * Reads the persisted rating display mode, mapping legacy boolean/toggle values
 * (`'off'`/`'false'` -> `'off'`, `'on'`/`'true'` -> `'global'`) cleanly.
 * Anything unrecognized (including a throwing store) falls back to `'global'`.
 */
export function readDraftRatingMode(): DraftRatingMode {
  const stored = readStored(DRAFT_RATINGS_ENABLED_KEY);
  if (stored === null) return DEFAULT_DRAFT_RATING_MODE;
  const normalized = stored.trim().toLowerCase();
  if (normalized === 'off' || normalized === 'false') return 'off';
  if (normalized === 'recs') return 'recs';
  if (normalized === 'global' || normalized === 'on' || normalized === 'true') return 'global';
  return DEFAULT_DRAFT_RATING_MODE;
}

/** Records the rating display mode; false means the setting will not survive a reload. */
export function writeDraftRatingMode(mode: DraftRatingMode): boolean {
  return writeStored(DRAFT_RATINGS_ENABLED_KEY, mode);
}

/** Anything other than an explicit 'off' / 'false' reads as enabled. */
export function readDraftRatingsEnabled(): boolean {
  return readDraftRatingMode() !== 'off';
}

/** Legacy boolean writer; false writes `'off'`, true writes `'global'`. */
export function writeDraftRatingsEnabled(enabled: boolean): boolean {
  return writeDraftRatingMode(enabled ? 'global' : 'off');
}

export interface DraftRatingsSwitchHandle {
  readonly mode: DraftRatingMode;
  readonly enabled: boolean;
  setMode(mode: DraftRatingMode): void;
  setEnabled(enabled: boolean): void;
}

export function useDraftRatingsSwitch(): DraftRatingsSwitchHandle {
  const [mode, setState] = useState<DraftRatingMode>(readDraftRatingMode);
  const setMode = useCallback((next: DraftRatingMode): void => {
    writeDraftRatingMode(next);
    setState(next);
  }, []);
  const setEnabled = useCallback(
    (next: boolean): void => {
      setMode(next ? 'global' : 'off');
    },
    [setMode],
  );
  return { mode, enabled: mode !== 'off', setMode, setEnabled };
}

/** Reads the persisted pack sort mode, or `null` when none was stored. */
export function readDraftPackSort(): PackSortMode | null {
  const stored = readStored(DRAFT_PACK_SORT_KEY);
  if (stored === 'rarity' || stored === 'color' || stored === 'rating') return stored;
  return null;
}

export function writeDraftPackSort(mode: PackSortMode): boolean {
  return writeStored(DRAFT_PACK_SORT_KEY, mode);
}

export interface DraftPackSortHandle {
  readonly stored: PackSortMode | null;
  setSort(mode: PackSortMode): void;
}

export function useDraftPackSort(): DraftPackSortHandle {
  const [stored, setState] = useState<PackSortMode | null>(readDraftPackSort);
  const setSort = useCallback((mode: PackSortMode): void => {
    writeDraftPackSort(mode);
    setState(mode);
  }, []);
  return { stored, setSort };
}
