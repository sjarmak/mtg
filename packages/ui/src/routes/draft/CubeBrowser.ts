/**
 * Popular Cubes Browser & Archetype/Build Inspector for Draft and Play Library.
 *
 * Filterable by Power Level, Sets Included (spotlighting favorite sets), and
 * Origin / Source (`MTGO Official`, `Community`, `Taproom Curated`), with full
 * archetype overviews, expected build guidance, Explore Cube Cards (`#/cards?set=pool:cube:<id>`),
 * and instant 8-seat 3×15 native Draft launch for 100%-compiled cubes.
 */
import { createElement as h, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  CUBE_CATALOG,
  CUBE_FAVORITE_SETS,
  CUBE_ORIGINS,
  CUBE_POWER_LEVELS,
  DEFAULT_CUBE_BROWSER_FILTERS,
  cubeAllSets,
  cubePoolStem,
  filterCubes,
  type CubeBrowserFilters,
  type CubeEntry,
  type CubeOriginFilter,
  type CubePowerLevelFilter,
} from '../../lab/cube-catalog';
import { deckColorPips } from '../deck/DeckCard';
import { useDismissable } from '../play/dismiss';
import { asContainer, type ContainerNode } from '../play/focus';

export const CUBE_BROWSER_TITLE = 'Popular Cubes';
export const CUBE_EXPLORE_CARDS_LABEL = 'Explore cube cards';
export const CUBE_ARCHETYPES_LABEL = 'Archetypes & Builds';
export const CUBE_DRAFT_CTA_LABEL = 'Draft Cube';

const FAVORITE_SET_LOOKUP = new Set<string>(CUBE_FAVORITE_SETS);

interface CubeOriginSectionMeta {
  readonly slug: 'taproom-curated' | 'mtgo-official' | 'community';
}

const CUBE_ORIGIN_DISPLAY_ORDER = ['Taproom Curated', 'MTGO Official', 'Community'] as const;

const CUBE_ORIGIN_META: Readonly<Record<(typeof CUBE_ORIGIN_DISPLAY_ORDER)[number], CubeOriginSectionMeta>> =
  {
    'Taproom Curated': { slug: 'taproom-curated' },
    'MTGO Official': { slug: 'mtgo-official' },
    Community: { slug: 'community' },
  };

function powerLevelSlug(powerLevel: CubeEntry['powerLevel']): string {
  switch (powerLevel) {
    case 'Vintage / Powered':
      return 'vintage';
    case 'Legacy / High Power':
      return 'legacy';
    case 'Peasant':
      return 'peasant';
    case 'Pauper':
      return 'pauper';
    case 'Thematic / Era':
      return 'thematic';
  }
}

export interface CubeArchetypesSheetProps {
  readonly cube: CubeEntry;
  readonly onClose: () => void;
  readonly onDraftCube?: (cubeId: string) => void;
  readonly onExploreCards?: (poolStem: string) => void;
}

export function CubeArchetypesSheet({
  cube,
  onClose,
  onDraftCube,
  onExploreCards,
}: CubeArchetypesSheetProps): ReactElement {
  const panelRef = useRef<ContainerNode | null>(null);
  useDismissable({
    open: true,
    within: (): ContainerNode | null => panelRef.current,
    onDismiss: onClose,
  });

  return h(
    'div',
    {
      className: 'mtg-set-guide__backdrop mtg-cube-sheet__backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': `${cube.name} — Archetypes & Expected Builds`,
      onClick: (event: { target: unknown; currentTarget: unknown }): void => {
        if (event.target === event.currentTarget) onClose();
      },
    },
    h(
      'div',
      {
        className: 'mtg-set-guide__sheet mtg-cube-sheet',
        ref: (node: unknown): void => {
          panelRef.current = asContainer(node);
        },
      },
      h(
        'header',
        { className: 'mtg-set-guide__head' },
        h(
          'div',
          { className: 'mtg-set-guide__title-wrap' },
          h('h2', { className: 'mtg-set-guide__title' }, cube.name),
          h(
            'span',
            { className: 'mtg-set-guide__meta' },
            `${cube.powerLevel} · ${cube.origin} · ${String(cube.compiledCount)}/${String(cube.cardCount)} compiled (${String(cube.coveragePct)}%)`,
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-set-guide__close',
            autoFocus: true,
            onClick: onClose,
          },
          'Close',
        ),
      ),
      h(
        'div',
        { className: 'mtg-set-guide__body mtg-cube-sheet__body' },
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Readiness and provenance' },
          h('p', { className: 'mtg-cube-sheet__blurb' }, cube.blurb),
          h(
            'div',
            { className: 'mtg-cube-sheet__stats' },
            h(
              'span',
              { className: 'mtg-cube-badge', 'data-playable': String(cube.playable) },
              cube.readinessNote,
            ),
            h(
              'span',
              { className: 'mtg-cube-badge' },
              `${String(cube.packRules.seats)} seats · ${String(cube.packRules.rounds)}×${String(cube.packRules.packSize)} packs`,
            ),
            h('span', { className: 'mtg-cube-badge' }, `Curator: ${cube.creator}`),
            cube.likes !== undefined && cube.numDecks !== undefined
              ? h(
                  'span',
                  { className: 'mtg-cube-badge' },
                  `${cube.likes.toLocaleString('en-US')} likes · ${cube.numDecks.toLocaleString('en-US')} decks`,
                )
              : null,
          ),
          h(
            'div',
            { className: 'mtg-cube-sheet__sets' },
            h('span', { className: 'mtg-cube-sheet__sets-label' }, 'Sets represented: '),
            ...cube.setsIncluded.map((code) =>
              h(
                'span',
                {
                  key: code,
                  className: 'mtg-cube-set-chip',
                  ...(FAVORITE_SET_LOOKUP.has(code) ? { 'data-favorite': 'true' } : {}),
                },
                code,
              ),
            ),
          ),
        ),
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Expected builds' },
          h(
            'div',
            { className: 'mtg-set-guide__section-head' },
            h('h3', { className: 'mtg-set-guide__section-title' }, 'Expected builds'),
            h(
              'span',
              { className: 'mtg-set-guide__tag' },
              `${String(cube.expectedBuild.targetDeckSize)}-card deck`,
            ),
          ),
          h(
            'div',
            { className: 'mtg-cube-build-box' },
            h(
              'p',
              { className: 'mtg-cube-build-box__line' },
              h('strong', null, 'Mana base: '),
              cube.expectedBuild.typicalLands,
              ' · ',
              cube.expectedBuild.typicalSpells,
            ),
            h('p', { className: 'mtg-cube-build-box__line' }, cube.expectedBuild.curveNotes),
          ),
        ),
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Supported archetypes' },
          h(
            'div',
            { className: 'mtg-set-guide__section-head' },
            h('h3', { className: 'mtg-set-guide__section-title' }, 'Supported archetypes'),
            h('span', { className: 'mtg-set-guide__tag' }, `${String(cube.archetypes.length)} themes`),
          ),
          h(
            'ul',
            { className: 'mtg-set-guide__list' },
            ...cube.archetypes.map((arch) =>
              h(
                'li',
                { key: `${arch.colors}-${arch.name}`, className: 'mtg-set-guide__item' },
                h(
                  'div',
                  { className: 'mtg-set-guide__item-head' },
                  h('span', { className: 'mtg-set-guide__colors' }, arch.colors),
                  h('strong', { className: 'mtg-set-guide__item-name' }, arch.name),
                ),
                h('p', { className: 'mtg-set-guide__item-plan' }, arch.gameplan),
                h('p', { className: 'mtg-set-guide__item-sub' }, `Expected curve: ${arch.expectedCurve}`),
                h(
                  'p',
                  { className: 'mtg-set-guide__item-sub' },
                  `Build-arounds & payoffs: ${arch.payoffs.join(', ')}`,
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        'footer',
        { className: 'mtg-cube-sheet__foot' },
        cube.playable && onDraftCube !== undefined
          ? h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                'data-variant': 'primary',
                onClick: (): void => {
                  onClose();
                  onDraftCube(cube.id);
                },
              },
              CUBE_DRAFT_CTA_LABEL,
            )
          : null,
        cube.explorable && onExploreCards !== undefined
          ? h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: (): void => {
                  onClose();
                  onExploreCards(cubePoolStem(cube.id));
                },
              },
              CUBE_EXPLORE_CARDS_LABEL,
            )
          : null,
        cube.sourceUrl !== undefined
          ? h(
              'a',
              {
                className: 'mtg-btn',
                href: cube.sourceUrl,
                target: '_blank',
                rel: 'noreferrer',
              },
              'Source list',
            )
          : null,
      ),
    ),
  );
}

export interface CubeBrowserProps {
  readonly cubes?: readonly CubeEntry[];
  readonly activeCubeId?: string | null;
  readonly onSelectCube?: (cubeId: string) => void;
  readonly onExploreCards?: (poolStem: string) => void;
  readonly onClose?: () => void;
}

export function CubeBrowser({
  cubes = CUBE_CATALOG,
  activeCubeId = null,
  onSelectCube,
  onExploreCards,
  onClose,
}: CubeBrowserProps): ReactElement {
  const [filters, setFilters] = useState<CubeBrowserFilters>(DEFAULT_CUBE_BROWSER_FILTERS);
  const [inspectedCubeId, setInspectedCubeId] = useState<string | null>(null);
  const [failedArt, setFailedArt] = useState<ReadonlySet<string>>(() => new Set());

  const allSets = useMemo(() => cubeAllSets(cubes), [cubes]);
  const extraSets = useMemo(() => allSets.filter((code) => !FAVORITE_SET_LOOKUP.has(code)), [allSets]);
  const filtered = useMemo(() => filterCubes(cubes, filters), [cubes, filters]);
  const inspectedCube = useMemo(
    () => (inspectedCubeId === null ? null : (cubes.find((cube) => cube.id === inspectedCubeId) ?? null)),
    [cubes, inspectedCubeId],
  );

  const hasActiveFilters =
    filters.powerLevel !== 'All' ||
    filters.origin !== 'All' ||
    (filters.setCode !== null && filters.setCode !== '') ||
    filters.query.trim().length > 0;

  return h(
    'section',
    {
      className: 'mtg-playsection mtg-cube-browser',
      'data-boxed': 'true',
      'aria-label': CUBE_BROWSER_TITLE,
    },
    h(
      'div',
      { className: 'mtg-cube-browser__head' },
      h(
        'div',
        { className: 'mtg-cube-browser__titles' },
        h('h2', { className: 'mtg-playsection__title' }, CUBE_BROWSER_TITLE),
        h(
          'span',
          { className: 'mtg-cube-browser__hint' },
          `${String(filtered.length)} of ${String(cubes.length)} cubes · ${String(cubes.filter((c) => c.playable).length)} playable 8-seat 3×15 offline`,
        ),
      ),
      h(
        'div',
        { className: 'mtg-cube-browser__head-actions' },
        h('input', {
          type: 'search',
          className: 'mtg-input mtg-cube-browser__search',
          'aria-label': 'Search cubes',
          placeholder: 'Search cube, archetype, card, or set…',
          value: filters.query,
          onChange: (event: { target: { value: string } }): void =>
            setFilters((prev) => ({ ...prev, query: event.target.value })),
        }),
        onClose === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: onClose,
              },
              'Close',
            ),
      ),
    ),
    h(
      'div',
      { className: 'mtg-cube-filters' },
      h(
        'div',
        { className: 'mtg-cube-filter-row', role: 'group', 'aria-label': 'Power level' },
        h('span', { className: 'mtg-cube-filter-row__label' }, 'Power level'),
        h(
          'div',
          { className: 'mtg-cube-filter-row__pills' },
          ...CUBE_POWER_LEVELS.map((level: CubePowerLevelFilter) =>
            h(
              'button',
              {
                key: level,
                type: 'button',
                className: 'mtg-lib-pill mtg-cube-pill',
                'aria-pressed': filters.powerLevel === level,
                onClick: (): void => setFilters((prev) => ({ ...prev, powerLevel: level })),
              },
              level,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mtg-cube-filter-row', role: 'group', 'aria-label': 'Origin' },
        h('span', { className: 'mtg-cube-filter-row__label' }, 'Origin'),
        h(
          'div',
          { className: 'mtg-cube-filter-row__pills' },
          ...CUBE_ORIGINS.map((origin: CubeOriginFilter) =>
            h(
              'button',
              {
                key: origin,
                type: 'button',
                className: 'mtg-lib-pill mtg-cube-pill',
                'aria-pressed': filters.origin === origin,
                onClick: (): void => setFilters((prev) => ({ ...prev, origin })),
              },
              origin,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mtg-cube-filter-row', role: 'group', 'aria-label': 'Sets included' },
        h('span', { className: 'mtg-cube-filter-row__label' }, 'Sets included'),
        h(
          'div',
          { className: 'mtg-cube-filter-row__pills' },
          h(
            'button',
            {
              key: 'all-sets',
              type: 'button',
              className: 'mtg-lib-pill mtg-cube-pill',
              'aria-pressed': filters.setCode === null || filters.setCode === '',
              onClick: (): void => setFilters((prev) => ({ ...prev, setCode: null })),
            },
            'All sets',
          ),
          ...CUBE_FAVORITE_SETS.map((code) =>
            h(
              'button',
              {
                key: code,
                type: 'button',
                className: 'mtg-lib-pill mtg-cube-pill',
                'data-favorite': 'true',
                'aria-pressed': filters.setCode === code,
                onClick: (): void =>
                  setFilters((prev) => ({
                    ...prev,
                    setCode: prev.setCode === code ? null : code,
                  })),
              },
              code,
            ),
          ),
          extraSets.length > 0
            ? h(
                'select',
                {
                  className: 'mtg-select mtg-cube-set-select',
                  'aria-label': 'More sets included',
                  value:
                    filters.setCode !== null && extraSets.includes(filters.setCode) ? filters.setCode : '',
                  onChange: (event: { target: { value: string } }): void =>
                    setFilters((prev) => ({
                      ...prev,
                      setCode: event.target.value === '' ? null : event.target.value,
                    })),
                },
                h('option', { value: '' }, 'More sets…'),
                ...extraSets.map((code) => h('option', { key: code, value: code }, code)),
              )
            : null,
        ),
      ),
      hasActiveFilters
        ? h(
            'div',
            { className: 'mtg-cube-filter-reset' },
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: (): void => setFilters(DEFAULT_CUBE_BROWSER_FILTERS),
              },
              'Reset cube filters',
            ),
          )
        : null,
    ),
    filtered.length === 0
      ? h(
          'div',
          { className: 'mtg-empty mtg-cube-empty' },
          h('strong', { className: 'mtg-empty__title' }, 'No cubes match those filters'),
          h(
            'p',
            { className: 'mtg-empty__body' },
            'Try clearing the power level, origin, or set filter to see all 7 cubes.',
          ),
        )
      : h(
          'div',
          { className: 'mtg-cube-origin-groups' },
          ...CUBE_ORIGIN_DISPLAY_ORDER.map((origin) => {
            const groupCubes = filtered.filter((cube) => cube.origin === origin);
            if (groupCubes.length === 0) return null;
            const meta = CUBE_ORIGIN_META[origin];
            const distinctPowers = Array.from(new Set(groupCubes.map((cube) => cube.powerLevel)));
            return h(
              'section',
              {
                key: origin,
                className: 'mtg-cube-origin-group',
                'data-origin': meta.slug,
                'aria-label': `${origin} cubes`,
              },
              h(
                'header',
                { className: 'mtg-cube-origin-group__head' },
                h(
                  'div',
                  { className: 'mtg-cube-origin-group__title-row' },
                  h('span', { className: 'mtg-cube-origin-group__badge', 'data-origin': meta.slug }, origin),
                  h(
                    'span',
                    { className: 'mtg-cube-origin-group__meta' },
                    `${String(groupCubes.length)} ${groupCubes.length === 1 ? 'cube' : 'cubes'} · ${distinctPowers.join(', ')}`,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'mtg-cube-grid' },
                ...groupCubes.map((cube) => {
                  const artSrc = cube.heroArtSrc;
                  const showArt = artSrc !== null && !failedArt.has(artSrc);
                  const isSelected = activeCubeId === cube.id;
                  const originSlug = CUBE_ORIGIN_META[cube.origin].slug;
                  return h(
                    'article',
                    {
                      key: cube.id,
                      className: 'mtg-cube-card',
                      'data-playable': String(cube.playable),
                      'data-selected': String(isSelected),
                      'aria-label': cube.name,
                    },
                    h(
                      'div',
                      { className: 'mtg-cube-card__hero', 'data-has-art': String(showArt) },
                      showArt
                        ? h('img', {
                            className: 'mtg-cube-card__hero-img',
                            src: artSrc,
                            alt: '',
                            'aria-hidden': 'true',
                            loading: 'lazy',
                            onError: (): void => setFailedArt((prev) => new Set([...prev, artSrc])),
                          })
                        : null,
                      h('div', { className: 'mtg-cube-card__hero-scrim', 'aria-hidden': 'true' }),
                      h(
                        'div',
                        { className: 'mtg-cube-card__hero-top' },
                        h(
                          'span',
                          {
                            className: 'mtg-lib-status-pill mtg-cube-card__status',
                            'data-status': cube.playable ? 'playable' : 'tracked-preview',
                          },
                          cube.playable
                            ? `Playable · ${String(cube.compiledCount)}/${String(cube.cardCount)} Native`
                            : `${String(cube.compiledCount)}/${String(cube.cardCount)} Compiled (${String(cube.coveragePct)}%)`,
                        ),
                        deckColorPips(cube.colors),
                      ),
                      h(
                        'div',
                        { className: 'mtg-cube-card__hero-bottom' },
                        h(
                          'span',
                          {
                            className: 'mtg-cube-card__tag',
                            'data-badge': 'power-level',
                            'data-power-level': powerLevelSlug(cube.powerLevel),
                          },
                          cube.powerLevel,
                        ),
                        h(
                          'span',
                          {
                            className: 'mtg-cube-card__tag',
                            'data-badge': 'origin',
                            'data-origin': originSlug,
                          },
                          cube.origin,
                        ),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'mtg-cube-card__body' },
                      h('h3', { className: 'mtg-cube-card__title' }, cube.name),
                      h(
                        'p',
                        { className: 'mtg-cube-card__meta' },
                        `${cube.creator} · ${String(cube.cardCount)} cards · ${String(cube.packRules.seats)} seats × ${String(cube.packRules.rounds)}×${String(cube.packRules.packSize)}`,
                      ),
                      h('p', { className: 'mtg-cube-card__blurb' }, cube.blurb),
                      h(
                        'div',
                        { className: 'mtg-cube-card__sets' },
                        ...cube.setsIncluded.slice(0, 8).map((code) =>
                          h(
                            'span',
                            {
                              key: code,
                              className: 'mtg-cube-set-chip',
                              ...(FAVORITE_SET_LOOKUP.has(code) ? { 'data-favorite': 'true' } : {}),
                            },
                            code,
                          ),
                        ),
                        cube.setsIncluded.length > 8
                          ? h(
                              'span',
                              { className: 'mtg-cube-set-chip' },
                              `+${String(cube.setsIncluded.length - 8)}`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        { className: 'mtg-cube-card__archetypes' },
                        h(
                          'span',
                          { className: 'mtg-cube-card__arch-label' },
                          `Archetypes (${String(cube.archetypes.length)}): `,
                        ),
                        cube.archetypes.map((arch) => `${arch.colors} ${arch.name}`).join(' · '),
                      ),
                      h(
                        'p',
                        { className: 'mtg-cube-card__build' },
                        `Expected build: ${String(cube.expectedBuild.targetDeckSize)} cards (${cube.expectedBuild.typicalLands})`,
                      ),
                      h(
                        'div',
                        { className: 'mtg-cube-card__actions' },
                        cube.playable && onSelectCube !== undefined
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn',
                                'data-variant': 'primary',
                                onClick: (): void => onSelectCube(cube.id),
                              },
                              isSelected ? 'Active Cube · Draft' : CUBE_DRAFT_CTA_LABEL,
                            )
                          : h(
                              'span',
                              { className: 'mtg-cube-card__inspect-only' },
                              cube.explorable ? 'Inspect & explore pool' : 'Tracked catalog preview',
                            ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'mtg-btn',
                            onClick: (): void => setInspectedCubeId(cube.id),
                          },
                          CUBE_ARCHETYPES_LABEL,
                        ),
                        cube.explorable && onExploreCards !== undefined
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn',
                                onClick: (): void => onExploreCards(cubePoolStem(cube.id)),
                              },
                              CUBE_EXPLORE_CARDS_LABEL,
                            )
                          : null,
                      ),
                    ),
                  );
                }),
              ),
            );
          }),
        ),
    inspectedCube === null
      ? null
      : h(CubeArchetypesSheet, {
          cube: inspectedCube,
          onClose: (): void => setInspectedCubeId(null),
          ...(onSelectCube === undefined ? {} : { onDraftCube: onSelectCube }),
          ...(onExploreCards === undefined ? {} : { onExploreCards }),
        }),
  );
}
