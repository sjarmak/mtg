/**
 * Constructed Explorer metadata, favorite-set ranking, filtering, sorting,
 * and navigation bar for Play -> Browse.
 *
 * Prioritizes the Top 5 Favorite Sets (`RTR`, `ISD`, `AKH-HOU`, `KTK`, `ROE`)
 * and Favorite Core Sets (`M11`, `M13`, `ORI`) ahead of other sets while keeping
 * `M11+`, `RGD`, `LRW`, `ZEN`/`WWK`, `SOM`/`MBS`/`NPH`, `DKA`/`AVR`, `GTC`/`DGM`,
 * `THS`/`BNG`/`JOU`, `KLD-AER`, `XLN`, and `DOM` cleanly indexed.
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import type { PlayLibraryEntry, PlayLibraryFormat, PlayLibraryProvenanceKind } from './play-library-model';

export const TOP_FAVORITE_SETS = ['RTR', 'ISD', 'AKH-HOU', 'KTK', 'ROE'] as const;
export const FAVORITE_CORE_SETS = ['M11', 'M13', 'ORI'] as const;

export const FAVORITE_CONSTRUCTED_SET_PILLS = [
  'KTK',
  'RTR',
  'ISD',
  'AKH-HOU',
  'ROE',
  'M11',
  'M13',
  'ORI',
] as const;

export const INDEXED_CONSTRUCTED_SETS = [
  'RTR',
  'ISD',
  'AKH-HOU',
  'KTK',
  'ROE',
  'M11',
  'M13',
  'ORI',
  'DOM',
  'XLN',
  'KLD-AER',
  'THS',
  'BNG',
  'JOU',
  'GTC',
  'DGM',
  'DKA',
  'AVR',
  'SOM',
  'MBS',
  'NPH',
  'ZEN',
  'WWK',
  'LRW',
  'RGD',
  'RAV',
  'GPT',
  'DIS',
  'M11+',
  'M12',
  'M14',
  'M15',
  'M10',
  'FRF',
  '8ED',
  'MRD',
  'TSP',
  'SHM',
  'ALA',
  'AKH',
  'HOU',
  'KLD',
  'AER',
  'BFZ',
  'OGW',
  'SOI',
  'GRN',
  'RNA',
  'WAR',
  'M20',
  'ELD',
  'THB',
] as const;

const COMPOUND_SET_EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  'AKH-HOU': ['AKH-HOU', 'AKH', 'HOU'],
  'KLD-AER': ['KLD-AER', 'KLD', 'AER'],
  RGD: ['RGD', 'RAV', 'GPT', 'DIS'],
  'M11+': ['M11+', 'M11', 'M12', 'M13', 'M14', 'M15', 'ORI', 'M20'],
};

const MEMBER_TO_COMPOUND_SETS: Readonly<Record<string, readonly string[]>> = {
  AKH: ['AKH-HOU'],
  HOU: ['AKH-HOU'],
  KLD: ['KLD-AER'],
  AER: ['KLD-AER'],
  RAV: ['RGD'],
  GPT: ['RGD'],
  DIS: ['RGD'],
};

export const CONSTRUCTED_FORMAT_FILTERS = [
  'All Constructed',
  'Standard (Historical)',
  'Modern Classics',
  'Set Theme Decks',
] as const;
export type ConstructedFormatFilter = (typeof CONSTRUCTED_FORMAT_FILTERS)[number];

export const CONSTRUCTED_SORT_OPTIONS = [
  { value: 'popular', label: 'Favorite & Popular' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'sets', label: 'Sets included' },
] as const;
export type ConstructedSortOption = (typeof CONSTRUCTED_SORT_OPTIONS)[number]['value'];

export interface ConstructedExplorerFilters {
  readonly format: ConstructedFormatFilter;
  readonly includeSet: string | null;
  readonly year: number | null;
  readonly sort: ConstructedSortOption;
}

export const DEFAULT_CONSTRUCTED_EXPLORER_FILTERS: ConstructedExplorerFilters = {
  format: 'All Constructed',
  includeSet: null,
  year: null,
  sort: 'popular',
};

const CONSTRUCTED_FORMAT_SET = new Set<PlayLibraryFormat>([
  'Standard (Historical)',
  'Modern Classics',
  'Set Theme Decks',
]);

export function isConstructedEntry(entry: PlayLibraryEntry): boolean {
  return CONSTRUCTED_FORMAT_SET.has(entry.format);
}

/** Extracts a 4-digit release or event year from a date string. */
export function deriveEntryYear(dateStr: string | undefined): number | undefined {
  if (dateStr === undefined || dateStr.length === 0) return undefined;
  const match = /\b(19\d{2}|20\d{2})\b/.exec(dateStr);
  return match === null ? undefined : Number(match[1]);
}

function normalizeSetCode(code: string): string {
  return code.trim().toUpperCase();
}

function expandSetToken(code: string): readonly string[] {
  const upper = normalizeSetCode(code);
  const direct = COMPOUND_SET_EXPANSIONS[upper];
  if (direct !== undefined) return direct;
  const compounds = MEMBER_TO_COMPOUND_SETS[upper];
  return compounds === undefined ? [upper] : [upper, ...compounds];
}

/** Returns true when `legalSets` includes the requested set code (expanding compound block codes). */
export function matchesLegalSet(legalSets: readonly string[], targetSet: string): boolean {
  const normalizedTarget = normalizeSetCode(targetSet);
  const targetTokens = new Set(expandSetToken(normalizedTarget));
  for (const raw of legalSets) {
    const normalized = normalizeSetCode(raw);
    if (targetTokens.has(normalized)) return true;
    const memberExpansions = expandSetToken(normalized);
    if (memberExpansions.includes(normalizedTarget)) return true;
  }
  return false;
}

/** Returns the set codes associated with a Play Library entry. */
export function entryLegalSets(entry: PlayLibraryEntry): readonly string[] {
  if (entry.legalSets !== undefined && entry.legalSets.length > 0) {
    return entry.legalSets;
  }
  if (entry.formatCode !== undefined && entry.formatCode.length > 0) {
    return [entry.formatCode];
  }
  return [];
}

/** Returns the derived year for an entry (explicit `year` or parsed from `provenance.date`). */
export function entryYear(entry: PlayLibraryEntry): number | undefined {
  return entry.year ?? deriveEntryYear(entry.provenance.date);
}

/**
 * Computes a deterministic popularity rank (lower = higher priority).
 *
 * Tier 1 (10-59): Top 5 Favorite Sets (`RTR`, `ISD`, `AKH-HOU`, `KTK`, `ROE`).
 * Tier 2 (100-149): Favorite Core Sets (`M11`, `M13`, `ORI`).
 * Tier 3 (200-399): Indexed Constructed & Modern sets (`DOM`, `XLN`, `KLD-AER`, `THS`..`M10`).
 * Tier 4 (500+): Other entries.
 */
export function computePopularityRank(input: {
  readonly sets: readonly string[];
  readonly format: PlayLibraryFormat;
  readonly featuredClassic?: boolean;
  readonly pairingKind?: PlayLibraryProvenanceKind;
  readonly year?: number;
}): number {
  const isTournamentFormat = input.format === 'Standard (Historical)' || input.format === 'Modern Classics';
  const formatOffset = isTournamentFormat
    ? input.featuredClassic === true
      ? input.pairingKind === 'documented-pairing'
        ? 0
        : 2
      : 4
    : 8;

  const matchedTop = TOP_FAVORITE_SETS.filter((fav) => matchesLegalSet(input.sets, fav));
  if (matchedTop.length > 0) {
    const primaryIdx = TOP_FAVORITE_SETS.indexOf(matchedTop[0]!);
    const multiBonus = Math.min(3, matchedTop.length - 1) * 4;
    return Math.max(10, 26 - multiBonus + primaryIdx * 2 + formatOffset);
  }

  const matchedCore = FAVORITE_CORE_SETS.filter((core) => matchesLegalSet(input.sets, core));
  if (matchedCore.length > 0) {
    const primaryIdx = FAVORITE_CORE_SETS.indexOf(matchedCore[0]!);
    return 110 + primaryIdx * 4 + formatOffset;
  }

  let bestIndex = Number.POSITIVE_INFINITY;
  for (let index = 0; index < INDEXED_CONSTRUCTED_SETS.length; index += 1) {
    const candidate = INDEXED_CONSTRUCTED_SETS[index]!;
    if (matchesLegalSet(input.sets, candidate)) {
      bestIndex = index;
      break;
    }
  }
  if (Number.isFinite(bestIndex)) {
    return 200 + bestIndex * 2 + formatOffset;
  }

  return 500 + formatOffset;
}

export function matchesConstructedExplorer(
  entry: PlayLibraryEntry,
  explorer: ConstructedExplorerFilters,
): boolean {
  if (explorer.format !== 'All Constructed' && entry.format !== explorer.format) {
    return false;
  }
  if (explorer.includeSet !== null) {
    const sets = entryLegalSets(entry);
    if (!matchesLegalSet(sets, explorer.includeSet)) return false;
  }
  if (explorer.year !== null) {
    if (entryYear(entry) !== explorer.year) return false;
  }
  return true;
}

export function sortConstructedEntries(
  entries: readonly PlayLibraryEntry[],
  sort: ConstructedSortOption,
): readonly PlayLibraryEntry[] {
  const copy = [...entries];
  copy.sort((a, b) => {
    const aPlayable = a.status.playable ? 0 : 1;
    const bPlayable = b.status.playable ? 0 : 1;
    if (aPlayable !== bPlayable) return aPlayable - bPlayable;

    const aRank =
      a.popularityRank ??
      computePopularityRank({
        sets: entryLegalSets(a),
        format: a.format,
        featuredClassic: a.featuredClassic,
        ...(a.provenance.pairingKind === undefined ? {} : { pairingKind: a.provenance.pairingKind }),
      });
    const bRank =
      b.popularityRank ??
      computePopularityRank({
        sets: entryLegalSets(b),
        format: b.format,
        featuredClassic: b.featuredClassic,
        ...(b.provenance.pairingKind === undefined ? {} : { pairingKind: b.provenance.pairingKind }),
      });
    const aYr = entryYear(a);
    const bYr = entryYear(b);

    switch (sort) {
      case 'newest': {
        const yearDiff = (bYr ?? 0) - (aYr ?? 0);
        if (yearDiff !== 0) return yearDiff;
        if (aRank !== bRank) return aRank - bRank;
        return a.title.localeCompare(b.title);
      }
      case 'oldest': {
        const yearDiff = (aYr ?? 9999) - (bYr ?? 9999);
        if (yearDiff !== 0) return yearDiff;
        if (aRank !== bRank) return aRank - bRank;
        return a.title.localeCompare(b.title);
      }
      case 'sets': {
        const aSets = entryLegalSets(a);
        const bSets = entryLegalSets(b);
        const countDiff = bSets.length - aSets.length;
        if (countDiff !== 0) return countDiff;
        if (aRank !== bRank) return aRank - bRank;
        return (aSets[0] ?? '').localeCompare(bSets[0] ?? '') || a.title.localeCompare(b.title);
      }
      case 'popular':
      default: {
        if (aRank !== bRank) return aRank - bRank;
        if (a.featuredClassic !== b.featuredClassic) return a.featuredClassic ? -1 : 1;
        const yearDiff = (bYr ?? 0) - (aYr ?? 0);
        if (yearDiff !== 0) return yearDiff;
        return a.title.localeCompare(b.title);
      }
    }
  });
  return copy;
}

export function collectConstructedSets(entries: readonly PlayLibraryEntry[]): readonly string[] {
  const present = new Set<string>();
  for (const entry of entries) {
    if (!isConstructedEntry(entry)) continue;
    for (const code of entryLegalSets(entry)) {
      present.add(normalizeSetCode(code));
    }
  }
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const fav of FAVORITE_CONSTRUCTED_SET_PILLS) {
    if (present.has(fav) || entries.some((entry) => matchesLegalSet(entryLegalSets(entry), fav))) {
      ordered.push(fav);
      seen.add(fav);
    }
  }
  for (const indexed of INDEXED_CONSTRUCTED_SETS) {
    if (!seen.has(indexed) && present.has(indexed)) {
      ordered.push(indexed);
      seen.add(indexed);
    }
  }
  const remaining = [...present].filter((code) => !seen.has(code)).sort((a, b) => a.localeCompare(b));
  return [...ordered, ...remaining];
}

export function collectConstructedYears(entries: readonly PlayLibraryEntry[]): readonly number[] {
  const years = new Set<number>();
  for (const entry of entries) {
    if (!isConstructedEntry(entry)) continue;
    const yr = entryYear(entry);
    if (yr !== undefined) years.add(yr);
  }
  return [...years].sort((a, b) => b - a);
}

export interface ConstructedExplorerBarProps {
  readonly filters: ConstructedExplorerFilters;
  readonly activeFormatLabel?: ConstructedFormatFilter;
  readonly availableSets: readonly string[];
  readonly availableYears: readonly number[];
  readonly matchCount: number;
  readonly onChangeFormat: (format: ConstructedFormatFilter) => void;
  readonly onChangeIncludeSet: (setCode: string | null) => void;
  readonly onChangeYear: (year: number | null) => void;
  readonly onChangeSort: (sort: ConstructedSortOption) => void;
  readonly onReset: () => void;
}

export function ConstructedExplorerBar(props: ConstructedExplorerBarProps): ReactElement {
  const { filters, availableSets, availableYears } = props;
  const activeFormat = props.activeFormatLabel ?? filters.format;
  const hasAny =
    filters.format !== 'All Constructed' ||
    filters.includeSet !== null ||
    filters.year !== null ||
    filters.sort !== 'popular';

  return h(
    'section',
    {
      className: 'mtg-lib-explorer',
      'aria-label': 'Constructed Explorer',
    },
    h(
      'div',
      { className: 'mtg-lib-explorer__row' },
      h(
        'div',
        { className: 'mtg-lib-explorer__group', role: 'group', 'aria-label': 'Constructed format' },
        h('span', { className: 'mtg-lib-explorer__label' }, 'Format'),
        h(
          'div',
          { className: 'mtg-lib-explorer__pills' },
          ...CONSTRUCTED_FORMAT_FILTERS.map((formatOption) =>
            h(
              'button',
              {
                key: formatOption,
                type: 'button',
                className: 'mtg-lib-pill',
                'aria-pressed': activeFormat === formatOption,
                onClick: () => props.onChangeFormat(formatOption),
              },
              formatOption,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mtg-lib-explorer__selects' },
        h(
          'label',
          { className: 'mtg-field mtg-lib-explorer__field' },
          'Year',
          h(OptionSheetSelect, {
            label: 'Year',
            value: filters.year === null ? '' : String(filters.year),
            options: [
              { value: '', label: 'All years' },
              ...availableYears.map((yr) => ({ value: String(yr), label: String(yr) })),
            ],
            onChange: (value: string) => props.onChangeYear(value.length === 0 ? null : Number(value)),
          }),
        ),
        h(
          'label',
          { className: 'mtg-field mtg-lib-explorer__field' },
          'Sort',
          h(OptionSheetSelect, {
            label: 'Sort constructed',
            value: filters.sort,
            options: CONSTRUCTED_SORT_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
            })),
            onChange: (value: string) => props.onChangeSort(value as ConstructedSortOption),
          }),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mtg-lib-explorer__row mtg-lib-explorer__row--sets' },
      h(
        'div',
        { className: 'mtg-lib-explorer__group', role: 'group', 'aria-label': 'Includes set' },
        h('span', { className: 'mtg-lib-explorer__label' }, 'Includes set'),
        h(
          'div',
          { className: 'mtg-lib-explorer__pills' },
          h(
            'button',
            {
              key: 'all-sets',
              type: 'button',
              className: 'mtg-lib-pill',
              'aria-pressed': filters.includeSet === null,
              onClick: () => props.onChangeIncludeSet(null),
            },
            'All sets',
          ),
          ...FAVORITE_CONSTRUCTED_SET_PILLS.map((code) =>
            h(
              'button',
              {
                key: code,
                type: 'button',
                className: 'mtg-lib-pill mtg-lib-explorer__fav-pill',
                'aria-pressed': filters.includeSet === code,
                onClick: () => props.onChangeIncludeSet(filters.includeSet === code ? null : code),
              },
              code,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mtg-lib-explorer__set-picker' },
        h(OptionSheetSelect, {
          label: 'All legal sets',
          value: filters.includeSet ?? '',
          options: [
            { value: '', label: 'All legal sets' },
            ...availableSets.map((code) => ({ value: code, label: code })),
          ],
          onChange: (value: string) => props.onChangeIncludeSet(value.length === 0 ? null : value),
        }),
        hasAny
          ? h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-explorer__clear',
                onClick: props.onReset,
              },
              `Clear (${String(props.matchCount)})`,
            )
          : null,
      ),
    ),
  );
}
