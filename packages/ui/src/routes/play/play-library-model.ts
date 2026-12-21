/**
 * Play Library adapter model (`Play -> Browse`).
 *
 * Keeps the four lifecycle axes ("compiled", "qualified", "bundled", and
 * "playable on this device") distinct so no surface conflates staged files with
 * qualified native rules or shows a dead-end Play CTA.
 *
 * Separates real formats cleanly — Standard (Historical), Modern Classics,
 * Set Theme Decks, Commander, Limited, and Quick Modes — plus era filters so
 * authentic Tournament Classics lead the Play Library ahead of set theme decks.
 */
import type { Card } from '@mtg/dsl';
import type { QuickFormatEmblem } from '@mtg/kernel';
import type { PreconFile } from '@mtg/deckbuild';
import type { BattleBoxPresetId, CompiledBattleBox } from '../../lab/battle-box';
import type { CommanderTable } from '../../lab/commander-table';
import type { CompiledMomir, MomirVariant } from '../../lab/compiled-momir';
import type {
  CubeArchetypeOverview,
  CubeExpectedBuild,
  CubeOrigin,
  CubePowerLevel,
} from '../../lab/cube-specs';
import type { CompiledHistoricalDecks } from '../../lab/historical-decks';
import type { PrintedFormatRow } from '../../lab/printed-format';
import type { StagedSetRow } from '../../lab/set-index';
import type { SavedGameRecord } from '../../replay/saved-games';
import { readStored, removeStored, writeStored } from '../deck/local-store';
import type { DraftSession } from '../draft/draft-session';
import type { NativeMatchEntry } from '../printed/native-saved-decks';
import type { PlayableDeck } from './playable-deck';
import type { SealedSession } from './sealed-session';

export const DRAFT_SESSION_SOURCE_KEY = 'mtg.draft.session.source';
export const SEALED_SESSION_SOURCE_KEY = 'mtg.play.sealed.source';

export interface SessionSourceMeta {
  readonly sourceStem: string;
  readonly setCode?: string;
  readonly setName?: string;
}

function readSessionSource(key: string): SessionSourceMeta | null {
  const raw = readStored(key);
  if (raw === null || raw.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj['sourceStem'] !== 'string') return null;
    const setCode =
      typeof obj['setCode'] === 'string' && obj['setCode'].length > 0 ? obj['setCode'] : undefined;
    const setName =
      typeof obj['setName'] === 'string' && obj['setName'].length > 0 ? obj['setName'] : undefined;
    return {
      sourceStem: obj['sourceStem'],
      ...(setCode === undefined ? {} : { setCode }),
      ...(setName === undefined ? {} : { setName }),
    };
  } catch {
    return null;
  }
}

function writeSessionSource(key: string, meta: SessionSourceMeta): boolean {
  return writeStored(key, JSON.stringify(meta));
}

export function readDraftSessionSource(): SessionSourceMeta | null {
  return readSessionSource(DRAFT_SESSION_SOURCE_KEY);
}

export function writeDraftSessionSource(meta: SessionSourceMeta): boolean {
  return writeSessionSource(DRAFT_SESSION_SOURCE_KEY, meta);
}

export function clearDraftSessionSource(): void {
  removeStored(DRAFT_SESSION_SOURCE_KEY);
}

export function readSealedSessionSource(): SessionSourceMeta | null {
  return readSessionSource(SEALED_SESSION_SOURCE_KEY);
}

export function writeSealedSessionSource(meta: SessionSourceMeta): boolean {
  return writeSessionSource(SEALED_SESSION_SOURCE_KEY, meta);
}

export function clearSealedSessionSource(): void {
  removeStored(SEALED_SESSION_SOURCE_KEY);
}

/** Infers a staged set stem from card ids (e.g. `ktk-001` -> `ktk`) when explicit source metadata is absent. */
export function inferStemFromCardIds(
  cardIds: readonly string[],
  stagedSets: readonly { readonly stem: string; readonly code?: string | null }[],
  knownStems: readonly string[] = [],
): string | null {
  const sample = cardIds[0]?.trim().toLowerCase();
  if (sample === undefined || sample.length === 0) return null;
  const matchesPrefix = (token: string): boolean => {
    const lower = token.trim().toLowerCase();
    if (lower.length === 0) return false;
    return (
      sample.startsWith(`${lower}-`) ||
      sample.startsWith(`${lower}_`) ||
      sample.startsWith(`${lower}:`) ||
      sample.startsWith(`${lower}/`)
    );
  };
  for (const row of stagedSets) {
    if (matchesPrefix(row.stem) || (row.code !== undefined && row.code !== null && matchesPrefix(row.code))) {
      return row.stem;
    }
  }
  for (const stem of knownStems) {
    if (matchesPrefix(stem)) return stem;
  }
  return null;
}

export const PLAY_LIBRARY_FORMATS = [
  'All',
  'Learn to Play',
  'Standard (Historical)',
  'Modern Classics',
  'Set Theme Decks',
  'Commander',
  'Limited',
  'Quick Modes',
] as const;
export type PlayLibraryFormatFilter = (typeof PLAY_LIBRARY_FORMATS)[number];
export type PlayLibraryFormat = Exclude<PlayLibraryFormatFilter, 'All'>;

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
  '2011 Caw-Blade',
  '2013 ISD–RTR',
  '2014 THS–KTK',
  'Modern 2012–2016',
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

export type PlayLibraryShelfKind =
  | 'learn-to-play'
  | 'classic'
  | 'standard-historical'
  | 'modern-classics'
  | 'set-theme'
  | 'limited'
  | 'commander'
  | 'quick';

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

export type PlayLibraryProvenanceKind = 'documented-pairing' | 'app-curated';

export interface PlayLibraryProvenance {
  readonly source: string;
  readonly sourceUrl?: string;
  readonly event?: string;
  readonly player?: string;
  readonly placement?: string;
  readonly date?: string;
  readonly rulesNote: string;
  readonly formatLabel: string;
  readonly pairingKind?: PlayLibraryProvenanceKind;
  readonly pairingBadge?: string;
}

export interface PlayLibraryDeckSlot {
  readonly name: string;
  readonly count: number;
  readonly category?: string;
}

export interface PlayLibraryMissingCardSummary {
  readonly name: string;
  readonly count: number;
  readonly zone?: 'mainboard' | 'sideboard';
  readonly decksBlocked?: number;
  readonly reason: 'uncompiled' | 'absent-from-catalog';
  readonly blockers?: readonly string[];
}

export interface PlayLibraryMissingSummary {
  readonly completeDecks: number;
  readonly totalDecks: number;
  readonly topMissingCards: readonly PlayLibraryMissingCardSummary[];
}

export interface PlayLibraryDeckOption {
  readonly id: string;
  readonly name: string;
  readonly archetype?: string;
  readonly player?: string;
  readonly placement?: string;
  readonly eventDate?: string;
  readonly sourceUrl?: string;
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
      readonly commanderTableUrl?: string;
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
      readonly kind: 'historical-match';
      readonly cohortId: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly tourId?: string;
      readonly tourMatchId?: string;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'native-constructed';
      readonly formatId: string;
      readonly sourceStem: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'precon';
      readonly sourceStem: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'draft';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly newDraft?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'chaos-draft';
      readonly packs: readonly [string, string, string];
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'supreme-draft';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'sealed';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'pack-wars';
      readonly sourceStem: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'commander-1v1';
      readonly sourceStem?: string;
      readonly commanderId?: string;
      readonly altCommanderIds?: readonly string[];
      readonly deckId?: string;
      readonly opponentDeckId?: string;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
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
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'battle-box';
      readonly presetId: BattleBoxPresetId;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'jumpstart';
      readonly pack1Id: string;
      readonly pack2Id: string;
      readonly botPack1Id?: string;
      readonly botPack2Id?: string;
      readonly randomize?: boolean;
      readonly seed?: string;
      readonly replaySeed?: true;
      readonly quickEmblems?: readonly QuickFormatEmblem[];
    }
  | {
      readonly kind: 'learn-to-play';
      readonly levelId: string;
      readonly deckId: string;
      readonly opponentDeckId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'cube-draft';
      readonly cubeId?: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | {
      readonly kind: 'native-cube-draft';
      readonly cubeId: string;
      readonly seed?: string;
      readonly replaySeed?: true;
    }
  | { readonly kind: 'unavailable'; readonly reason: string };

/** Virtual `#/cards?set=pool:...` stem for a format-pool launch target, or `null`. */
export function formatPoolStemForLaunch(launch: PlayLibraryLaunchTarget): string | null {
  if (launch.kind === 'momir') return `pool:${launch.variant}`;
  if (launch.kind === 'battle-box') return `pool:battle-box:${launch.presetId}`;
  if (launch.kind === 'cube-draft' || launch.kind === 'native-cube-draft') {
    return `pool:cube:${launch.cubeId ?? 'legacy-cube-2021-08'}`;
  }
  return null;
}

/** Virtual `#/cards?set=pool:...` stem for a Play Library entry (including inspectable cubes). */
export function explorePoolStemForEntry(
  entry: Pick<PlayLibraryEntry, 'status' | 'launch' | 'cubeMeta'>,
): string | null {
  if (entry.cubeMeta?.explorable === true) return `pool:cube:${entry.cubeMeta.cubeId}`;
  return entry.status.playable ? formatPoolStemForLaunch(entry.launch) : null;
}

export interface PlayLibraryResume {
  readonly label: string;
  readonly detail?: string;
  readonly eyebrow?: string;
  readonly actionLabel?: string;
  readonly completed?: boolean;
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
    | { readonly kind: 'sealed-session'; readonly sourceStem: string }
    | { readonly kind: 'saved-game'; readonly recordId: string };
}

export interface PlayLibraryLearnToPlayGuide {
  readonly level: number;
  readonly whatYoullLearn: readonly string[];
  readonly howToWin: string;
}

export interface PlayLibraryCubeMeta {
  readonly cubeId: string;
  readonly powerLevel: CubePowerLevel;
  readonly origin: CubeOrigin;
  readonly setsIncluded: readonly string[];
  readonly explorable: boolean;
  readonly expectedBuild: CubeExpectedBuild;
  readonly archetypes: readonly CubeArchetypeOverview[];
}

export interface PlayLibraryEntry {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly eventLabel?: string;
  readonly blurb: string;
  readonly featuredClassic: boolean;
  readonly shelf: PlayLibraryShelfKind;
  readonly format: PlayLibraryFormat;
  readonly styles: readonly PlayLibraryStyle[];
  readonly era: PlayLibraryEra;
  readonly eraTags?: readonly PlayLibraryEra[];
  readonly classicEraGroup?: string;
  readonly legalSets?: readonly string[];
  readonly year?: number;
  readonly tournamentName?: string;
  /** Lower rank = higher priority (Top 5 Favorite Sets first, then Favorite Core Sets, then indexed sets). */
  readonly popularityRank?: number;
  readonly searchTerms?: readonly string[];
  readonly mode: PlayLibraryMode;
  readonly formatCode?: string;
  readonly colors: readonly string[];
  readonly engine: 'kernel' | 'forge';
  readonly lanSupported: boolean;
  readonly lanReason?: string;
  readonly status: PlayLibraryStatus;
  readonly provenance: PlayLibraryProvenance;
  readonly missingSummary?: PlayLibraryMissingSummary;
  readonly learnToPlay?: PlayLibraryLearnToPlayGuide;
  readonly cubeMeta?: PlayLibraryCubeMeta;
  readonly contents: PlayLibraryContents;
  readonly resume?: PlayLibraryResume;
  readonly launch: PlayLibraryLaunchTarget;
}

export interface PlayLibraryFilters {
  readonly format: PlayLibraryFormatFilter;
  readonly style: PlayLibraryStyleFilter;
  readonly era: PlayLibraryEraFilter;
  readonly mode: PlayLibraryModeFilter;
  readonly showTracked: boolean;
  readonly query: string;
}

export const DEFAULT_PLAY_LIBRARY_FILTERS: PlayLibraryFilters = {
  format: 'All',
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
  readonly compiledHistoricalDecks?: CompiledHistoricalDecks | null;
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
  readonly draftSessionSource?: SessionSourceMeta | null;
  readonly sealedSession?: SealedSession | null;
  readonly sealedSessionSource?: SessionSourceMeta | null;
  readonly nativeMatches?: (formatId: string) => readonly NativeMatchEntry[];
  readonly savedGames?: readonly SavedGameRecord[];
  readonly chaosStems?: readonly string[];
}

const GOLDEN_ERA_SUB_ERAS: ReadonlySet<PlayLibraryEra> = new Set([
  '2011 Caw-Blade',
  '2013 ISD–RTR',
  '2014 THS–KTK',
  'Modern 2012–2016',
  '2011–2017 Classics',
]);

export function matchesPlayLibraryEra(entry: PlayLibraryEntry, eraFilter: PlayLibraryEraFilter): boolean {
  if (eraFilter === 'All') return true;
  if (entry.era === eraFilter) return true;
  if (entry.eraTags?.includes(eraFilter) === true) return true;
  if (eraFilter === '2011–2017 Classics' && GOLDEN_ERA_SUB_ERAS.has(entry.era)) return true;
  return false;
}

export function matchesPlayLibraryFilters(entry: PlayLibraryEntry, filters: PlayLibraryFilters): boolean {
  if (!filters.showTracked && !entry.status.playable) return false;
  if (filters.format !== 'All' && entry.format !== filters.format) return false;
  if (filters.style !== 'All' && !entry.styles.includes(filters.style)) return false;
  if (!matchesPlayLibraryEra(entry, filters.era)) return false;
  if (filters.mode !== 'All' && entry.mode !== filters.mode) return false;
  const q = filters.query.trim().toLocaleLowerCase();
  if (q.length > 0) {
    const deckNames =
      entry.contents.kind === 'decklist'
        ? [
            entry.contents.deckName,
            entry.contents.opponentDeckName ?? '',
            ...(entry.contents.deckOptions?.flatMap((option) => [
              option.name,
              option.player ?? '',
              option.archetype ?? '',
            ]) ?? []),
          ]
        : [];
    const haystack = [
      entry.title,
      entry.subtitle,
      entry.eventLabel ?? '',
      entry.blurb,
      entry.format,
      entry.era,
      ...(entry.eraTags ?? []),
      entry.classicEraGroup ?? '',
      entry.tournamentName ?? '',
      entry.year !== undefined ? String(entry.year) : '',
      ...(entry.legalSets ?? []),
      ...(entry.searchTerms ?? []),
      entry.formatCode ?? '',
      entry.provenance.source,
      entry.provenance.event ?? '',
      entry.provenance.player ?? '',
      entry.provenance.date ?? '',
      entry.provenance.formatLabel,
      entry.provenance.pairingBadge ?? '',
      ...(entry.cubeMeta === undefined
        ? []
        : [
            entry.cubeMeta.powerLevel,
            entry.cubeMeta.origin,
            ...entry.cubeMeta.setsIncluded,
            entry.cubeMeta.expectedBuild.curveNotes,
            ...entry.cubeMeta.archetypes.flatMap((arch) => [
              arch.colors,
              arch.name,
              arch.gameplan,
              ...arch.payoffs,
            ]),
          ]),
      ...entry.styles,
      ...deckNames,
    ]
      .join(' ')
      .toLocaleLowerCase();
    const tokens = q.split(/\s+/u).filter((token) => token.length > 0);
    if (!tokens.every((token) => haystack.includes(token))) return false;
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
