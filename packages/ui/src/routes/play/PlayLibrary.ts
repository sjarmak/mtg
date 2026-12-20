/**
 * Browsable Play Library screen (`Play -> Browse`).
 *
 * The default Play landing: renders the Resume & Play Again band above the
 * Browse shelves & filters, showcases featured "Play a Classic" matchup setup
 * cards (with direct Play as [deck] + Swap sides), category shelves,
 * style/era/mode filter pills, an optional "Show tracked / upcoming" toggle,
 * and an inline detail sheet that preserves exact scroll position and filter
 * state across open/close.
 */
import { createElement as h, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { deckColorPips } from '../deck/DeckCard';
import type { ChaosSetOption } from '../draft/DraftChooser';
import type { Opponent } from './availability';
import { buildPlayLibraryCatalog } from './play-library-catalog';
import {
  createFreshSeed,
  isSeededLaunchTarget,
  readLastMatchup,
  saveLastMatchup,
  summarizeMatchupLaunch,
  withLaunchSeed,
} from './play-library-history';
import type { PlayLibraryLastMatchup } from './play-library-history';
import {
  DEFAULT_PLAY_LIBRARY_FILTERS,
  matchesPlayLibraryFilters,
  PLAY_LIBRARY_ERAS,
  PLAY_LIBRARY_FORMATS,
  PLAY_LIBRARY_MODES,
  PLAY_LIBRARY_STYLES,
} from './play-library-model';
import type {
  PlayLibraryDeviceSnapshot,
  PlayLibraryEntry,
  PlayLibraryEraFilter,
  PlayLibraryFilters,
  PlayLibraryFormatFilter,
  PlayLibraryLaunchTarget,
  PlayLibraryModeFilter,
  PlayLibraryResume,
  PlayLibraryStyleFilter,
} from './play-library-model';
import { PlayLibraryDetail } from './PlayLibraryDetail';

export const PLAY_LIBRARY_HEADING = 'Browse Play Library';
export const PLAY_LIBRARY_CLASSIC_SHELF = 'Play a Classic';
export const PLAY_LIBRARY_TRACKED_TOGGLE = 'Show tracked / upcoming';
export const PLAY_LIBRARY_QUICK_BAND = 'Resume & Play Again';

export interface PlayLibraryProps {
  /** Pre-built entries (overrides `snapshot` when provided, e.g. from an upstream collection contract). */
  readonly entries?: readonly PlayLibraryEntry[];
  /** Staged device inventory snapshot used by `buildPlayLibraryCatalog`. */
  readonly snapshot?: PlayLibraryDeviceSnapshot;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly lastMatchup?: PlayLibraryLastMatchup | null;
  readonly onLaunch: (target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
  readonly onResume?: (resume: PlayLibraryResume) => void;
}

const SHELF_LABELS: Readonly<Record<Exclude<PlayLibraryEntry['shelf'], 'classic'>, string>> = {
  'standard-historical': 'Standard (Historical)',
  'modern-classics': 'Modern Classics',
  'set-theme': 'Set Theme Decks',
  limited: 'Draft & Sealed Sets',
  commander: 'Commander',
  quick: 'Quick Modes & Vanguard',
};

const SHELF_ORDER: readonly Exclude<PlayLibraryEntry['shelf'], 'classic'>[] = [
  'standard-historical',
  'modern-classics',
  'set-theme',
  'limited',
  'commander',
  'quick',
];

function libraryCard(entry: PlayLibraryEntry, onOpen: (entry: PlayLibraryEntry) => void): ReactElement {
  return h(
    'button',
    {
      key: entry.id,
      type: 'button',
      className: 'mtg-lib-card',
      'data-playable': String(entry.status.playable),
      'data-status': entry.status.kind,
      'aria-label': `${entry.title} — ${entry.status.pillLabel}`,
      onClick: () => onOpen(entry),
    },
    h(
      'div',
      { className: 'mtg-lib-card__top' },
      h(
        'span',
        { className: 'mtg-lib-status-pill', 'data-status': entry.status.kind },
        entry.status.pillLabel,
      ),
      entry.resume === undefined ? null : h('span', { className: 'mtg-lib-resume-pill' }, 'Resume'),
      deckColorPips(entry.colors),
    ),
    entry.eventLabel === undefined ? null : h('p', { className: 'mtg-lib-card__event' }, entry.eventLabel),
    h('h3', { className: 'mtg-lib-card__title' }, entry.title),
    h('p', { className: 'mtg-lib-card__subtitle' }, entry.subtitle),
    h(
      'div',
      { className: 'mtg-lib-card__meta' },
      h('span', { className: 'mtg-lib-tag' }, entry.format),
      h('span', { className: 'mtg-lib-tag' }, entry.era),
      entry.styles[0] === undefined ? null : h('span', { className: 'mtg-lib-tag' }, entry.styles[0]),
    ),
  );
}

function featuredDeckNames(
  entry: PlayLibraryEntry,
  swapped: boolean,
): {
  readonly yourName: string;
  readonly theirName: string;
  readonly launch: PlayLibraryLaunchTarget;
} | null {
  if (entry.contents.kind !== 'decklist') return null;
  const baseYourName = entry.contents.deckName;
  const baseTheirName = entry.contents.opponentDeckName;
  if (baseTheirName === undefined) return null;
  if (
    entry.launch.kind !== 'historical-match' &&
    entry.launch.kind !== 'native-constructed' &&
    entry.launch.kind !== 'precon' &&
    entry.launch.kind !== 'printed-commander'
  ) {
    return null;
  }
  return swapped
    ? {
        yourName: baseTheirName,
        theirName: baseYourName,
        launch: {
          ...entry.launch,
          deckId: entry.launch.opponentDeckId,
          opponentDeckId: entry.launch.deckId,
        },
      }
    : {
        yourName: baseYourName,
        theirName: baseTheirName,
        launch: entry.launch,
      };
}

function featuredMatchupCard(
  entry: PlayLibraryEntry,
  swapped: boolean,
  onSwap: (entryId: string) => void,
  onLaunch: (entry: PlayLibraryEntry, target: PlayLibraryLaunchTarget, opponent: Opponent) => void,
  onOpen: (entry: PlayLibraryEntry) => void,
): ReactElement {
  const matchup = featuredDeckNames(entry, swapped);
  const eventLine = entry.eventLabel ?? entry.provenance.formatLabel;
  const primaryLabel =
    matchup !== null
      ? `Play as ${matchup.yourName}`
      : entry.launch.kind === 'draft'
        ? 'Start Draft'
        : `Play ${entry.title}`;
  const inspectLabel = matchup !== null ? 'Inspect / Decklists' : 'Inspect / Recipe';

  return h(
    'article',
    {
      key: entry.id,
      className: 'mtg-lib-card mtg-lib-card--featured',
      'data-playable': String(entry.status.playable),
      'data-status': entry.status.kind,
      'aria-label': `${entry.title} featured setup`,
    },
    h(
      'div',
      { className: 'mtg-lib-card__top' },
      h(
        'span',
        { className: 'mtg-lib-status-pill', 'data-status': entry.status.kind },
        entry.status.pillLabel,
      ),
      entry.resume === undefined ? null : h('span', { className: 'mtg-lib-resume-pill' }, 'Resume'),
      entry.formatCode === undefined ? null : h('span', { className: 'mtg-lib-tag' }, entry.formatCode),
      deckColorPips(entry.colors),
    ),
    h('p', { className: 'mtg-lib-card__event' }, eventLine),
    h('h3', { className: 'mtg-lib-card__title' }, entry.title),
    matchup !== null
      ? h(
          'p',
          { className: 'mtg-lib-card__matchup' },
          h('strong', null, matchup.yourName),
          ' vs ',
          h('span', null, matchup.theirName),
        )
      : h('p', { className: 'mtg-lib-card__subtitle' }, entry.subtitle),
    h('p', { className: 'mtg-lib-card__blurb' }, entry.blurb),
    h(
      'div',
      { className: 'mtg-lib-card__actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-lib-card__play',
          'data-variant': 'primary',
          disabled: !entry.status.playable,
          onClick: () => {
            if (!entry.status.playable) return;
            onLaunch(entry, matchup?.launch ?? entry.launch, 'bot');
          },
        },
        entry.status.playable ? primaryLabel : 'Unavailable on this device',
      ),
      matchup === null
        ? null
        : h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-card__swap',
              'aria-pressed': swapped,
              onClick: () => onSwap(entry.id),
            },
            'Swap sides',
          ),
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-lib-card__inspect',
          'aria-label': `Inspect ${entry.title}`,
          onClick: () => onOpen(entry),
        },
        inspectLabel,
      ),
    ),
  );
}

function filterRow<T extends string>(
  label: string,
  options: readonly T[],
  active: T,
  onSelect: (next: T) => void,
): ReactElement {
  return h(
    'div',
    { className: 'mtg-lib-filter-row', role: 'group', 'aria-label': label },
    h('span', { className: 'mtg-lib-filter-row__label' }, label),
    h(
      'div',
      { className: 'mtg-lib-filter-row__pills' },
      ...options.map((option) =>
        h(
          'button',
          {
            key: option,
            type: 'button',
            className: 'mtg-chip mtg-lib-pill',
            'aria-pressed': active === option,
            onClick: () => onSelect(option),
          },
          option,
        ),
      ),
    ),
  );
}

function resumeKey(resume: PlayLibraryResume): string {
  switch (resume.target.kind) {
    case 'native-match':
      return `native:${resume.target.formatId}:${resume.target.matchId}`;
    case 'draft-session':
      return 'draft-session';
    case 'sealed-session':
      return 'sealed-session';
  }
}

export function PlayLibrary(props: PlayLibraryProps): ReactElement {
  const [filters, setFilters] = useState<PlayLibraryFilters>(DEFAULT_PLAY_LIBRARY_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [swappedIds, setSwappedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [storedLastMatchup, setStoredLastMatchup] = useState<PlayLibraryLastMatchup | null>(() =>
    readLastMatchup(),
  );
  const scrollRef = useRef<{ scrollTop: number } | null>(null);
  const savedScrollTop = useRef(0);

  const lastMatchup = props.lastMatchup !== undefined ? props.lastMatchup : storedLastMatchup;

  const catalog = useMemo((): readonly PlayLibraryEntry[] => {
    if (props.entries !== undefined) return props.entries;
    if (props.snapshot === undefined) return [];
    return buildPlayLibraryCatalog(props.snapshot);
  }, [props.entries, props.snapshot]);

  const resumes = useMemo(() => {
    const byKey = new Map<string, { readonly entry: PlayLibraryEntry; readonly resume: PlayLibraryResume }>();
    for (const entry of catalog) {
      if (!entry.status.playable || entry.resume === undefined) continue;
      const key = resumeKey(entry.resume);
      if (!byKey.has(key)) byKey.set(key, { entry, resume: entry.resume });
    }
    return [...byKey.values()];
  }, [catalog]);

  const filtered = useMemo(
    () => catalog.filter((entry) => matchesPlayLibraryFilters(entry, filters)),
    [catalog, filters],
  );

  const playableCount = useMemo(() => catalog.filter((entry) => entry.status.playable).length, [catalog]);
  const trackedCount = catalog.length - playableCount;

  const classics = useMemo(() => filtered.filter((entry) => entry.featuredClassic), [filtered]);

  const selectedEntry = useMemo(
    () => (selectedId === null ? null : (catalog.find((entry) => entry.id === selectedId) ?? null)),
    [catalog, selectedId],
  );

  const launchWithRecord = (
    entry: PlayLibraryEntry,
    target: PlayLibraryLaunchTarget,
    opponent: Opponent,
  ): void => {
    if (target.kind === 'unavailable') return;
    if (target.replaySeed === true && target.seed !== undefined) {
      props.onLaunch(target, opponent);
      return;
    }
    const previousSeed = lastMatchup?.seed;
    const freshSeed =
      target.seed !== undefined && target.seed !== previousSeed
        ? target.seed
        : isSeededLaunchTarget(target)
          ? createFreshSeed(target.kind, previousSeed)
          : undefined;
    const nextTarget = withLaunchSeed(target, freshSeed);
    const nextRecord: PlayLibraryLastMatchup = {
      entryId: entry.id,
      title: entry.title,
      summary: summarizeMatchupLaunch(entry, nextTarget, opponent),
      mode: entry.mode,
      opponent,
      target: nextTarget,
      ...(freshSeed === undefined ? {} : { seed: freshSeed }),
      updatedAt: Date.now(),
    };
    saveLastMatchup(nextRecord);
    setStoredLastMatchup(nextRecord);
    props.onLaunch(nextTarget, opponent);
  };

  const handlePlayAgain = (): void => {
    if (lastMatchup === null) return;
    const freshSeed = createFreshSeed(lastMatchup.target.kind, lastMatchup.seed);
    const nextTarget = withLaunchSeed(lastMatchup.target, freshSeed);
    const nextRecord: PlayLibraryLastMatchup = {
      ...lastMatchup,
      target: nextTarget,
      seed: freshSeed,
      updatedAt: Date.now(),
    };
    saveLastMatchup(nextRecord);
    setStoredLastMatchup(nextRecord);
    props.onLaunch(nextTarget, lastMatchup.opponent);
  };

  const handleReplayIdenticalDeal = (): void => {
    if (lastMatchup === null || lastMatchup.seed === undefined) return;
    props.onLaunch(withLaunchSeed(lastMatchup.target, lastMatchup.seed, true), lastMatchup.opponent);
  };

  const toggleSwap = (entryId: string): void => {
    setSwappedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const openEntry = (entry: PlayLibraryEntry): void => {
    if (scrollRef.current !== null) {
      savedScrollTop.current = scrollRef.current.scrollTop;
    }
    setSelectedId(entry.id);
  };

  const closeEntry = (): void => {
    setSelectedId(null);
    const top = savedScrollTop.current;
    const restore = (): void => {
      if (scrollRef.current !== null) scrollRef.current.scrollTop = top;
    };
    restore();
    const raf = (globalThis as { readonly requestAnimationFrame?: (cb: () => void) => number })
      .requestAnimationFrame;
    if (typeof raf === 'function') {
      raf(restore);
    }
  };

  const hasActiveFilter =
    filters.format !== 'All' ||
    filters.style !== 'All' ||
    filters.era !== 'All' ||
    filters.mode !== 'All' ||
    filters.query.trim().length > 0;

  return h(
    'div',
    { className: 'mtg-lib-route' },
    h(
      'div',
      {
        ref: (node: unknown) => {
          scrollRef.current = node as { scrollTop: number } | null;
        },
        className: 'mtg-lib-scroll',
      },
      h(
        'header',
        { className: 'mtg-lib-head' },
        h(
          'div',
          { className: 'mtg-lib-head__titles' },
          h('h1', { className: 'mtg-lib-head__title' }, PLAY_LIBRARY_HEADING),
          h(
            'p',
            { className: 'mtg-lib-head__summary', role: 'status' },
            filters.showTracked
              ? `${String(filtered.length)} shown (${String(playableCount)} playable on this device · ${String(trackedCount)} tracked or unbundled)`
              : `${String(filtered.length)} playable on this device`,
          ),
        ),
        h(
          'div',
          { className: 'mtg-lib-head__actions' },
          h('input', {
            type: 'search',
            className: 'mtg-input mtg-lib-search',
            'aria-label': 'Search Play Library',
            placeholder: 'Search formats, sets, or archetypes…',
            value: filters.query,
            onChange: (event: { target: { value: string } }) =>
              setFilters((prev) => ({ ...prev, query: event.target.value })),
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-tracked-toggle',
              'aria-pressed': filters.showTracked,
              ...(filters.showTracked ? { 'data-variant': 'primary' } : {}),
              onClick: () => setFilters((prev) => ({ ...prev, showTracked: !prev.showTracked })),
            },
            PLAY_LIBRARY_TRACKED_TOGGLE,
          ),
        ),
      ),
      h(
        'section',
        { className: 'mtg-lib-quickband', 'aria-label': PLAY_LIBRARY_QUICK_BAND },
        resumes.length === 0 && lastMatchup === null
          ? h(
              'p',
              { className: 'mtg-lib-quickband__empty' },
              'Your unfinished saves and last played matchup appear here for one-tap Resume or fresh-seed Play Again.',
            )
          : h(
              'div',
              { className: 'mtg-lib-quickband__grid' },
              ...resumes.map((item) =>
                h(
                  'div',
                  { key: resumeKey(item.resume), className: 'mtg-lib-quickcard mtg-lib-quickcard--resume' },
                  h(
                    'div',
                    { className: 'mtg-lib-quickcard__text' },
                    h('span', { className: 'mtg-lib-quickcard__eyebrow' }, 'Unfinished Save'),
                    h('strong', { className: 'mtg-lib-quickcard__title' }, item.entry.title),
                    h(
                      'span',
                      { className: 'mtg-lib-quickcard__detail' },
                      item.resume.detail === undefined
                        ? item.resume.label
                        : `${item.resume.label} · ${item.resume.detail}`,
                    ),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      'data-variant': 'primary',
                      disabled: props.onResume === undefined,
                      onClick: () => props.onResume?.(item.resume),
                    },
                    'Resume',
                  ),
                ),
              ),
              lastMatchup === null
                ? null
                : h(
                    'div',
                    { className: 'mtg-lib-quickcard mtg-lib-quickcard--again' },
                    h(
                      'div',
                      { className: 'mtg-lib-quickcard__text' },
                      h('span', { className: 'mtg-lib-quickcard__eyebrow' }, 'Last Matchup'),
                      h('strong', { className: 'mtg-lib-quickcard__title' }, lastMatchup.title),
                      h('span', { className: 'mtg-lib-quickcard__detail' }, lastMatchup.summary),
                    ),
                    h(
                      'div',
                      { className: 'mtg-lib-quickcard__actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'data-variant': 'primary',
                          onClick: handlePlayAgain,
                        },
                        'Play Again',
                      ),
                      lastMatchup.seed === undefined
                        ? null
                        : h(
                            'button',
                            {
                              type: 'button',
                              className: 'mtg-btn',
                              onClick: handleReplayIdenticalDeal,
                            },
                            'Replay identical deal',
                          ),
                    ),
                  ),
            ),
      ),
      h(
        'section',
        { className: 'mtg-lib-filters', 'aria-label': 'Library filters' },
        filterRow<PlayLibraryFormatFilter>('Format', PLAY_LIBRARY_FORMATS, filters.format, (format) =>
          setFilters((prev) => ({ ...prev, format })),
        ),
        filterRow<PlayLibraryEraFilter>('Era', PLAY_LIBRARY_ERAS, filters.era, (era) =>
          setFilters((prev) => ({ ...prev, era })),
        ),
        filterRow<PlayLibraryStyleFilter>('Play style', PLAY_LIBRARY_STYLES, filters.style, (style) =>
          setFilters((prev) => ({ ...prev, style })),
        ),
        filterRow<PlayLibraryModeFilter>('Supported mode', PLAY_LIBRARY_MODES, filters.mode, (mode) =>
          setFilters((prev) => ({ ...prev, mode })),
        ),
      ),
      filtered.length === 0
        ? h(
            'div',
            { className: 'mtg-empty mtg-lib-empty' },
            h('span', { className: 'mtg-empty__title' }, 'No matching entries'),
            h(
              'span',
              { className: 'mtg-empty__body' },
              filters.showTracked
                ? 'Try clearing a filter pill or search query.'
                : 'No playable entries on this device match those filters. Try clearing filters or toggling "Show tracked / upcoming".',
            ),
            h(
              'div',
              { className: 'mtg-lib-empty__actions' },
              hasActiveFilter
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      onClick: () =>
                        setFilters((prev) => ({
                          ...DEFAULT_PLAY_LIBRARY_FILTERS,
                          showTracked: prev.showTracked,
                        })),
                    },
                    'Reset filters',
                  )
                : null,
              !filters.showTracked && trackedCount > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      'data-variant': 'primary',
                      onClick: () => setFilters((prev) => ({ ...prev, showTracked: true })),
                    },
                    PLAY_LIBRARY_TRACKED_TOGGLE,
                  )
                : null,
            ),
          )
        : h(
            'div',
            { className: 'mtg-lib-shelves' },
            classics.length > 0
              ? h(
                  'section',
                  {
                    className: 'mtg-lib-shelf mtg-lib-shelf--classic',
                    'aria-label': PLAY_LIBRARY_CLASSIC_SHELF,
                  },
                  h(
                    'div',
                    { className: 'mtg-lib-shelf__head' },
                    h('h2', { className: 'mtg-lib-shelf__title' }, PLAY_LIBRARY_CLASSIC_SHELF),
                    h(
                      'span',
                      { className: 'mtg-lib-shelf__caption' },
                      'Documented 2011–2017 Pro Tour & GP Classics + All-Time Draft Classics',
                    ),
                  ),
                  h(
                    'div',
                    { className: 'mtg-lib-grid mtg-lib-grid--classic' },
                    ...classics.map((entry) =>
                      featuredMatchupCard(
                        entry,
                        swappedIds.has(entry.id),
                        toggleSwap,
                        launchWithRecord,
                        openEntry,
                      ),
                    ),
                  ),
                )
              : null,
            ...SHELF_ORDER.map((shelf) => {
              const items = filtered.filter((entry) => entry.shelf === shelf);
              if (items.length === 0) return null;
              return h(
                'section',
                { key: shelf, className: 'mtg-lib-shelf', 'aria-label': SHELF_LABELS[shelf] },
                h(
                  'div',
                  { className: 'mtg-lib-shelf__head' },
                  h('h2', { className: 'mtg-lib-shelf__title' }, SHELF_LABELS[shelf]),
                  h('span', { className: 'mtg-lib-shelf__count' }, `${String(items.length)}`),
                ),
                h(
                  'div',
                  { className: 'mtg-lib-grid' },
                  ...items.map((entry) => libraryCard(entry, openEntry)),
                ),
              );
            }),
          ),
    ),
    selectedEntry === null
      ? null
      : h(PlayLibraryDetail, {
          entry: selectedEntry,
          initialSwapped: swappedIds.has(selectedEntry.id),
          ...(props.chaosOptions === undefined ? {} : { chaosOptions: props.chaosOptions }),
          onClose: closeEntry,
          onLaunch: (target, opponent) => launchWithRecord(selectedEntry, target, opponent),
          ...(props.onResume === undefined ? {} : { onResume: props.onResume }),
        }),
  );
}
