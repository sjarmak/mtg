// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { runPreparedHumanDraft } from '@mtg/draft-export';
import { hashSource, type UiRoute } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import {
  CUBE_CATALOG,
  CUBE_FAVORITE_SETS,
  CUBE_ORIGINS,
  CUBE_POWER_LEVELS,
  DEFAULT_CUBE_BROWSER_FILTERS,
  cubeById,
  cubePoolStem,
  filterCubes,
  prepareCubeDraft,
} from '../../src/lab/cube-catalog';
import { SET_INDEX_VERSION } from '../../src/lab/set-index';
import {
  CARDS_ALL_SETS,
  CARDS_FORMAT_POOLS_LABEL,
  CARDS_SET_LABEL,
  CardsRoute,
  type CardsLibrary,
} from '../../src/routes/CardsRoute';
import {
  CUBE_ARCHETYPES_LABEL,
  CUBE_BROWSER_TITLE,
  CUBE_DRAFT_CTA_LABEL,
  CUBE_EXPLORE_CARDS_LABEL,
  CubeBrowser,
} from '../../src/routes/draft/CubeBrowser';
import { DRAFT_CUBES_LABEL, DRAFT_NEW_LABEL } from '../../src/routes/draft/DraftChooser';
import { DraftRoute } from '../../src/routes/DraftRoute';
import { PlayLibrary } from '../../src/routes/play/PlayLibrary';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';

interface ElementLike {
  readonly getAttribute: (name: string) => string | null;
  readonly textContent: string | null;
}

const attr = (node: unknown, name: string): string | null => (node as ElementLike).getAttribute(name);

function setHash(next: string): void {
  const source = hashSource();
  if (source !== null) source.location.hash = next;
}

function makeSnapshot(): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [
      {
        stem: 'rtr',
        name: 'Return to Ravnica',
        code: 'RTR',
        what: 'Limited',
        cardCount: EXAMPLE_CARDS.length,
        reduced: false,
        origin: 'official',
        setUrl: 'sets/rtr/set.json',
        nativeLimitedModes: ['draft', 'sealed'],
      },
    ],
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    commanderTable: null,
    hasLegacyCube: true,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set(),
    fallbackCards: EXAMPLE_CARDS,
    fallbackSetReady: true,
    fallbackSetName: 'Return to Ravnica',
    fallbackSetCode: 'RTR',
  };
}

function setupShellFetch(): void {
  vi.stubGlobal('fetch', (url: string) => {
    const body =
      url === 'index.json'
        ? {
            formatVersion: SET_INDEX_VERSION,
            selected: 'rtr',
            sets: [
              {
                stem: 'rtr',
                name: 'Return to Ravnica',
                code: 'RTR',
                what: 'test fixture',
                cardCount: EXAMPLE_CARDS.length,
                reduced: false,
                origin: 'official',
                setUrl: 'rtr.json',
                nativeLimitedModes: ['draft', 'sealed'],
              },
            ],
          }
        : url === 'rtr.json'
          ? { set: { code: 'RTR', name: 'Return to Ravnica' }, cards: EXAMPLE_CARDS }
          : null;
    return Promise.resolve({
      ok: body !== null,
      status: body === null ? 404 : 200,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    });
  });
}

beforeEach(() => {
  localStorage.clear();
  setHash('#/play');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Popular Cubes catalog, filtering, and singleton drafting', () => {
  it('covers all power levels, origins, favorite sets, and archetype/build overviews', () => {
    expect(CUBE_CATALOG).toHaveLength(7);

    for (const powerLevel of CUBE_POWER_LEVELS) {
      if (powerLevel === 'All') continue;
      const matches = filterCubes(CUBE_CATALOG, { ...DEFAULT_CUBE_BROWSER_FILTERS, powerLevel });
      expect(matches.length, `Expected at least 1 cube for power level ${powerLevel}`).toBeGreaterThanOrEqual(
        1,
      );
    }

    for (const origin of CUBE_ORIGINS) {
      if (origin === 'All') continue;
      const matches = filterCubes(CUBE_CATALOG, { ...DEFAULT_CUBE_BROWSER_FILTERS, origin });
      expect(matches.length, `Expected at least 1 cube for origin ${origin}`).toBeGreaterThanOrEqual(1);
    }

    for (const setCode of CUBE_FAVORITE_SETS) {
      const matches = filterCubes(CUBE_CATALOG, { ...DEFAULT_CUBE_BROWSER_FILTERS, setCode });
      expect(matches.length, `Expected at least 1 cube including ${setCode}`).toBeGreaterThanOrEqual(1);
    }

    for (const cube of CUBE_CATALOG) {
      expect(cube.archetypes.length).toBeGreaterThanOrEqual(4);
      expect(cube.expectedBuild.targetDeckSize).toBe(40);
      expect(cube.expectedBuild.typicalLands.length).toBeGreaterThan(0);
      expect(cube.expectedBuild.curveNotes.length).toBeGreaterThan(0);
      for (const arch of cube.archetypes) {
        expect(arch.payoffs.length).toBeGreaterThanOrEqual(3);
        expect(arch.expectedCurve.length).toBeGreaterThan(0);
        expect(arch.gameplan.length).toBeGreaterThan(0);
      }
    }

    const searchRes = filterCubes(CUBE_CATALOG, {
      ...DEFAULT_CUBE_BROWSER_FILTERS,
      query: 'Sphinx',
    });
    expect(searchRes.some((cube) => cube.id === 'taproom-classics-cube')).toBe(true);
  });

  it.each(['taproom-classics-cube', 'taproom-pauper-classics-cube', 'legacy-cube-2021-08'] as const)(
    'prepares a singleton 8-seat 3x15 pod draft for %s with 360 unique cards across all packs',
    (cubeId) => {
      const cube = cubeById(cubeId)!;
      expect(cube.playable).toBe(true);
      const prepared = prepareCubeDraft(cube.cards, { seed: `cube-test/${cubeId}` });
      expect(prepared.seats).toBe(8);
      expect(prepared.rounds).toBe(3);

      const seenInPod = new Set<string>();
      for (let round = 1; round <= 3; round += 1) {
        for (let seat = 0; seat < 8; seat += 1) {
          const deal = prepared.context.openPackForRound(
            round,
            `${prepared.context.seed}/pack/${round}/${seat}`,
          );
          expect(deal.cards).toHaveLength(15);
          for (const card of deal.cards) {
            expect(seenInPod.has(card.id)).toBe(false);
            seenInPod.add(card.id);
          }
        }
      }
      expect(seenInPod.size).toBe(360);

      const started = runPreparedHumanDraft(prepared);
      expect(started.nextPick?.cards).toHaveLength(15);
    },
  );
});

describe('CubeBrowser & DraftChooser UI', () => {
  it('filters cubes by power level, origin, sets included, and inspects archetypes & builds', () => {
    const onSelectCube = vi.fn();
    const onExploreCards = vi.fn();
    render(h(CubeBrowser, { onSelectCube, onExploreCards }));

    expect(screen.getByRole('region', { name: CUBE_BROWSER_TITLE })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Taproom Curated cubes' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'MTGO Official cubes' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Community cubes' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Taproom Classics Cube' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'MTGO Legacy Cube (August 2021)' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Taproom Pauper Classics Cube' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'MTGO Vintage Cube (Holiday Edition)' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'The Pauper Cube' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'The Spooty Peasant Cube (2026 3.0)' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Jank Diver Peasant Cube' })).toBeTruthy();

    // Filter by Power level: Pauper
    const powerGroup = screen.getByRole('group', { name: 'Power level' });
    fireEvent.click(within(powerGroup).getByRole('button', { name: 'Pauper' }));
    expect(screen.getByRole('article', { name: 'Taproom Pauper Classics Cube' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'The Pauper Cube' })).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'MTGO Vintage Cube (Holiday Edition)' })).toBeNull();

    // Filter by Origin: Community
    const originGroup = screen.getByRole('group', { name: 'Origin' });
    fireEvent.click(within(originGroup).getByRole('button', { name: 'Community' }));
    expect(screen.getByRole('article', { name: 'The Pauper Cube' })).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Taproom Pauper Classics Cube' })).toBeNull();

    // Reset and filter by favorite set RTR + Taproom Curated
    fireEvent.click(screen.getByRole('button', { name: 'Reset cube filters' }));
    const setsGroup = screen.getByRole('group', { name: 'Sets included' });
    fireEvent.click(within(setsGroup).getByRole('button', { name: 'RTR' }));
    fireEvent.click(within(originGroup).getByRole('button', { name: 'Taproom Curated' }));
    const classicsCard = screen.getByRole('article', { name: 'Taproom Classics Cube' });
    expect(classicsCard).toBeTruthy();

    // Inspect Archetypes & Builds dialog
    fireEvent.click(within(classicsCard).getByRole('button', { name: CUBE_ARCHETYPES_LABEL }));
    const dialog = screen.getByRole('dialog', {
      name: /Taproom Classics Cube — Archetypes & Expected Builds/i,
    });
    expect(within(dialog).getByText('Expected builds')).toBeTruthy();
    expect(within(dialog).getByText('Supported archetypes')).toBeTruthy();
    expect(within(dialog).getByText(/Azorius Tempo & Control/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Explore cube cards & Draft Cube CTAs
    fireEvent.click(within(classicsCard).getByRole('button', { name: CUBE_EXPLORE_CARDS_LABEL }));
    expect(onExploreCards).toHaveBeenCalledWith('pool:cube:taproom-classics-cube');

    fireEvent.click(within(classicsCard).getByRole('button', { name: CUBE_DRAFT_CTA_LABEL }));
    expect(onSelectCube).toHaveBeenCalledWith('taproom-classics-cube');
  });

  it('opens CubeBrowser from DraftRoute when clicking Cubes', () => {
    const onSelectCube = vi.fn();
    const onExploreCubeCards = vi.fn();
    render(
      h(DraftRoute, {
        set: { status: 'ready', cards: EXAMPLE_CARDS },
        params: {},
        onSetParams: vi.fn(),
        onSelectCube,
        onExploreCubeCards,
      }),
    );

    const cubesBtn = screen.getByRole('button', { name: DRAFT_CUBES_LABEL });
    fireEvent.click(cubesBtn);
    expect(attr(cubesBtn, 'aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: CUBE_BROWSER_TITLE })).toBeTruthy();
  });
});

describe('CardsRoute & LabApp cube integration (#/cards?set=pool:cube:* and #/play/draft?cube=*)', () => {
  it('isolates pool:cube:* pools from All kernel sets and supports exploring and jumping back to Draft', async () => {
    setupShellFetch();
    setHash('#/cards?set=pool%3Acube%3Ataproom-classics-cube');
    const first = render(h(LabApp, { cards: EXAMPLE_CARDS, setIndexUrl: 'index.json', nativeOnly: true }));

    const pageHeadText = (): string =>
      (
        first.container as unknown as {
          querySelector(selector: string): ElementLike | null;
        }
      ).querySelector('.mtg-page-head')?.textContent ?? '';
    await waitFor(() => {
      expect(pageHeadText()).toContain('Taproom Classics Cube');
    });
    expect(pageHeadText()).toContain('360/360 compiled');
    const backToPlay = screen.getByRole('link', { name: 'Play Taproom Classics Cube' });
    expect(attr(backToPlay, 'href')).toBe('#/play/draft?cube=taproom-classics-cube');
    first.unmount();

    // Verify CardsRoute keeps pool:cube:* isolated from CARDS_ALL_SETS
    const classics = cubeById('taproom-classics-cube')!;
    const library: CardsLibrary = {
      selected: 'rtr',
      sets: [
        { stem: 'rtr', name: 'Return to Ravnica', origin: 'official', cards: EXAMPLE_CARDS },
        {
          stem: cubePoolStem(classics.id),
          name: classics.name,
          origin: 'custom',
          kind: 'format-pool',
          cardCount: classics.cards.length,
          subtitle: '360/360 compiled',
          playHref: '#/play/draft?cube=taproom-classics-cube',
          cards: classics.cards,
        },
      ],
    };
    const routeAll: UiRoute = { mode: 'cards', sub: 'gallery', params: { set: CARDS_ALL_SETS } };
    const { unmount } = render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        library,
        route: routeAll,
        onSetParams: vi.fn(),
        pageSize: 60,
      }),
    );
    const setSelect = screen.getByRole('combobox', { name: CARDS_SET_LABEL }) as unknown as {
      querySelector(selector: string): unknown;
    };
    expect(setSelect.querySelector(`optgroup[label="${CARDS_FORMAT_POOLS_LABEL}"]`)).toBeTruthy();
    expect(screen.queryByText('Geist of Saint Traft')).toBeNull();
    unmount();
  });

  it(
    'immediately opens Draft pack 1, pick 1 when clicking Draft Cube inside Cubes browser',
    { timeout: 15_000 },
    async () => {
      setupShellFetch();
      setHash('#/play/draft?view=cubes');
      render(h(LabApp, { cards: EXAMPLE_CARDS, setIndexUrl: 'index.json', nativeOnly: true }));

      const card = await screen.findByRole('article', { name: 'Taproom Classics Cube' });
      fireEvent.click(within(card).getByRole('button', { name: CUBE_DRAFT_CTA_LABEL }));

      const packRegion = await screen.findByRole('group', { name: /Draft pack 1, pick 1/i });
      expect(packRegion).toBeTruthy();
    },
  );

  it(
    'launches native 8-seat 3x15 Cube Draft for Legacy Cube 2021 and Taproom Classics Cube',
    { timeout: 15_000 },
    async () => {
      setupShellFetch();
      setHash('#/play/draft?cube=legacy-cube-2021-08');
      render(h(LabApp, { cards: EXAMPLE_CARDS, setIndexUrl: 'index.json', nativeOnly: true }));

      const newDraftBtn = await screen.findByRole('button', { name: DRAFT_NEW_LABEL });
      fireEvent.click(newDraftBtn);

      const packRegion = await screen.findByRole('group', { name: /Draft pack 1, pick 1/i });
      expect(packRegion).toBeTruthy();
    },
  );

  it('surfaces cubes, archetypes, expected builds, and Explore cube cards inside PlayLibrary', () => {
    const onLaunch = vi.fn();
    const onExploreCards = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch, onExploreCards }));

    const categoriesGroup = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'Draft & Sealed' }));

    expect(screen.getByRole('region', { name: CUBE_BROWSER_TITLE })).toBeTruthy();
    const taproomCard = screen.getByRole('button', { name: /Taproom Classics Cube/i });
    fireEvent.click(taproomCard);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Expected Builds')).toBeTruthy();
    expect(within(dialog).getByText('Supported Archetypes')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: CUBE_EXPLORE_CARDS_LABEL }));
    expect(onExploreCards).toHaveBeenCalledWith('pool:cube:taproom-classics-cube');
  });
});
