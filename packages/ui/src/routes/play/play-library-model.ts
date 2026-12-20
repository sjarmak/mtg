/**
 * Play Library adapter model (`Play -> Browse`).
 *
 * Keeps the four lifecycle axes ("compiled", "qualified", "bundled", and
 * "playable on this device") distinct so no surface conflates staged files with
 * qualified native rules or shows a dead-end Play CTA.
 *
 * Designed as a clean internal adapter boundary so upstream catalog/collection
 * contracts can drop straight into `buildPlayLibraryCatalog` without touching UI
 * components.
 */
import type { Card } from '@mtg/dsl';
import type { PreconFile } from '@mtg/deckbuild';
import type { BattleBoxPresetId, CompiledBattleBox } from '../../lab/battle-box';
import type { CommanderTable } from '../../lab/commander-table';
import type { CompiledMomir, MomirVariant } from '../../lab/compiled-momir';
import type { PrintedFormatRow } from '../../lab/printed-format';
import type { StagedSetRow } from '../../lab/set-index';
import type { DraftSession } from '../draft/draft-session';
import type { NativeMatchEntry } from '../printed/native-saved-decks';
import type { PlayableDeck } from './playable-deck';
import type { SealedSession } from './sealed-session';

export const PLAY_LIBRARY_STYLES = [
  'All',
  'Aggro',
  'Control',
  'Midrange',
  'Combo',
  'Ramp',
  'Limited',
  'Vanguard',
  'Multiplayer',
] as const;
export type PlayLibraryStyleFilter = (typeof PLAY_LIBRARY_STYLES)[number];
export type PlayLibraryStyle = Exclude<PlayLibraryStyleFilter, 'All'>;

export const PLAY_LIBRARY_ERAS = [
  'All',
  '2011–2017 Classics',
  'Classic',
  'Recent & Upcoming',
  'Commander',
  'Quick Pickup',
] as const;
export type PlayLibraryEraFilter = (typeof PLAY_LIBRARY_ERAS)[number];
export type PlayLibraryEra = Exclude<PlayLibraryEraFilter, 'All'>;

export const PLAY_LIBRARY_MODES = [
  'All',
  'Constructed',
  'Draft',
  'Sealed',
  'Commander 1v1',
  'Quick Mode',
] as const;
export type PlayLibraryModeFilter = (typeof PLAY_LIBRARY_MODES)[number];
export type PlayLibraryMode = Exclude<PlayLibraryModeFilter, 'All'>;

export type PlayLibraryShelfKind = 'classic' | 'constructed' | 'limited' | 'commander' | 'quick';

export type PlayLibraryStatusKind =
  'playable' | 'compiled-unqualified' | 'qualified-not-bundled' | 'pod-pending' | 'tracked-preview';

export interface PlayLibraryStatus {
  /** Card rules compile in the native DSL kernel (or backed by a compiled pool). */
  readonly compiled: boolean;
  /** Format/deck passed parity and seeded journey qualification gates. */
  readonly qualified: boolean;
  /** Required assets are currently staged/bundled on this device. */
  readonly bundled: boolean;
  /** Ready to launch directly on this device without hitting a dead end. */
  readonly playable: boolean;
  readonly kind: PlayLibraryStatusKind;
  readonly pillLabel: string;
  readonly blockingReason?: string;
}

export interface PlayLibraryProvenance {
  readonly source: string;
  readonly date?: string;
  readonly rulesNote: string;
  readonly formatLabel: string;
}

export interface PlayLibraryDeckSlot {
  readonly name: string;
  readonly count: number;
  readonly category?: string;
}

export interface PlayLibraryDeckOption {
  readonly id: string;
  readonly name: string;
  readonly style?: PlayLibraryStyle;
  readonly colors?: readonly string[];
  readonly main?: readonly PlayLibraryDeckSlot[];
  readonly sideboard?: readonly PlayLibraryDeckSlot[];
}

export interface PlayLibraryBoosterSlot {
  readonly slot: string;
  readonly count: number;
  readonly note?: string;
}

export type PlayLibraryContents =
  | {
      readonly kind: 'decklist';
      readonly deckName: string;
      readonly main: readonly PlayLibraryDeckSlot[];
      readonly sideboard: readonly PlayLibraryDeckSlot[];
      readonly opponentDeckName?: string;
      readonly opponentMain?: readonly PlayLibraryDeckSlot[];
      readonly opponentSideboard?: readonly PlayLibraryDeckSlot[];
      readonly formatId?: string;
      readonly deckId?: string;
      readonly opponentDeckId?: string;
      readonly inventoryUrl?: string;
      readonly deckOptions?: readonly PlayLibraryDeckOption[];
    }
  | {
      readonly kind: 'booster';
      readonly packCount: number;
      readonly cardsPerPack: number;
      readonly slots: readonly PlayLibraryBoosterSlot[];
      readonly notes?: string;
    }
  | {
      readonly kind: 'pool';
      readonly summary: string;
      readonly breakdown: readonly { readonly label: string; readonly count: number }[];
      readonly sampleCards?: readonly string[];
    };

export type PlayLibraryLaunchTarget =
  | {
      readonly kind: 'native-constructed';
      readonly formatId: string;
      readonly sourceStem: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'precon';
      readonly sourceStem: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'draft';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'chaos-draft';
      readonly packs: readonly [string, string, string];
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'supreme-draft';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'sealed';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'pack-wars';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'commander-1v1';
      readonly commanderId: string;
      readonly altCommanderIds?: readonly string[];
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'printed-commander';
      readonly sourceStem: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'momir';
      readonly variant: MomirVariant;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'battle-box';
      readonly presetId: BattleBoxPresetId;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | { readonly kind: 'cube-draft'; readonly seed?: string; readonly replaySeed?: true }
  | { readonly kind: 'unavailable'; readonly reason: string };

export interface PlayLibraryResume {
  readonly label: string;
  readonly detail?: string;
  readonly target:
    | {
        readonly kind: 'native-match';
        readonly formatId: string;
        readonly sourceStem: string;
        readonly matchId: string;
        readonly deckId: string;
        readonly opponentDeckId: string;
      }
    | { readonly kind: 'draft-session'; readonly sourceStem: string }
    | { readonly kind: 'sealed-session'; readonly sourceStem: string };
}

export interface PlayLibraryEntry {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly eventLabel?: string;
  readonly blurb: string;
  readonly featuredClassic: boolean;
  readonly shelf: PlayLibraryShelfKind;
  readonly styles: readonly PlayLibraryStyle[];
  readonly era: PlayLibraryEra;
  readonly mode: PlayLibraryMode;
  readonly formatCode?: string;
  readonly colors: readonly string[];
  readonly engine: 'kernel' | 'forge';
  readonly lanSupported: boolean;
  readonly lanReason?: string;
  readonly status: PlayLibraryStatus;
  readonly provenance: PlayLibraryProvenance;
  readonly contents: PlayLibraryContents;
  readonly resume?: PlayLibraryResume;
  readonly launch: PlayLibraryLaunchTarget;
}

export interface PlayLibraryFilters {
  readonly style: PlayLibraryStyleFilter;
  readonly era: PlayLibraryEraFilter;
  readonly mode: PlayLibraryModeFilter;
  readonly showTracked: boolean;
  readonly query: string;
}

export const DEFAULT_PLAY_LIBRARY_FILTERS: PlayLibraryFilters = {
  style: 'All',
  era: 'All',
  mode: 'All',
  showTracked: false,
  query: '',
};

export interface PlayLibraryDeviceSnapshot {
  readonly stagedSets: readonly StagedSetRow[];
  readonly printedFormats: readonly PrintedFormatRow[];
  readonly compiledMomir: CompiledMomir | null;
  readonly compiledBattleBox: CompiledBattleBox | null;
  readonly commanderTable: CommanderTable | null;
  readonly hasLegacyCube: boolean;
  readonly nativeOnly: boolean;
  readonly lanAvailable: boolean;
  readonly qualifiedConstructedFormats: ReadonlySet<string>;
  readonly fallbackCards?: readonly Card[];
  readonly fallbackSetReady?: boolean;
  readonly fallbackSetName?: string | null;
  readonly fallbackSetCode?: string | null;
  readonly fallbackPrecons?: PreconFile | null;
  readonly builtDecks?: readonly PlayableDeck[];
  readonly draftSession?: DraftSession | null;
  readonly sealedSession?: SealedSession | null;
  readonly nativeMatches?: (formatId: string) => readonly NativeMatchEntry[];
  readonly chaosStems?: readonly string[];
}

export function matchesPlayLibraryFilters(entry: PlayLibraryEntry, filters: PlayLibraryFilters): boolean {
  if (!filters.showTracked && !entry.status.playable) return false;
  if (filters.style !== 'All' && !entry.styles.includes(filters.style)) return false;
  if (filters.era !== 'All' && entry.era !== filters.era) return false;
  if (filters.mode !== 'All' && entry.mode !== filters.mode) return false;
  const q = filters.query.trim().toLocaleLowerCase();
  if (q.length > 0) {
    const haystack = [
      entry.title,
      entry.subtitle,
      entry.blurb,
      entry.formatCode ?? '',
      entry.provenance.source,
      entry.provenance.formatLabel,
      ...entry.styles,
    ]
      .join(' ')
      .toLocaleLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function cardSlotsFromDslCards(cards: readonly Card[]): readonly PlayLibraryDeckSlot[] {
  const grouped = new Map<string, { name: string; count: number; category: string }>();
  for (const card of cards) {
    const existing = grouped.get(card.name);
    if (existing !== undefined) {
      existing.count += 1;
    } else {
      grouped.set(card.name, {
        name: card.name,
        count: 1,
        category: card.kind.charAt(0).toUpperCase() + card.kind.slice(1),
      });
    }
  }
  return [...grouped.values()];
}
