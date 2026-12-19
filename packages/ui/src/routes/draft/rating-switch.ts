/**
 * Whether a card's rating is drawn in the draft rail, kept across reloads.
 *
 * `mtg-1j00i.5`, the playtester's ask: "toggleable on and off ... so I can choose
 * between cards based on general power-level from play data". On is the
 * default here because a
 * rating already earned its place on screen the moment a presentation staged
 * one (`../draft/DraftPack.ts`'s `ratingOf` contract) — the switch exists to
 * let it be turned away, not to keep it hidden until asked for. The same
 * guarded store (`../deck/local-store.ts`); a store that cannot keep it draws on at the next reload rather than
 * failing loud over a preference.
 */
import { useCallback, useState } from 'react';
import { readStored, writeStored } from '../deck/local-store';
import type { PackSortMode } from './pack-order';

export const DRAFT_RATINGS_ENABLED_KEY = 'mtg.draft.ratings';
export const DRAFT_PACK_SORT_KEY = 'mtg.draft.packSort';

/** Anything other than an explicit 'off' reads as on, including a throwing store. */
export function readDraftRatingsEnabled(): boolean {
  return readStored(DRAFT_RATINGS_ENABLED_KEY) !== 'off';
}

/** Records the switch; false means the setting will not survive a reload. */
export function writeDraftRatingsEnabled(enabled: boolean): boolean {
  return writeStored(DRAFT_RATINGS_ENABLED_KEY, enabled ? 'on' : 'off');
}

export interface DraftRatingsSwitchHandle {
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
}

export function useDraftRatingsSwitch(): DraftRatingsSwitchHandle {
  const [enabled, setState] = useState<boolean>(readDraftRatingsEnabled);
  const setEnabled = useCallback((next: boolean): void => {
    writeDraftRatingsEnabled(next);
    setState(next);
  }, []);
  return { enabled, setEnabled };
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
