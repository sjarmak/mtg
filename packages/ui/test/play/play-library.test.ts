// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import {
  BATTLE_BOX_LANDS,
  botSeat,
  choose,
  createSession,
  humanSeat,
  type GameSetup,
  type Seat,
} from '@mtg/kernel';
import { greedyBot } from '@mtg/sim';
import { DEFAULT_SUBS, SUB_LABELS, UI_SUBS, hashSource, parseHash, routeAt } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import { BEN_STARK_BATTLE_BOX_STEM, TAPROOM_BATTLE_BOX_STEM } from '../../src/lab/battle-box';
import type { CompiledHistoricalDecks } from '../../src/lab/historical-decks';
import { NATIVE_CONSTRUCTED_FORMATS } from '../../src/lab/native-constructed';
import {
  PlayLibrary,
  PLAY_LIBRARY_CLASSIC_SHELF,
  PLAY_LIBRARY_FILTERS_TOGGLE,
  PLAY_LIBRARY_HEADING,
  PLAY_LIBRARY_QUICK_BAND,
  PLAY_LIBRARY_SAVES_COLLAPSED_KEY,
  PLAY_LIBRARY_TRACKED_TOGGLE,
} from '../../src/routes/play/PlayLibrary';
import { getMatchupBriefing, MATCHUP_BRIEFINGS } from '../../src/routes/play/play-library-briefings';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import {
  clearLastMatchup,
  PLAY_LIBRARY_LAST_MATCHUP_KEY,
  readLastMatchup,
} from '../../src/routes/play/play-library-history';
import {
  DRAFT_SESSION_KEY,
  draftBuildStorageKey,
  isDraftSessionComplete,
  readDraftSession,
} from '../../src/routes/draft/draft-session';
import {
  listNativeMatches,
  nativeMatchCheckpointKey,
  readNativeMatch,
  saveNativeMatch,
} from '../../src/routes/printed/native-saved-decks';
import { DEFAULT_AUTO_PASS } from '@mtg/kernel';
import { saveCheckpoint } from '../../src/routes/play/local-checkpoint';
import { withLaunchSeed } from '../../src/routes/play/play-library-history';
import { readSealedSession, SEALED_SESSION_KEY } from '../../src/routes/play/sealed-session';
import {
  DRAFT_SESSION_SOURCE_KEY,
  SEALED_SESSION_SOURCE_KEY,
  writeDraftSessionSource,
  writeSealedSessionSource,
  type PlayLibraryDeviceSnapshot,
} from '../../src/routes/play/play-library-model';
import {
  SAVED_GAME_SCHEMA_VERSION,
  listSavedGameRecords,
  saveLocalGameRecord,
  savedGameId,
} from '../../src/replay/saved-games';
import { uiStyleSheet } from '../../src/styles/index';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';

function attr(node: unknown, name: string): string | null {
  return (node as { readonly getAttribute: (key: string) => string | null }).getAttribute(name);
}

function clearHash(): void {
  const source = hashSource();
  if (source !== null) source.location.hash = '#/play';
}

function makeHistoricalBundle(): CompiledHistoricalDecks {
  const plains = { ...BASIC_LANDS[0]!, id: 'his-1-plains' };
  const island = { ...BASIC_LANDS[1]!, id: 'his-2-island' };
  const swamp = { ...BASIC_LANDS[2]!, id: 'his-3-swamp' };
  const mountain = { ...BASIC_LANDS[3]!, id: 'his-4-mountain' };
  const forest = { ...BASIC_LANDS[4]!, id: 'his-5-forest' };
  const sixty = (id: string) => Array<string>(60).fill(id);
  const fifteen = (id: string) => Array<string>(15).fill(id);

  return {
    version: 1,
    contentCode: `historical-decks-${'d'.repeat(64)}`,
    cards: [plains, island, swamp, mountain, forest],
    cohorts: [
      {
        id: 'pt-ktk-2014',
        format: 'standard',
        name: 'Pro Tour Khans of Tarkir 2014 Top 8',
        eraLabel: 'THS–KTK Standard (2014)',
        sets: ['THS', 'BNG', 'JOU', 'M15', 'KTK'],
        banlistNotes: 'October 2014 THS–KTK Standard.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=8346&f=ST',
        eventDate: '2014-10-12',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          {
            id: 'pt-ktk-2014-247645',
            name: 'PT KTK 2014 #1 — Ari Lax (Abzan Midrange)',
            archetype: 'Abzan Midrange',
            player: 'Ari Lax',
            placement: '1',
            eventId: 'pt-ktk-2014',
            eventDate: '2014-10-12',
            sourceUrl: 'https://www.mtgtop8.com/event?e=8346&d=247645&f=ST',
            colors: ['W', 'B', 'G'],
            mainboard: [
              { name: 'Plains', count: 20 },
              { name: 'Swamp', count: 20 },
              { name: 'Forest', count: 20 },
            ],
            sideboard: [{ name: 'Swamp', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: [
              ...Array<string>(20).fill(plains.id),
              ...Array<string>(20).fill(swamp.id),
              ...Array<string>(20).fill(forest.id),
            ],
            sideboardCardIds: fifteen(swamp.id),
          },
          {
            id: 'pt-ktk-2014-247650',
            name: 'PT KTK 2014 #2 — Shaun McLaren (Jeskai Tempo)',
            archetype: 'Jeskai Tempo',
            player: 'Shaun McLaren',
            placement: '2',
            eventId: 'pt-ktk-2014',
            eventDate: '2014-10-12',
            sourceUrl: 'https://www.mtgtop8.com/event?e=8346&d=247650&f=ST',
            colors: ['U', 'R', 'W'],
            mainboard: [
              { name: 'Island', count: 20 },
              { name: 'Mountain', count: 20 },
              { name: 'Plains', count: 20 },
            ],
            sideboard: [{ name: 'Mountain', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: [
              ...Array<string>(20).fill(island.id),
              ...Array<string>(20).fill(mountain.id),
              ...Array<string>(20).fill(plains.id),
            ],
            sideboardCardIds: fifteen(mountain.id),
          },
        ],
      },
      {
        id: 'gp-miami-2013',
        format: 'standard',
        name: 'Grand Prix Miami 2013 Top 8',
        eraLabel: 'ISD–RTR / M13 Standard (2013)',
        sets: ['ISD', 'DKA', 'AVR', 'M13', 'RTR', 'GTC', 'DGM'],
        banlistNotes: 'June 2013 ISD–RTR Standard.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=5241&f=ST',
        eventDate: '2013-06-30',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          {
            id: 'gp-miami-2013-230045',
            name: 'GP Miami 2013 #1 — Reid Duke (Jund Midrange)',
            archetype: 'Jund Midrange',
            player: 'Reid Duke',
            placement: '1',
            eventId: 'gp-miami-2013',
            eventDate: '2013-06-30',
            sourceUrl: 'https://www.mtgtop8.com/event?e=5241&d=230045&f=ST',
            colors: ['B', 'R', 'G'],
            mainboard: [{ name: 'Forest', count: 60 }],
            sideboard: [{ name: 'Swamp', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: sixty(forest.id),
            sideboardCardIds: fifteen(swamp.id),
          },
          {
            id: 'gp-miami-2013-230039',
            name: 'GP Miami 2013 #2 — Josh McClain (Reanimator)',
            archetype: 'Reanimator',
            player: 'Josh McClain',
            placement: '2',
            eventId: 'gp-miami-2013',
            eventDate: '2013-06-30',
            sourceUrl: 'https://www.mtgtop8.com/event?e=5241&d=230039&f=ST',
            colors: ['W', 'B', 'G'],
            mainboard: [{ name: 'Swamp', count: 60 }],
            sideboard: [{ name: 'Plains', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: sixty(swamp.id),
            sideboardCardIds: fifteen(plains.id),
          },
        ],
      },
      {
        id: 'caw-blade-2011',
        format: 'standard',
        name: '2011 Caw-Blade Standard',
        eraLabel: 'ZEN–NPH Standard (2011)',
        sets: ['ZEN', 'WWK', 'ROE', 'M11', 'SOM', 'MBS', 'NPH'],
        banlistNotes: 'Pre-June 2011 ZEN–NPH Standard.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=1016&f=ST',
        eventDate: '2011-02-13',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          {
            id: 'pt-paris-2011-209238',
            name: 'PT Paris 2011 #1 — Ben Stark (Mystic Caw Go)',
            archetype: 'Mystic Caw Go',
            player: 'Ben Stark',
            placement: '1',
            eventId: 'pt-paris-2011',
            eventDate: '2011-02-13',
            sourceUrl: 'https://www.mtgtop8.com/event?e=1016&d=209238&f=ST',
            colors: ['W', 'U'],
            mainboard: [{ name: 'Island', count: 60 }],
            sideboard: [{ name: 'Plains', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: sixty(island.id),
            sideboardCardIds: fifteen(plains.id),
          },
          {
            id: 'pt-paris-2011-209239',
            name: 'PT Paris 2011 #2 — Paul Rietzl (Boros Landfall)',
            archetype: 'Boros Landfall',
            player: 'Paul Rietzl',
            placement: '2',
            eventId: 'pt-paris-2011',
            eventDate: '2011-02-13',
            sourceUrl: 'https://www.mtgtop8.com/event?e=1016&d=209239&f=ST',
            colors: ['R', 'W'],
            mainboard: [{ name: 'Mountain', count: 60 }],
            sideboard: [{ name: 'Plains', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: sixty(mountain.id),
            sideboardCardIds: fifteen(plains.id),
          },
        ],
      },
      {
        id: 'worlds-xxvi-2020',
        format: 'standard',
        name: 'Magic World Championship XXVI (2020)',
        eraLabel: 'GRN–THB Standard (2020)',
        sets: ['GRN', 'RNA', 'WAR', 'M20', 'ELD', 'THB'],
        banlistNotes: 'February 2020 Standard.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=24646&f=ST',
        eventDate: '2020-02-16',
        totalDecks: 1,
        completeMainDecks: 0,
        completeFullDecks: 0,
        topMissingCards: [
          {
            name: 'test-missing-worlds-card',
            decksBlocked: 1,
            totalCopies: 4,
            reason: 'absent-from-catalog',
            blockers: ['absent-from-catalog'],
          },
        ],
        decks: [
          {
            id: 'worlds-xxvi-2020-372289',
            name: 'Worlds XXVI 2020 #1 — Paulo Vitor Damo da Rosa (UW Control)',
            archetype: 'UW Control',
            player: 'Paulo Vitor Damo da Rosa',
            placement: '1',
            eventId: 'worlds-xxvi-2020',
            eventDate: '2020-02-16',
            sourceUrl: 'https://www.mtgtop8.com/event?e=24646&d=372289&f=ST',
            colors: ['W', 'U'],
            mainboard: [
              { name: 'Plains', count: 56 },
              { name: 'test-missing-worlds-card', count: 4 },
            ],
            sideboard: [{ name: 'Island', count: 15 }],
            compiledMain: 56,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: false,
            completeFull: false,
            missingCards: [
              {
                name: 'test-missing-worlds-card',
                count: 4,
                zone: 'mainboard',
                reason: 'absent-from-catalog',
                blockers: ['absent-from-catalog'],
              },
            ],
            cardIds: [],
            sideboardCardIds: [],
          },
        ],
      },
      {
        id: 'pt-frf-2015-modern',
        format: 'modern',
        name: 'Pro Tour Fate Reforged 2015 Top 8 (Modern)',
        eraLabel: 'Modern 2012–2016',
        sets: ['8ED', 'ZEN', 'SOM', 'ISD', 'RTR', 'KTK', 'FRF'],
        banlistNotes: 'February 2015 Modern.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=9064&f=MO',
        eventDate: '2015-02-08',
        totalDecks: 1,
        completeMainDecks: 0,
        completeFullDecks: 0,
        topMissingCards: [
          {
            name: 'test-missing-modern-staple',
            decksBlocked: 1,
            totalCopies: 4,
            reason: 'absent-from-catalog',
            blockers: ['absent-from-catalog'],
          },
        ],
        decks: [
          {
            id: 'pt-frf-2015-251633',
            name: 'PT FRF 2015 #1 — Antonio Del Moral León (Twin Exarch)',
            archetype: 'Twin Exarch',
            player: 'Antonio Del Moral León',
            placement: '1',
            eventId: 'pt-frf-2015',
            eventDate: '2015-02-08',
            sourceUrl: 'https://www.mtgtop8.com/event?e=9064&d=251633&f=MO',
            colors: ['U', 'R'],
            mainboard: [
              { name: 'Island', count: 56 },
              { name: 'test-missing-modern-staple', count: 4 },
            ],
            sideboard: [{ name: 'Mountain', count: 15 }],
            compiledMain: 56,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: false,
            completeFull: false,
            missingCards: [
              {
                name: 'test-missing-modern-staple',
                count: 4,
                zone: 'mainboard',
                reason: 'absent-from-catalog',
                blockers: ['absent-from-catalog'],
              },
            ],
            cardIds: [],
            sideboardCardIds: [],
          },
        ],
      },
    ],
  };
}

function makeSnapshot(overrides: Partial<PlayLibraryDeviceSnapshot> = {}): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [
      {
        stem: 'isd',
        name: 'Innistrad',
        code: 'ISD',
        what: 'Native Limited & Constructed',
        cardCount: 249,
        reduced: false,
        origin: 'official',
        nativeLimitedModes: ['draft', 'sealed'],
        nativeConstructedInventoryUrl: 'sets/isd/native-constructed-inventory.json',
        setUrl: 'sets/isd/set.json',
      },
      {
        stem: 'ktk',
        name: 'Khans of Tarkir',
        code: 'KTK',
        what: 'Native Limited',
        cardCount: 269,
        reduced: false,
        origin: 'official',
        nativeLimitedModes: ['draft', 'sealed'],
        setUrl: 'sets/ktk/set.json',
      },
    ],
    printedFormats: [],
    compiledMomir: {
      version: 1,
      contentCode: `momir-${'a'.repeat(64)}`,
      creatures: 10,
      cards: EXAMPLE_CARDS.filter(
        (card): card is Extract<(typeof EXAMPLE_CARDS)[number], { kind: 'creature' }> =>
          card.kind === 'creature',
      ),
      jhoiraCards: EXAMPLE_CARDS.filter((card) => card.kind === 'instant' || card.kind === 'sorcery'),
    },
    compiledBattleBox: {
      version: 1,
      presets: [
        {
          id: TAPROOM_BATTLE_BOX_STEM,
          name: 'Taproom Battle Box',
          subtitle: 'Shared spell-only library',
          description: 'Quick 4-card opening hand Battle Box.',
          compiledCount: 40,
          totalCount: 40,
          contentCode: `battle-box-${'b'.repeat(64)}`,
          cards: Array.from(
            { length: 40 },
            (_, index) => EXAMPLE_CARDS[index % EXAMPLE_CARDS.length]!,
          ).filter((card) => card.kind !== 'land'),
        },
        {
          id: BEN_STARK_BATTLE_BOX_STEM,
          name: 'Ben Stark Battle Box',
          subtitle: 'Classic Battle Box',
          description: 'Partial compiled classic pool.',
          compiledCount: 24,
          totalCount: 60,
          contentCode: `battle-box-${'c'.repeat(64)}`,
          cards: Array.from(
            { length: 24 },
            (_, index) => EXAMPLE_CARDS[index % EXAMPLE_CARDS.length]!,
          ).filter((card) => card.kind !== 'land'),
        },
      ],
      lands: [...BATTLE_BOX_LANDS],
    },
    compiledHistoricalDecks: makeHistoricalBundle(),
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set(['isd', 'ktk', 'roe', 'rtr', 'lrw', 'akh-hou', 'kld-aer', 'dis']),
    ...overrides,
  };
}

beforeEach(() => {
  clearHash();
  localStorage.clear();
  clearLastMatchup();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  clearLastMatchup();
});

describe('Play navigation defaults to Browse while preserving all 6 existing sub-tabs', () => {
  it('places library (Browse) first in UI_SUBS.play and sets it as DEFAULT_SUBS.play', () => {
    expect(UI_SUBS.play).toEqual([
      'library',
      'constructed',
      'draft',
      'sealed',
      'commander',
      'momir',
      'battle-box',
    ]);
    expect(DEFAULT_SUBS.play).toBe('library');
    expect(SUB_LABELS.library).toBe('Browse');
    expect(parseHash('#/play')).toEqual(routeAt('play', 'library'));
    expect(parseHash('#/play/constructed')).toEqual(routeAt('play', 'constructed'));
  });

  it('opens LabApp on Play -> Browse by default while keeping all 6 Play sub-tabs accessible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS }));
    expect(await screen.findByRole('heading', { name: PLAY_LIBRARY_HEADING })).toBeTruthy();
    const subsNav = screen.getByRole('navigation', { name: 'Play sections' });
    for (const label of ['Browse', 'Constructed', 'Draft', 'Sealed', 'Commander', 'Momir', 'Battle Box']) {
      expect(within(subsNav).getByRole('link', { name: label })).toBeTruthy();
    }
  });
});

describe('PlayLibrary shelves, format & era filters, and tracked toggle', () => {
  it('features authentic Tournament Classics ahead of Set Theme Decks and gates incomplete archives', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    // Featured classic shelf showcases real tournament matchups first, NOT set theme decks
    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    expect(
      within(classicShelf).getByRole('article', { name: /PT Khans of Tarkir 2014 Finals featured setup/i }),
    ).toBeTruthy();
    expect(
      within(classicShelf).getByRole('article', {
        name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i,
      }),
    ).toBeTruthy();
    expect(
      within(classicShelf).getByRole('article', {
        name: /PT Paris 2011 Finals — Caw-Blade vs Boros featured setup/i,
      }),
    ).toBeTruthy();
    // Set Theme Decks sit on their own shelf rather than Play a Classic
    expect(
      within(classicShelf).queryByRole('article', { name: /Innistrad \(ISD\) featured setup/i }),
    ).toBeNull();
    const setThemeShelf = screen.getByRole('region', { name: 'Set Theme Decks' });
    expect(within(setThemeShelf).getByRole('button', { name: /Innistrad \(ISD\)/i })).toBeTruthy();

    // Non-bundled / incomplete archive cohorts must NOT appear in default view
    expect(screen.queryByRole('button', { name: /The Lord of the Rings/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Final Fantasy/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reality Fracture/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Magic World Championship XXVI/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pro Tour Fate Reforged 2015/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /4-Player Commander Pod/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Simic Graft/i })).toBeNull();

    // Empty Continue strip is hidden completely when no saves, last matchup, or active tour exist
    expect(screen.queryByRole('region', { name: PLAY_LIBRARY_QUICK_BAND })).toBeNull();

    // Playable cards omit redundant "Playable on this device" visual badges
    expect(screen.queryByText('Playable on this device')).toBeNull();

    // Toggle "Show tracked / upcoming" ON inside the compact Filters drawer
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    const toggle = screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE });
    expect(attr(toggle, 'aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(attr(toggle, 'aria-pressed')).toBe('true');

    expect(
      screen.getByRole('button', { name: /The Lord of the Rings.*Tracked · Not Bundled/i }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Final Fantasy.*Tracked · Not Bundled/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Reality Fracture.*Tracked · Not Bundled/i })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Magic World Championship XXVI.*Tracked · 0\/1 complete/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Pro Tour Fate Reforged 2015.*Tracked · 0\/1 complete/i }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /4-Player Commander Pod.*4P Pod Pending/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Simic Graft.*Compiled · Unqualified/i })).toBeTruthy();
  });

  it('filters cleanly by Category, contextual Era, Play style, and Supported mode', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    // Single-row Category strip separates Classics, Set Themes, Draft & Sealed, Quick Modes
    const categoriesGroup = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'Classics' }));
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Innistrad \(ISD\)/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Momir Basic/i })).toBeNull();

    // Contextual Era row appears right beneath Classics
    const classicErasGroup = screen.getByRole('group', { name: 'Classic eras' });
    expect(within(classicErasGroup).getByRole('button', { name: '2014 THS–KTK' })).toBeTruthy();

    // Active-filter strip, removable chip, and Reset filters
    const activeStrip = screen.getByRole('region', { name: 'Active filters' });
    expect(within(activeStrip).getByText(/Showing \d+ of \d+ playable/i)).toBeTruthy();
    expect(
      within(activeStrip).getByRole('button', { name: 'Remove Category filter: Classics' }),
    ).toBeTruthy();
    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    const classicCountNode = within(classicShelf).getByLabelText('Play a Classic count') as unknown as {
      readonly textContent: string | null;
    };
    expect(Number(classicCountNode.textContent)).toBeGreaterThanOrEqual(3);
    expect(screen.queryByRole('region', { name: 'Draft & Sealed' })).toBeNull();

    fireEvent.click(within(activeStrip).getByRole('button', { name: 'Reset filters' }));
    expect(screen.queryByRole('region', { name: 'Active filters' })).toBeNull();

    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'Set Themes' }));
    expect(screen.getByRole('button', { name: /Innistrad \(ISD\)/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeNull();

    // Secondary filters inside the compact Filters drawer narrow cleanly
    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    const eraGroup = screen.getByRole('group', { name: 'Era' });
    fireEvent.click(within(eraGroup).getByRole('button', { name: '2014 THS–KTK' }));
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /GP Miami 2013 Finals/i })).toBeNull();

    fireEvent.click(within(eraGroup).getByRole('button', { name: '2011 Caw-Blade' }));
    expect(screen.getByRole('article', { name: /PT Paris 2011 Finals/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeNull();

    fireEvent.click(within(eraGroup).getByRole('button', { name: '2011–2017 Classics' }));
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.getByRole('article', { name: /Innistrad \(ISD\) Draft/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Taproom Battle Box/i })).toBeNull();

    // Play style and Supported mode still work cleanly
    fireEvent.click(within(eraGroup).getByRole('button', { name: 'All' }));
    const styleGroup = screen.getByRole('group', { name: 'Play style' });
    fireEvent.click(within(styleGroup).getByRole('button', { name: 'Vanguard' }));
    expect(screen.getByRole('button', { name: /Momir Basic/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /Innistrad \(ISD\) Draft/i })).toBeNull();

    fireEvent.click(within(styleGroup).getByRole('button', { name: 'All' }));
    const modeGroup = screen.getByRole('group', { name: 'Supported mode' });
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'Sealed' }));
    expect(screen.getByRole('button', { name: /Innistrad \(ISD\) Sealed/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /Innistrad \(ISD\) Draft/i })).toBeNull();

    // Modern Classics tracked cohort appears cleanly under Classics + Modern 2012-2016 when tracked toggle is on
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }));
    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'Classics' }));
    fireEvent.click(within(eraGroup).getByRole('button', { name: 'Modern 2012–2016' }));
    expect(screen.getByRole('button', { name: /Pro Tour Fate Reforged 2015/i })).toBeTruthy();
  });
});

describe('PlayLibrary inline detail sheet, tournament inspection, launch, resume, and disabled guards', () => {
  it('preserves active filters, tracked toggle, and browse scroll position across sheet open/close', () => {
    const { container } = render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));
    const scroller = (
      container as unknown as { querySelector: (s: string) => { scrollTop: number } }
    ).querySelector('.mtg-lib-scroll');
    scroller.scrollTop = 340;

    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }));
    const eraGroup = screen.getByRole('group', { name: 'Era' });
    fireEvent.click(within(eraGroup).getByRole('button', { name: '2011–2017 Classics' }));

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Innistrad (ISD) Draft' }));
    const dialog = screen.getByRole('dialog', { name: /Innistrad \(ISD\) Draft details/i });
    expect(within(dialog).getByText('Booster Pack Recipe')).toBeTruthy();
    expect(within(dialog).getByText('Double-Faced Card')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(scroller.scrollTop).toBe(340);
    expect(attr(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }), 'aria-pressed')).toBe(
      'true',
    );
    expect(attr(within(eraGroup).getByRole('button', { name: '2011–2017 Classics' }), 'aria-pressed')).toBe(
      'true',
    );
  });

  it('displays exact event, player, placement, date, 60+15 lists, and Swap Sides on featured Tournament Classics', () => {
    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch }));

    const ktkCard = screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals featured setup/i });
    expect(within(ktkCard).getByText('Pro Tour Khans of Tarkir · 2014-10-12')).toBeTruthy();
    expect(within(ktkCard).getByText('Ari Lax — Abzan Midrange (#1)')).toBeTruthy();
    expect(within(ktkCard).getByText('Shaun McLaren — Jeskai Tempo (#2)')).toBeTruthy();
    expect(
      within(ktkCard).getByRole('button', { name: 'Play as Ari Lax — Abzan Midrange (#1)' }),
    ).toBeTruthy();

    fireEvent.click(within(ktkCard).getByRole('button', { name: 'Swap sides' }));
    const swappedPlayBtn = within(ktkCard).getByRole('button', {
      name: 'Play as Shaun McLaren — Jeskai Tempo (#2)',
    });
    fireEvent.click(swappedPlayBtn);

    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'historical-match',
        cohortId: 'pt-ktk-2014',
        deckId: 'pt-ktk-2014-247650',
        opponentDeckId: 'pt-ktk-2014-247645',
      }),
      'bot',
    );

    // Inspect / Decklists opens detail sheet initialized to swapped decks with exact 60+15 lists and provenance
    fireEvent.click(within(ktkCard).getByRole('button', { name: 'Inspect PT Khans of Tarkir 2014 Finals' }));
    const dialog = screen.getByRole('dialog', { name: /PT Khans of Tarkir 2014 Finals details/i });
    const yourSelect = within(dialog).getByRole('combobox', { name: 'Your deck' }) as unknown as {
      value: string;
    };
    expect(yourSelect.value).toBe('pt-ktk-2014-247650');
    expect(within(dialog).getByText('60 cards')).toBeTruthy();
    expect(within(dialog).getByText('15 cards')).toBeTruthy();
    expect(within(dialog).getByText(/Shaun McLaren \(#2\) vs Ari Lax \(#1\)/i)).toBeTruthy();
    expect(within(dialog).getByText('2014-10-12')).toBeTruthy();
    expect(within(dialog).getByText('https://www.mtgtop8.com/event?e=8346&d=247650&f=ST')).toBeTruthy();
  });

  it('launches a historical tournament matchup directly offline from LabApp into LiveGame', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS, compiledHistoricalDecks: makeHistoricalBundle() }));
    const ktkCard = await screen.findByRole('article', {
      name: /PT Khans of Tarkir 2014 Finals featured setup/i,
    });
    fireEvent.click(within(ktkCard).getByRole('button', { name: /Play as Ari Lax/i }));
    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/constructed');
      expect(hashSource()?.location.hash).toContain('source=historical%3Apt-ktk-2014');
    });
    expect(await screen.findByRole('button', { name: 'Back to Play Library' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Keep/i }).length).toBeGreaterThan(0);
  });

  it('displays main + sideboard decklist separation, provenance, BotChoice, and launches playable entries', async () => {
    const onLaunch = vi.fn();
    const entries = buildPlayLibraryCatalog(
      makeSnapshot({
        fallbackPrecons: {
          formatVersion: 1,
          setCode: 'TST',
          decks: [
            {
              id: 'alpha',
              name: 'Alpha Test',
              plan: 'Test aggro plan.',
              payoff: EXAMPLE_CARDS[0]!.id,
              deckSize: 60,
              basics: { W: 24 },
              spells: [{ id: EXAMPLE_CARDS[0]!.id, count: 4 }],
            },
            {
              id: 'beta',
              name: 'Beta Test',
              plan: 'Test control plan.',
              payoff: EXAMPLE_CARDS[1]!.id,
              deckSize: 60,
              basics: { U: 24 },
              spells: [{ id: EXAMPLE_CARDS[1]!.id, count: 4 }],
            },
          ],
        },
        fallbackCards: EXAMPLE_CARDS,
      }),
    );

    render(h(PlayLibrary, { entries, onLaunch }));
    fireEvent.click(screen.getByRole('button', { name: /Alpha Test vs Beta Test/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Main Deck')).toBeTruthy();
    expect(within(dialog).getByText('Sideboard')).toBeTruthy();
    expect(within(dialog).getByRole('combobox', { name: 'Bot' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Play as Alpha Test' }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'precon', deckId: 'alpha', opponentDeckId: 'beta' }),
      'bot',
    );
  });

  it('populates all 30 Set Theme Constructed formats and 27 qualified Limited sets in the catalog', () => {
    const catalog = buildPlayLibraryCatalog(
      makeSnapshot({ qualifiedConstructedFormats: NATIVE_CONSTRUCTED_FORMATS }),
    );
    const constructedCount = catalog.filter(
      (entry) =>
        entry.format === 'Set Theme Decks' && entry.id.startsWith('constructed:') && entry.status.qualified,
    ).length;
    const draftCount = catalog.filter(
      (entry) => entry.mode === 'Draft' && entry.id.startsWith('draft:'),
    ).length;
    const sealedCount = catalog.filter(
      (entry) => entry.mode === 'Sealed' && entry.id.startsWith('sealed:'),
    ).length;
    expect(constructedCount).toBe(NATIVE_CONSTRUCTED_FORMATS.size);
    expect(draftCount).toBe(27);
    expect(sealedCount).toBe(27);
    for (const id of ['akh-hou', 'kld-aer', 'wwk']) {
      expect(catalog.some((entry) => entry.id === `draft:${id}`)).toBe(true);
      expect(catalog.some((entry) => entry.id === `sealed:${id}`)).toBe(true);
    }
  });

  it('loads bundled native constructed inventory decklist on demand inside the detail sheet', async () => {
    const inventoryPayload = {
      schemaVersion: 1,
      formats: [
        {
          id: 'isd',
          name: 'Innistrad',
          origin: 'printed',
          startingLife: 20,
          decks: [
            {
              id: 'blue-black-zombies',
              name: 'Blue-Black Zombies',
              cards: [
                {
                  physicalId: 'isd-1',
                  name: 'Custom Test Creature',
                  count: 4,
                  art: {
                    status: 'missing',
                    source: 'scryfall',
                    scryfallId: '00000000-0000-0000-0000-000000000001',
                    reason: 'test-unbundled',
                  },
                },
              ],
              native: { kind: 'available', cardIds: ['isd-1', 'isd-1', 'isd-1', 'isd-1'] },
            },
            {
              id: 'white-blue-spirits',
              name: 'White-Blue Spirits',
              cards: [
                {
                  physicalId: 'isd-2',
                  name: 'Custom Test Spirit',
                  count: 4,
                  art: {
                    status: 'missing',
                    source: 'scryfall',
                    scryfallId: '00000000-0000-0000-0000-000000000002',
                    reason: 'test-unbundled',
                  },
                },
              ],
              native: { kind: 'available', cardIds: ['isd-2', 'isd-2', 'isd-2', 'isd-2'] },
            },
          ],
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => inventoryPayload,
      })),
    );
    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch }));
    const setThemeShelf = screen.getByRole('region', { name: 'Set Theme Decks' });
    fireEvent.click(within(setThemeShelf).getByRole('button', { name: /Innistrad \(ISD\)/i }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByText('Custom Test Creature')).toBeTruthy();
    });
    expect(within(dialog).getByText('Main Deck')).toBeTruthy();
    expect(within(dialog).getByText('Sideboard')).toBeTruthy();
    expect(within(dialog).getByText('No sideboard cards.')).toBeTruthy();
    expect(within(dialog).getByText('Single game · no sideboarding')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play as Blue-Black Zombies' }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'native-constructed',
        formatId: 'isd',
        deckId: 'blue-black-zombies',
        opponentDeckId: 'white-blue-spirits',
      }),
      'bot',
    );
  });

  it('launches directly from LabApp Browse into Sealed and Draft routes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS }));
    const sealedCard = await screen.findByRole('button', { name: /Staged Set Sealed/i });
    fireEvent.click(sealedCard);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open Sealed Pool' }));
    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/sealed');
      expect(hashSource()?.location.hash).toContain('start=new');
    });
  });

  it('surfaces Resume above Browse without overwriting existing saves, and separates fresh-seed Play Again from Replay identical deal', () => {
    const onResume = vi.fn();
    const onLaunch = vi.fn();
    const savedDraft = {
      version: 2 as const,
      seed: 'draft-resume-seed',
      picks: ['c1', 'c2'],
      packIds: ['p1', 'p2', 'p3'],
      botPolicy: 'draftmancer-simple/v1' as const,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(savedDraft));
    const snapshot = makeSnapshot({ draftSession: savedDraft });

    const firstRender = render(h(PlayLibrary, { snapshot, onLaunch, onResume }));
    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Resume' }));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(DRAFT_SESSION_KEY) ?? 'null')).toEqual(savedDraft);

    // Launch PT KTK 2014 Finals directly from its featured card
    const ktkCard = screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals featured setup/i });
    fireEvent.click(within(ktkCard).getByRole('button', { name: /Play as Ari Lax/i }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    const initialTarget = onLaunch.mock.calls[0]?.[0] as {
      seed?: string;
      deckId?: string;
      opponentDeckId?: string;
    };
    expect(initialTarget.deckId).toBe('pt-ktk-2014-247645');
    expect(initialTarget.opponentDeckId).toBe('pt-ktk-2014-247650');
    expect(typeof initialTarget.seed).toBe('string');
    const firstSeed = initialTarget.seed!;

    // Unmount and remount: Play Again remembers decks, seats, mode, opponent with a FRESH seed
    firstRender.unmount();
    expect(readLastMatchup()?.seed).toBe(firstSeed);
    expect(localStorage.getItem(PLAY_LIBRARY_LAST_MATCHUP_KEY)).toContain('pt-ktk-2014-247645');

    render(h(PlayLibrary, { snapshot, onLaunch, onResume }));
    const remountBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(remountBand).getByText(/Ari Lax — Abzan Midrange \(#1\) vs Shaun McLaren/i)).toBeTruthy();

    fireEvent.click(within(remountBand).getByRole('button', { name: 'Play Again' }));
    expect(onLaunch).toHaveBeenCalledTimes(2);
    const againTarget = onLaunch.mock.calls[1]?.[0] as { seed?: string; replaySeed?: true; deckId?: string };
    expect(againTarget.deckId).toBe('pt-ktk-2014-247645');
    expect(againTarget.seed).toBeDefined();
    expect(againTarget.seed).not.toBe(firstSeed);
    expect(againTarget.replaySeed).toBeUndefined();

    // Replay identical deal stays explicitly separate and uses the stored seed
    const secondSeed = againTarget.seed!;
    fireEvent.click(within(remountBand).getByRole('button', { name: 'Replay identical deal' }));
    expect(onLaunch).toHaveBeenCalledTimes(3);
    const replayTarget = onLaunch.mock.calls[2]?.[0] as { seed?: string; replaySeed?: true };
    expect(replayTarget.seed).toBe(secondSeed);
    expect(replayTarget.replaySeed).toBe(true);
    // Unfinished draft save was never overwritten
    expect(JSON.parse(localStorage.getItem(DRAFT_SESSION_KEY) ?? 'null')).toEqual(savedDraft);

    // Clear on Last Matchup removes localStorage history cleanly without touching Unfinished Saves
    const clearLastButton = within(remountBand).getByTitle('Clear PT Khans of Tarkir 2014 Finals');
    fireEvent.click(clearLastButton);
    expect(readLastMatchup()).toBeNull();
    expect(localStorage.getItem(PLAY_LIBRARY_LAST_MATCHUP_KEY)).toBeNull();
    expect(within(remountBand).queryByText(/last matchup/i)).toBeNull();
    expect(JSON.parse(localStorage.getItem(DRAFT_SESSION_KEY) ?? 'null')).toEqual(savedDraft);
  });

  it('surfaces Resume on checkpointed entries and triggers onResume', () => {
    const onResume = vi.fn();
    const onLaunch = vi.fn();
    const entries = buildPlayLibraryCatalog(
      makeSnapshot({
        draftSession: {
          version: 2,
          seed: 'draft-resume-seed',
          picks: ['c1', 'c2'],
          packIds: ['p1', 'p2', 'p3'],
          botPolicy: 'draftmancer-simple/v1',
        },
      }),
    );
    render(h(PlayLibrary, { entries, onLaunch, onResume }));
    const draftShelf = screen.getByRole('region', { name: 'Draft & Sealed' });
    const card = within(draftShelf).getByRole('button', { name: /Innistrad \(ISD\) Draft/i });
    expect(within(card).getByText('Resume')).toBeTruthy();

    fireEvent.click(card);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Resume saved draft/i }));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('requires 2-tap confirmation to clear an unfinished save while leaving other saves untouched', () => {
    const savedDraft = {
      version: 2 as const,
      seed: 'draft-clear-seed',
      picks: ['c1', 'c2'],
      packIds: ['p1', 'p2', 'p3'],
      botPolicy: 'draftmancer-simple/v1' as const,
    };
    const savedSealed = {
      version: 1 as const,
      seed: 'sealed-keep-seed',
      collated: false,
      poolIds: ['c1', 'c2'],
      chosen: [0],
      basics: null,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(savedDraft));
    localStorage.setItem(SEALED_SESSION_KEY, JSON.stringify(savedSealed));

    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ draftSession: savedDraft, sealedSession: savedSealed }),
        onLaunch: vi.fn(),
        onResume: vi.fn(),
      }),
    );

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    const clearButtons = within(quickBand).getAllByRole('button', { name: 'Clear' });
    expect(clearButtons).toHaveLength(2);

    // First tap switches to confirmation without deleting; Escape cancels safely
    fireEvent.click(clearButtons[0]!);
    expect(within(quickBand).getByRole('button', { name: 'Confirm clear?' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(DRAFT_SESSION_KEY) ?? 'null')).toEqual(savedDraft);

    const doc = (globalThis as { readonly document?: unknown }).document;
    fireEvent.keyDown(doc as never, { key: 'Escape' });
    expect(within(quickBand).queryByRole('button', { name: 'Confirm clear?' })).toBeNull();
    expect(JSON.parse(localStorage.getItem(DRAFT_SESSION_KEY) ?? 'null')).toEqual(savedDraft);

    // Two taps clear only the draft save and keep the sealed save intact
    fireEvent.click(within(quickBand).getAllByRole('button', { name: 'Clear' })[0]!);
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Confirm clear?' }));
    expect(readDraftSession()).toBeNull();
    expect(JSON.parse(localStorage.getItem(SEALED_SESSION_KEY) ?? 'null')).toEqual(savedSealed);
    expect(within(quickBand).queryByText(/Draft/i)).toBeNull();
    expect(within(quickBand).getByText('Innistrad (ISD) Sealed')).toBeTruthy();
  });

  it('matches KTK Draft & KTK Sealed specifically in Unfinished Saves even when ISD is also staged, and clears cleanly', () => {
    const ktkDraft = {
      version: 2 as const,
      seed: 'ktk-draft-seed',
      picks: ['ktk-001', 'ktk-002'],
      packIds: ['ktk-001', 'ktk-002', 'ktk-003'],
      botPolicy: 'native-deck-conditioned/v1' as const,
    };
    const ktkSealed = {
      version: 1 as const,
      seed: 'ktk-sealed-seed',
      collated: false,
      poolIds: ['ktk-001', 'ktk-002', 'ktk-003'],
      chosen: [0, 1],
      basics: null,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(ktkDraft));
    localStorage.setItem(SEALED_SESSION_KEY, JSON.stringify(ktkSealed));
    writeDraftSessionSource({ sourceStem: 'ktk', setCode: 'KTK', setName: 'Khans of Tarkir' });
    writeSealedSessionSource({ sourceStem: 'ktk', setCode: 'KTK', setName: 'Khans of Tarkir' });

    const onResume = vi.fn();
    const firstRender = render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ draftSession: ktkDraft, sealedSession: ktkSealed }),
        onLaunch: vi.fn(),
        onResume,
      }),
    );

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (2)')).toBeTruthy();
    expect(within(quickBand).getByText('Khans of Tarkir (KTK) Draft')).toBeTruthy();
    expect(within(quickBand).getByText('Khans of Tarkir (KTK) Sealed')).toBeTruthy();
    expect(within(quickBand).queryByText('Innistrad (ISD) Draft')).toBeNull();
    expect(within(quickBand).queryByText('Innistrad (ISD) Sealed')).toBeNull();

    const resumeButtons = within(quickBand).getAllByRole('button', { name: 'Resume' });
    fireEvent.click(resumeButtons[0]!);
    expect(onResume).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'draft-session', sourceStem: 'ktk' } }),
    );
    fireEvent.click(resumeButtons[1]!);
    expect(onResume).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'sealed-session', sourceStem: 'ktk' } }),
    );

    // 2-tap Clear deletes both session and source metadata so reload stays cleared
    fireEvent.click(within(quickBand).getAllByRole('button', { name: 'Clear' })[0]!);
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Confirm clear?' }));
    expect(readDraftSession()).toBeNull();
    expect(localStorage.getItem(DRAFT_SESSION_SOURCE_KEY)).toBeNull();

    fireEvent.click(within(quickBand).getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Confirm clear?' }));
    expect(readSealedSession()).toBeNull();
    expect(localStorage.getItem(SEALED_SESSION_SOURCE_KEY)).toBeNull();

    firstRender.unmount();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ draftSession: readDraftSession(), sealedSession: readSealedSession() }),
        onLaunch: vi.fn(),
        onResume,
      }),
    );
    expect(screen.queryByText(/Unfinished Saves \(/i)).toBeNull();
  });

  it('surfaces in-progress historical SavedGameRecord (GP Miami 2013) in Unfinished Saves, resumes into LabApp LiveGame, and clears cleanly', async () => {
    const bundle = makeHistoricalBundle();
    const cohort = bundle.cohorts.find((c) => c.id === 'gp-miami-2013')!;
    const cardById = new Map(bundle.cards.map((c) => [c.id, c]));
    const buildDeck = (deck: (typeof cohort.decks)[number]) => ({
      name: `${deck.player} — ${deck.archetype} (#${deck.placement})`,
      cards: deck.cardIds.map((id) => cardById.get(id)!),
    });
    const seed = 'historical/gp-miami-2013/qa-seed';
    const setup: GameSetup = {
      seed,
      decks: [buildDeck(cohort.decks[0]!), buildDeck(cohort.decks[1]!)],
      startingPlayer: 0,
      maximumTurns: 20,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    let session = createSession(setup, seats);
    for (let i = 0; i < 3 && session.result === null; i += 1) {
      session = choose(session, 0);
    }
    expect(session.result).toBeNull();
    const id = savedGameId('GP MIA', 'constructed', seed);
    expect(
      saveLocalGameRecord({
        schemaVersion: SAVED_GAME_SCHEMA_VERSION,
        id,
        setup,
        seed,
        choices: [...session.choices],
        setCode: 'GP MIA',
        format: 'constructed',
        timestamp: '2026-12-20T12:00:00.000Z',
        result: null,
        viewer: 0,
        names: ['You', 'Opponent'],
        botPolicy: 'greedy',
        turns: session.state.turn.number,
        decisions: session.decisions,
        status: 'saved',
      }),
    ).toBe(true);

    clearHash();
    const view = render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        compiledHistoricalDecks: bundle,
      }),
    );

    const quickBand = await screen.findByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (1)')).toBeTruthy();
    expect(within(quickBand).getByText('GP Miami 2013 Finals — Jund vs Reanimator')).toBeTruthy();
    expect(within(quickBand).getByRole('button', { name: 'Hide' })).toBeTruthy();
    expect(within(quickBand).getByRole('button', { name: 'Clear' })).toBeTruthy();

    // 1-tap Resume opens the in-progress game in LiveGame at the saved state
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Resume' }));
    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('savedGame=');
      expect(screen.getByRole('button', { name: 'Back to Play Library' })).toBeTruthy();
    });

    // Return to Play Library and 2-tap Clear deletes the saved record permanently
    fireEvent.click(screen.getByRole('button', { name: 'Back to Play Library' }));
    const backBand = await screen.findByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    fireEvent.click(within(backBand).getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(backBand).getByRole('button', { name: 'Confirm clear?' }));
    expect(listSavedGameRecords()).toHaveLength(0);

    view.unmount();
    render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        compiledHistoricalDecks: bundle,
      }),
    );
    expect(screen.queryByText(/Unfinished Saves \(/i)).toBeNull();
  });

  it('surfaces unfinished Draft, Sealed, and SavedGameRecord saves even when stagedSets has not loaded yet', () => {
    const draft = {
      version: 2 as const,
      seed: 'unloaded-draft',
      picks: ['ktk-001'],
      packIds: ['ktk-001', 'ktk-002', 'ktk-003'],
      botPolicy: 'native-deck-conditioned/v1' as const,
    };
    const sealed = {
      version: 1 as const,
      seed: 'unloaded-sealed',
      collated: false,
      poolIds: ['ktk-001', 'ktk-002'],
      chosen: [0],
      basics: null,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(draft));
    localStorage.setItem(SEALED_SESSION_KEY, JSON.stringify(sealed));

    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({
          stagedSets: [],
          draftSession: draft,
          sealedSession: sealed,
          savedGames: [],
        }),
        onLaunch: vi.fn(),
        onResume: vi.fn(),
      }),
    );

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (2)')).toBeTruthy();
    expect(within(quickBand).getByText('KTK Draft')).toBeTruthy();
    expect(within(quickBand).getByText('KTK Sealed')).toBeTruthy();
  });

  it('collapses and expands Unfinished Saves with localStorage persistence and Resume latest in the collapsed bar', () => {
    const onResume = vi.fn();
    const savedDraft = {
      version: 2 as const,
      seed: 'draft-collapse-seed',
      picks: ['c1', 'c2'],
      packIds: ['p1', 'p2', 'p3'],
      botPolicy: 'draftmancer-simple/v1' as const,
    };
    const savedSealed = {
      version: 1 as const,
      seed: 'sealed-collapse-seed',
      collated: false,
      poolIds: ['c1', 'c2'],
      chosen: [0],
      basics: null,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(savedDraft));
    localStorage.setItem(SEALED_SESSION_KEY, JSON.stringify(savedSealed));

    const firstRender = render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ draftSession: savedDraft, sealedSession: savedSealed }),
        onLaunch: vi.fn(),
        onResume,
      }),
    );

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (2)')).toBeTruthy();
    const hideBtn = within(quickBand).getByRole('button', { name: 'Hide' });
    expect(attr(hideBtn, 'aria-expanded')).toBe('true');

    // Collapse Unfinished Saves -> shows 1-line bar with Resume latest + Show (2)
    fireEvent.click(hideBtn);
    expect(localStorage.getItem(PLAY_LIBRARY_SAVES_COLLAPSED_KEY)).toBe('1');
    const showBtn = within(quickBand).getByRole('button', { name: 'Show (2)' });
    expect(attr(showBtn, 'aria-expanded')).toBe('false');
    expect(within(quickBand).queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Resume latest' }));
    expect(onResume).toHaveBeenCalledTimes(1);

    // Persists collapsed state across remount, then expands back cleanly
    firstRender.unmount();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ draftSession: savedDraft, sealedSession: savedSealed }),
        onLaunch: vi.fn(),
        onResume,
      }),
    );
    const remountBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    const remountShowBtn = within(remountBand).getByRole('button', { name: 'Show (2)' });
    expect(attr(remountShowBtn, 'aria-expanded')).toBe('false');

    fireEvent.click(remountShowBtn);
    expect(localStorage.getItem(PLAY_LIBRARY_SAVES_COLLAPSED_KEY)).toBe('0');
    expect(attr(within(remountBand).getByRole('button', { name: 'Hide' }), 'aria-expanded')).toBe('true');
    expect(within(remountBand).getAllByRole('button', { name: 'Clear' })).toHaveLength(2);
  });

  it('keeps unsupported/tracked/incomplete/unqualified/4P-pod Play CTAs strictly disabled with missing blockers reported honestly', () => {
    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }));

    const blockedNames = [
      /The Lord of the Rings/i,
      /Final Fantasy/i,
      /Reality Fracture/i,
      /Magic World Championship XXVI/i,
      /Pro Tour Fate Reforged 2015/i,
      /4-Player Commander Pod/i,
      /Simic Graft/i,
    ];

    for (const pattern of blockedNames) {
      fireEvent.click(screen.getByRole('button', { name: pattern }));
      const dialog = screen.getByRole('dialog');
      expect(attr(dialog, 'data-playable')).toBe('false');
      if (/4-Player Commander Pod/i.test(pattern.source)) {
        expect(within(dialog).getByText("Four-player play isn't ready.")).toBeTruthy();
      }
      if (/Pro Tour Fate Reforged 2015/i.test(pattern.source)) {
        expect(within(dialog).getAllByText(/test-missing-modern-staple/i).length).toBeGreaterThan(0);
        expect(within(dialog).getByText(/0\/1 complete 60\+15 tournament lists/i)).toBeTruthy();
      }
      if (/Magic World Championship XXVI/i.test(pattern.source)) {
        expect(within(dialog).getAllByText(/test-missing-worlds-card/i).length).toBeGreaterThan(0);
      }
      const playBtn = within(dialog).getByRole('button', {
        name: 'Unavailable on this device',
      }) as unknown as {
        disabled: boolean;
      };
      expect(playBtn.disabled).toBe(true);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Unavailable on this device' }));
      expect(onLaunch).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    }
  });

  it('surfaces Wave 2 2012–2017 Standard and Modern Classics curated matchups with zero-substitution partial tracking', () => {
    const plains = { ...BASIC_LANDS[0]!, id: 'his-w2-plains' };
    const island = { ...BASIC_LANDS[1]!, id: 'his-w2-island' };
    const swamp = { ...BASIC_LANDS[2]!, id: 'his-w2-swamp' };
    const mountain = { ...BASIC_LANDS[3]!, id: 'his-w2-mountain' };
    const forest = { ...BASIC_LANDS[4]!, id: 'his-w2-forest' };
    const sixty = (id: string) => Array<string>(60).fill(id);
    const fifteen = (id: string) => Array<string>(15).fill(id);

    const wave2Bundle: CompiledHistoricalDecks = {
      version: 1,
      contentCode: `historical-decks-${'e'.repeat(64)}`,
      cards: [plains, island, swamp, mountain, forest],
      cohorts: [
        {
          id: 'pt-dka-2012',
          format: 'standard',
          name: 'Pro Tour Dark Ascension 2012 Top 8',
          eraLabel: 'SOM–DKA Standard (2012)',
          sets: ['SOM', 'MBS', 'NPH', 'M12', 'ISD', 'DKA'],
          banlistNotes: 'February 2012 SOM–DKA Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=2518&f=ST',
          eventDate: '2012-02-12',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            {
              id: 'pt-dka-2012-216333',
              name: 'PT DKA 2012 #1 — Brian Kibler (Kessig Titan)',
              archetype: 'Kessig Titan',
              player: 'Brian Kibler',
              placement: '1',
              eventId: 'pt-dka-2012',
              eventDate: '2012-02-12',
              sourceUrl: 'https://www.mtgtop8.com/event?e=2518&d=216333&f=ST',
              colors: ['R', 'G'],
              mainboard: [{ name: 'Forest', count: 60 }],
              sideboard: [{ name: 'Mountain', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(forest.id),
              sideboardCardIds: fifteen(mountain.id),
            },
            {
              id: 'pt-dka-2012-216330',
              name: 'PT DKA 2012 #3-4 — Jon Finkel (UWb Delver)',
              archetype: 'UWb Delver',
              player: 'Jon Finkel',
              placement: '3-4',
              eventId: 'pt-dka-2012',
              eventDate: '2012-02-12',
              sourceUrl: 'https://www.mtgtop8.com/event?e=2518&d=216330&f=ST',
              colors: ['W', 'U', 'B'],
              mainboard: [{ name: 'Island', count: 60 }],
              sideboard: [{ name: 'Plains', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(island.id),
              sideboardCardIds: fifteen(plains.id),
            },
          ],
        },
        {
          id: 'pt-ths-2013',
          format: 'standard',
          name: 'Pro Tour Theros 2013 Top 8',
          eraLabel: 'RTR–THS Standard (2013)',
          sets: ['RTR', 'GTC', 'DGM', 'M14', 'THS'],
          banlistNotes: 'October 2013 RTR–THS Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=5787&f=ST',
          eventDate: '2013-10-13',
          totalDecks: 3,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [
            {
              name: 'test-missing-ths-card',
              decksBlocked: 1,
              totalCopies: 2,
              reason: 'uncompiled',
              blockers: ['clause'],
            },
          ],
          decks: [
            {
              id: 'pt-ths-2013-233542',
              name: 'PT THS 2013 #1 — Jérémy Dezani (Devotion to Blue)',
              archetype: 'Devotion to Blue',
              player: 'Jérémy Dezani',
              placement: '1',
              eventId: 'pt-ths-2013',
              eventDate: '2013-10-13',
              sourceUrl: 'https://www.mtgtop8.com/event?e=5787&d=233542&f=ST',
              colors: ['U'],
              mainboard: [{ name: 'Island', count: 60 }],
              sideboard: [{ name: 'Island', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(island.id),
              sideboardCardIds: fifteen(island.id),
            },
            {
              id: 'pt-ths-2013-233545',
              name: 'PT THS 2013 #3-4 — Makihito Mihara (Devotion to Green)',
              archetype: 'Devotion to Green',
              player: 'Makihito Mihara',
              placement: '3-4',
              eventId: 'pt-ths-2013',
              eventDate: '2013-10-13',
              sourceUrl: 'https://www.mtgtop8.com/event?e=5787&d=233545&f=ST',
              colors: ['G'],
              mainboard: [{ name: 'Forest', count: 60 }],
              sideboard: [{ name: 'Forest', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(forest.id),
              sideboardCardIds: fifteen(forest.id),
            },
            {
              id: 'pt-ths-2013-233544',
              name: 'PT THS 2013 #5-8 — Guillaume Wafo-Tapa (Esper Control)',
              archetype: 'Esper Control',
              player: 'Guillaume Wafo-Tapa',
              placement: '5-8',
              eventId: 'pt-ths-2013',
              eventDate: '2013-10-13',
              sourceUrl: 'https://www.mtgtop8.com/event?e=5787&d=233544&f=ST',
              colors: ['W', 'U', 'B'],
              mainboard: [
                { name: 'Plains', count: 58 },
                { name: 'test-missing-ths-card', count: 2 },
              ],
              sideboard: [{ name: 'Swamp', count: 15 }],
              compiledMain: 58,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: false,
              completeFull: false,
              missingCards: [
                {
                  name: 'test-missing-ths-card',
                  count: 2,
                  zone: 'mainboard',
                  reason: 'uncompiled',
                  blockers: ['clause'],
                },
              ],
              cardIds: [],
              sideboardCardIds: [],
            },
          ],
        },
        {
          id: 'pt-xln-2017',
          format: 'standard',
          name: 'Pro Tour Ixalan 2017 Top 8',
          eraLabel: 'KLD–XLN Standard (2017)',
          sets: ['KLD', 'AER', 'AKH', 'HOU', 'XLN'],
          banlistNotes: 'November 2017 KLD–XLN Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=17385&f=ST',
          eventDate: '2017-11-04',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            {
              id: 'pt-xln-2017-307655',
              name: 'PT XLN 2017 #1 — Seth Manfield (Sultai Energy)',
              archetype: 'Sultai Energy',
              player: 'Seth Manfield',
              placement: '1',
              eventId: 'pt-xln-2017',
              eventDate: '2017-11-04',
              sourceUrl: 'https://www.mtgtop8.com/event?e=17385&d=307655&f=ST',
              colors: ['U', 'B', 'G'],
              mainboard: [{ name: 'Forest', count: 60 }],
              sideboard: [{ name: 'Swamp', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(forest.id),
              sideboardCardIds: fifteen(swamp.id),
            },
            {
              id: 'pt-xln-2017-307654',
              name: "PT XLN 2017 #2 — Pascal Maynard (UW God-Pharaoh's Gift)",
              archetype: "UW God-Pharaoh's Gift",
              player: 'Pascal Maynard',
              placement: '2',
              eventId: 'pt-xln-2017',
              eventDate: '2017-11-04',
              sourceUrl: 'https://www.mtgtop8.com/event?e=17385&d=307654&f=ST',
              colors: ['W', 'U'],
              mainboard: [{ name: 'Plains', count: 60 }],
              sideboard: [{ name: 'Island', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(plains.id),
              sideboardCardIds: fifteen(island.id),
            },
          ],
        },
        {
          id: 'pt-rtr-2012-modern',
          format: 'modern',
          name: 'Pro Tour Return to Ravnica 2012 Top 8 (Modern)',
          eraLabel: 'Modern 2012–2016',
          sets: ['8ED', 'ZEN', 'SOM', 'ISD', 'RTR'],
          banlistNotes: 'October 2012 Modern.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=3746&f=MO',
          eventDate: '2012-10-21',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            {
              id: 'pt-rtr-2012-221862',
              name: 'PT RTR 2012 #1 — Stanislav Cifka (Sunny Side Up)',
              archetype: 'Sunny Side Up',
              player: 'Stanislav Cifka',
              placement: '1',
              eventId: 'pt-rtr-2012',
              eventDate: '2012-10-21',
              sourceUrl: 'https://www.mtgtop8.com/event?e=3746&d=221862&f=MO',
              colors: ['W', 'U'],
              mainboard: [{ name: 'Plains', count: 60 }],
              sideboard: [{ name: 'Island', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(plains.id),
              sideboardCardIds: fifteen(island.id),
            },
            {
              id: 'pt-rtr-2012-221864',
              name: 'PT RTR 2012 #2 — Yuuya Watanabe (Jund)',
              archetype: 'Jund',
              player: 'Yuuya Watanabe',
              placement: '2',
              eventId: 'pt-rtr-2012',
              eventDate: '2012-10-21',
              sourceUrl: 'https://www.mtgtop8.com/event?e=3746&d=221864&f=MO',
              colors: ['B', 'R', 'G'],
              mainboard: [{ name: 'Swamp', count: 60 }],
              sideboard: [{ name: 'Mountain', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: sixty(swamp.id),
              sideboardCardIds: fifteen(mountain.id),
            },
          ],
        },
      ],
    };

    const onLaunch = vi.fn();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ compiledHistoricalDecks: wave2Bundle }),
        onLaunch,
      }),
    );

    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    expect(
      within(classicShelf).getByRole('article', {
        name: /PT Dark Ascension 2012 — Kessig Titan vs UWb Delver featured setup/i,
      }),
    ).toBeTruthy();
    expect(
      within(classicShelf).getByRole('article', {
        name: /PT Theros 2013 — Blue vs Green Devotion featured setup/i,
      }),
    ).toBeTruthy();
    expect(
      within(classicShelf).getByRole('article', {
        name: /PT Ixalan 2017 Finals — Sultai Energy vs God-Pharaoh’s Gift featured setup/i,
      }),
    ).toBeTruthy();
    expect(
      within(classicShelf).getByRole('article', {
        name: /PT RTR 2012 Modern Finals — Sunny Side Up vs Jund featured setup/i,
      }),
    ).toBeTruthy();

    // Launch PT Ixalan 2017 Finals directly
    const xlnCard = within(classicShelf).getByRole('article', {
      name: /PT Ixalan 2017 Finals/i,
    });
    fireEvent.click(within(xlnCard).getByRole('button', { name: /Play as Seth Manfield/i }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'historical-match',
        cohortId: 'pt-xln-2017',
        deckId: 'pt-xln-2017-307655',
        opponentDeckId: 'pt-xln-2017-307654',
      }),
      'bot',
    );

    // Partial cohort (pt-ths-2013) keeps its incomplete list hidden until tracked toggle is enabled
    expect(
      screen.queryByRole('button', { name: /Pro Tour Theros 2013 Top 8 — Incomplete Lists/i }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }));
    fireEvent.click(screen.getByRole('button', { name: /Pro Tour Theros 2013 Top 8 — Incomplete Lists/i }));
    const dialog = screen.getByRole('dialog');
    expect(attr(dialog, 'data-playable')).toBe('false');
    expect(within(dialog).getAllByText(/test-missing-ths-card/i).length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
  });

  it('never leaks (DSL) or (Forge) labels or requires Forge when nativeOnly is enabled', () => {
    const catalog = buildPlayLibraryCatalog(
      makeSnapshot({
        nativeOnly: true,
        hasLegacyCube: true,
        lanAvailable: true,
        qualifiedConstructedFormats: NATIVE_CONSTRUCTED_FORMATS,
        printedFormats: [
          {
            id: 'scd',
            name: 'Starter Commander Decks',
            kind: 'constructed',
            variant: 'commander',
            formatUrl: 'formats/scd.json',
            catalogs: [{ code: 'SCD', url: 'formats/scd-catalog.json' }],
            availability: {
              browse: 'available',
              play: { status: 'supported', reason: 'Supported in test.' },
              draft: 'unavailable',
              sealed: 'unavailable',
            },
          },
          {
            id: 'akh-hou',
            name: 'Amonkhet / Hour of Devastation',
            kind: 'limited',
            formatUrl: 'formats/akh-hou.json',
            constructedFormatUrl: 'formats/akh-hou-constructed.json',
            catalogs: [{ code: 'AKH', url: 'formats/akh-catalog.json' }],
            availability: {
              browse: 'available',
              play: { status: 'supported', reason: 'Supported in test.' },
              draft: 'available',
              sealed: 'available',
            },
          },
        ],
      }),
    );

    expect(catalog.length).toBeGreaterThan(0);
    for (const entry of catalog) {
      const fields = [
        entry.title,
        entry.subtitle,
        entry.eventLabel,
        entry.blurb,
        entry.format,
        entry.era,
        entry.mode,
        entry.status.pillLabel,
        entry.provenance.source,
        entry.provenance.formatLabel,
      ];
      for (const field of fields) {
        if (field !== undefined) {
          expect(field).not.toMatch(/\((?:DSL|Forge)\)/i);
        }
      }
      if (entry.status.playable) {
        expect(entry.engine).toBe('kernel');
        expect(entry.launch.kind).not.toBe('unavailable');
        expect(entry.launch.kind).not.toBe('printed-commander');
        expect(entry.launch.kind).not.toBe('cube-draft');
      }
    }
  });

  it('launches staged akh-hou, kld-aer, and wwk Limited formats natively without Forge or DSL labels', () => {
    const catalog = buildPlayLibraryCatalog(
      makeSnapshot({
        nativeOnly: true,
        stagedSets: [
          {
            stem: 'akh-hou',
            name: 'Amonkhet / Hour of Devastation',
            code: 'AKH-HOU',
            what: 'Native Limited',
            cardCount: 522,
            reduced: false,
            origin: 'official',
            nativeLimitedModes: ['draft', 'sealed'],
            setUrl: 'sets/akh-hou/native-limited-set.json',
          },
          {
            stem: 'kld-aer',
            name: 'Kaladesh / Aether Revolt',
            code: 'KLD-AER',
            what: 'Native Limited',
            cardCount: 502,
            reduced: false,
            origin: 'official',
            nativeLimitedModes: ['draft', 'sealed'],
            setUrl: 'sets/kld-aer/native-limited-set.json',
          },
          {
            stem: 'wwk',
            name: 'Worldwake / Zendikar',
            code: 'WWK',
            what: 'Native Limited',
            cardCount: 394,
            reduced: false,
            origin: 'official',
            nativeLimitedModes: ['draft', 'sealed'],
            setUrl: 'sets/wwk/native-limited-set.json',
          },
        ],
      }),
    );
    for (const id of ['akh-hou', 'kld-aer', 'wwk']) {
      const draft = catalog.find((entry) => entry.id === `draft:${id}`);
      const sealed = catalog.find((entry) => entry.id === `sealed:${id}`);
      expect(draft?.status.playable).toBe(true);
      expect(draft?.engine).toBe('kernel');
      expect(draft?.title).not.toMatch(/\((?:DSL|Forge)\)/i);
      expect(draft?.launch).toEqual({ kind: 'draft', sourceStem: id });
      expect(sealed?.status.playable).toBe(true);
      expect(sealed?.engine).toBe('kernel');
      expect(sealed?.title).not.toMatch(/\((?:DSL|Forge)\)/i);
      expect(sealed?.launch).toEqual({ kind: 'sealed', sourceStem: id });
    }
  });
});

describe('Play a Classic iteration: era entry point, search, briefings, dual play, mana curve, and card inspector', () => {
  it('groups featured classics under plain-language era headings, shows provenance badges, and matches 2013 / set / event / pilot / archetype searches without format filters', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    // Editorial Home showcases curated Classics cleanly with provenance badges
    const homeClassicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    const gpMiamiHomeCard = within(homeClassicShelf).getByRole('article', {
      name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i,
    });
    expect(within(gpMiamiHomeCard).getByText('Documented event pairing')).toBeTruthy();
    expect(within(gpMiamiHomeCard).getByText('Standard (Historical)')).toBeTruthy();

    // Clicking "Browse all classics" transitions cleanly to plain-language era headings
    fireEvent.click(within(homeClassicShelf).getByRole('button', { name: /Browse all classics/i }));
    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    expect(within(classicShelf).getByRole('region', { name: '2011 · Caw-Blade / Scars era' })).toBeTruthy();
    expect(
      within(classicShelf).getByRole('region', { name: '2013 · Return to Ravnica / Gatecrash–Theros era' }),
    ).toBeTruthy();
    expect(within(classicShelf).getByRole('region', { name: '2014 · Khans of Tarkir era' })).toBeTruthy();

    // Return to default Editorial Home before testing zero-filter search
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));

    // Searching "2013" finds GP Miami 2013 Finals without touching any format or category filter
    const search = screen.getByRole('searchbox', { name: 'Search Play Library' });
    fireEvent.change(search, { target: { value: '2013' } });
    expect(
      screen.getByRole('article', { name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i }),
    ).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeNull();

    // Search by set/block name, set code, event, pilot, and archetype
    for (const query of [
      'Return to Ravnica',
      'RTR',
      'GP Miami',
      'Reid Duke',
      'Josh McClain',
      'Jund',
      'Reanimator',
    ]) {
      fireEvent.change(search, { target: { value: query } });
      expect(
        screen.getByRole('article', { name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i }),
      ).toBeTruthy();
    }

    // Search Caw-Blade by archetype and Ben Stark by pilot
    fireEvent.change(search, { target: { value: 'Caw-Blade' } });
    expect(
      screen.getByRole('article', { name: /PT Paris 2011 Finals — Caw-Blade vs Boros featured setup/i }),
    ).toBeTruthy();
  });

  it('renders 30-second offline briefing with "What else was popular?", sticky dual Play buttons, "Single game · no sideboarding", mana curve, exact non-60+15 counts, and scroll/state-preserving card inspection', () => {
    const plains = { ...BASIC_LANDS[0]!, id: 'ins-plains' };
    const island = { ...BASIC_LANDS[1]!, id: 'ins-island' };
    const swamp = { ...BASIC_LANDS[2]!, id: 'ins-swamp' };
    const forest = { ...BASIC_LANDS[4]!, id: 'ins-forest' };
    const raider = EXAMPLE_CARDS.find((card) => card.kind === 'creature')!;
    const spell = EXAMPLE_CARDS.find((card) => card.kind === 'instant' || card.kind === 'sorcery')!;

    const bundle: CompiledHistoricalDecks = {
      ...makeHistoricalBundle(),
      cards: [plains, island, swamp, forest, raider, spell],
      cohorts: [
        ...makeHistoricalBundle().cohorts.filter((c) => c.id !== 'gp-miami-2013'),
        {
          id: 'gp-miami-2013',
          format: 'standard',
          name: 'Grand Prix Miami 2013 Top 8',
          eraLabel: 'ISD–RTR / M13 Standard (2013)',
          sets: ['ISD', 'DKA', 'AVR', 'M13', 'RTR', 'GTC', 'DGM'],
          banlistNotes: 'June 2013 ISD–RTR Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=5241&f=ST',
          eventDate: '2013-06-30',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            {
              id: 'gp-miami-2013-230045',
              name: 'GP Miami 2013 #1 — Reid Duke (Jund Midrange)',
              archetype: 'Jund Midrange',
              player: 'Reid Duke',
              placement: '1',
              eventId: 'gp-miami-2013',
              eventDate: '2013-06-30',
              sourceUrl: 'https://www.mtgtop8.com/event?e=5241&d=230045&f=ST',
              colors: ['B', 'R', 'G'],
              mainboard: [
                { name: raider.name, count: 4 },
                { name: forest.name, count: 56 },
              ],
              sideboard: [{ name: swamp.name, count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: [...Array<string>(4).fill(raider.id), ...Array<string>(56).fill(forest.id)],
              sideboardCardIds: Array<string>(15).fill(swamp.id),
            },
            {
              id: 'gp-miami-2013-230039',
              name: 'GP Miami 2013 #2 — Josh McClain (Reanimator)',
              archetype: 'Reanimator',
              player: 'Josh McClain',
              placement: '2',
              eventId: 'gp-miami-2013',
              eventDate: '2013-06-30',
              sourceUrl: 'https://www.mtgtop8.com/event?e=5241&d=230039&f=ST',
              colors: ['W', 'B', 'G'],
              mainboard: [
                { name: spell.name, count: 4 },
                { name: swamp.name, count: 58 },
              ],
              sideboard: [{ name: plains.name, count: 15 }],
              compiledMain: 62,
              totalMain: 62,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: [...Array<string>(4).fill(spell.id), ...Array<string>(58).fill(swamp.id)],
              sideboardCardIds: Array<string>(15).fill(plains.id),
            },
          ],
        },
      ],
    };

    const onLaunch = vi.fn();
    const { container } = render(
      h(PlayLibrary, { snapshot: makeSnapshot({ compiledHistoricalDecks: bundle }), onLaunch }),
    );
    const outerScroller = (
      container as unknown as { querySelector: (selector: string) => { scrollTop: number } }
    ).querySelector('.mtg-lib-scroll');
    outerScroller.scrollTop = 210;

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Play Library' }), {
      target: { value: '2013' },
    });
    const gpCard = screen.getByRole('article', {
      name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i,
    });
    fireEvent.click(within(gpCard).getByRole('button', { name: /Inspect GP Miami 2013 Finals/i }));

    const dialog = screen.getByRole('dialog', { name: /GP Miami 2013 Finals — Jund vs Reanimator details/i });
    const sheetBody = (
      dialog as unknown as { querySelector: (selector: string) => { scrollTop: number } }
    ).querySelector('.mtg-lib-sheet__body');

    // 30-second offline briefing & collapsible "What else was popular?"
    const briefingSection = within(dialog).getByRole('region', { name: '30-Second Matchup Briefing' });
    expect(
      within(briefingSection).getByText(/Documented record: Grand Prix Miami 2013 Finals/i),
    ).toBeTruthy();
    expect(within(briefingSection).getByText(/attrition-versus-graveyard-engine finals/i)).toBeTruthy();
    const popularToggle = within(briefingSection).getByRole('button', { name: 'What else was popular?' });
    expect(attr(popularToggle, 'aria-expanded')).toBe('false');
    fireEvent.click(popularToggle);
    expect(attr(popularToggle, 'aria-expanded')).toBe('true');
    expect(
      within(briefingSection).getByText(/only eight lists rather than the full tournament field/i),
    ).toBeTruthy();

    // Sticky footer has BOTH Play as [Deck A] and Play as [Deck B] + "Single game · no sideboarding"
    expect(within(dialog).getByText('Single game · no sideboarding')).toBeTruthy();
    expect(
      within(dialog).getByRole('button', { name: 'Play as Reid Duke — Jund Midrange (#1)' }),
    ).toBeTruthy();
    const playAsJoshBtn = within(dialog).getByRole('button', {
      name: 'Play as Josh McClain — Reanimator (#2)',
    });
    expect(playAsJoshBtn).toBeTruthy();

    // Flip to opponent list and verify exact 62+15 count preservation + mana curve
    const sideSwitch = within(dialog).getByRole('group', { name: 'Inspect list' });
    const oppTab = within(sideSwitch).getByRole('button', { name: /Opp: Josh McClain/i });
    expect((oppTab as unknown as { readonly textContent: string | null }).textContent).toContain('(62+15)');
    fireEvent.click(oppTab);
    expect(attr(oppTab, 'aria-pressed')).toBe('true');
    expect(within(dialog).getByText('62 cards')).toBeTruthy();
    expect(within(dialog).getByText('15 cards')).toBeTruthy();
    expect(within(dialog).getByRole('list', { name: 'Mana curve' })).toBeTruthy();

    // Scroll inside detail sheet, tap a card to open card inspector, then close via button and Escape
    sheetBody.scrollTop = 480;
    fireEvent.click(within(dialog).getByRole('button', { name: `Inspect ${spell.name}` }));
    const inspector = screen.getByRole('dialog', { name: `Card inspector: ${spell.name}` });
    expect(within(inspector).getByText(spell.name)).toBeTruthy();
    // Detail sheet remains open underneath
    expect(screen.getByRole('dialog', { name: /GP Miami 2013 Finals/i })).toBeTruthy();

    // Close inspector via Escape -> only inspector closes; scroll, selected side, and "What else was popular?" remain intact
    const doc = (globalThis as { readonly document?: unknown }).document;
    fireEvent.keyDown(doc as never, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: `Card inspector: ${spell.name}` })).toBeNull();
    expect(screen.getByRole('dialog', { name: /GP Miami 2013 Finals/i })).toBeTruthy();
    expect(sheetBody.scrollTop).toBe(480);
    expect(attr(oppTab, 'aria-pressed')).toBe('true');
    expect(attr(popularToggle, 'aria-expanded')).toBe('true');

    // Launch as Deck B directly from sticky dual Play button
    fireEvent.click(playAsJoshBtn);
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'historical-match',
        cohortId: 'gp-miami-2013',
        deckId: 'gp-miami-2013-230039',
        opponentDeckId: 'gp-miami-2013-230045',
      }),
      'bot',
    );

    // Close detail sheet -> restores outer scroll & search
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    expect(outerScroller.scrollTop).toBe(210);
    expect((screen.getByRole('searchbox', { name: 'Search Play Library' }) as { value: string }).value).toBe(
      '2013',
    );
  });

  it('tucks secondary filters inside the collapsed Filters drawer by default on mobile & iPad and opens cleanly on toggle', () => {
    const win = (globalThis as { readonly window?: { innerWidth: number; innerHeight: number } }).window!;
    const prevWidth = win.innerWidth;
    const prevHeight = win.innerHeight;
    try {
      Object.defineProperty(win, 'innerWidth', { configurable: true, value: 390 });
      Object.defineProperty(win, 'innerHeight', { configurable: true, value: 844 });

      const { container } = render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));
      const toggle = screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE });
      expect(attr(toggle, 'aria-expanded')).toBe('false');

      const panel = (
        container as unknown as {
          querySelector: (selector: string) => {
            getAttribute: (name: string) => string | null;
            hidden: boolean;
          };
        }
      ).querySelector('#mtg-lib-filters-panel');
      expect(panel.getAttribute('data-open')).toBe('false');
      expect(panel.hidden).toBe(true);

      // Search, single Category strip, and curated Play a Classic remain immediately accessible without filter clutter
      expect(screen.getByRole('searchbox', { name: 'Search Play Library' })).toBeTruthy();
      expect(screen.getByRole('group', { name: 'Categories' })).toBeTruthy();
      expect(screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF })).toBeTruthy();
      expect(screen.queryByRole('region', { name: PLAY_LIBRARY_QUICK_BAND })).toBeNull();

      // Open compact secondary Filters drawer
      fireEvent.click(toggle);
      expect(attr(toggle, 'aria-expanded')).toBe('true');
      expect(panel.getAttribute('data-open')).toBe('true');
      expect(panel.hidden).toBe(false);

      // Selecting a secondary filter shows active filter count on the Filters button
      const styleGroup = screen.getByRole('group', { name: 'Play style' });
      fireEvent.click(within(styleGroup).getByRole('button', { name: 'Vanguard' }));
      expect(screen.getByRole('button', { name: `${PLAY_LIBRARY_FILTERS_TOGGLE} (1)` })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: `${PLAY_LIBRARY_FILTERS_TOGGLE} (1)` }));
      expect(
        attr(screen.getByRole('button', { name: `${PLAY_LIBRARY_FILTERS_TOGGLE} (1)` }), 'aria-expanded'),
      ).toBe('false');
      expect(panel.getAttribute('data-open')).toBe('false');
      expect(panel.hidden).toBe(true);
    } finally {
      Object.defineProperty(win, 'innerWidth', { configurable: true, value: prevWidth });
      Object.defineProperty(win, 'innerHeight', { configurable: true, value: prevHeight });
    }
  });

  it('covers Caw-Blade, 2012–2017 Standard eras, and all Modern Classics briefings without (DSL)/(Forge) labels', () => {
    const requiredIds = [
      'historical:gp-miami-2013:finals',
      'historical:caw-blade-2011:pt-paris-finals',
      'historical:pt-dka-2012:kibler-vs-finkel',
      'historical:scg-atl-2012:finals',
      'historical:pt-gtc-2013:finals',
      'historical:pt-ths-2013:devotion-clash',
      'historical:pt-ktk-2014:finals',
      'historical:ori-2015:prague-vs-sandiego',
      'historical:worlds-2017:ramunap-vs-scarab',
      'historical:worlds-2017:finals',
      'historical:wmc-2017:gift-vs-uw-control',
      'historical:pt-xln-2017:finals',
      'historical:pt-xln-2017:red-vs-vehicles',
      'historical:pt-rtr-2012-modern:finals',
      'historical:pt-rtr-2012-modern:jund-vs-scapeshift',
      'historical:pt-rtr-2012-modern:affinity-vs-infect',
      'historical:gp-chicago-2012-modern:jund-vs-cawblade',
      'historical:gp-antwerp-2013-modern:twin-vs-jund',
      'historical:pt-bng-2014-modern:finals',
      'historical:pt-bng-2014-modern:affinity-vs-storm',
      'historical:pt-frf-2015-modern:finals',
      'historical:pt-frf-2015-modern:abzan-vs-burn',
      'historical:gp-pittsburgh-2015-modern:finals',
      'historical:gp-la-2016-modern:finals',
      'historical:gp-la-2016-modern:jund-vs-tron',
    ];
    for (const id of requiredIds) {
      const briefing = getMatchupBriefing(id);
      expect(briefing).not.toBeNull();
      expect(briefing!.decks[0].keyCards.length).toBeGreaterThanOrEqual(3);
      expect(briefing!.decks[1].keyCards.length).toBeGreaterThanOrEqual(3);
    }
    for (const briefing of Object.values(MATCHUP_BRIEFINGS)) {
      const texts = [
        briefing.documentedContext,
        briefing.whyInteresting,
        ...briefing.decks.flatMap((deck) => [
          deck.deckLabel,
          deck.keepableOpener,
          deck.turnsOneToFour,
          deck.mistakeToAvoid,
          ...deck.keyCards,
        ]),
        ...(briefing.whatElseWasPopular === undefined
          ? []
          : [briefing.whatElseWasPopular.summary, ...briefing.whatElseWasPopular.archetypes]),
      ];
      for (const text of texts) {
        expect(text).not.toMatch(/\((?:DSL|Forge)\)/i);
      }
    }
  });

  it('places 2015–2017 Standard and 2012–2016 Modern GP cohorts under plain-language era headings', () => {
    const island = { ...BASIC_LANDS[1]!, id: 'era-2015-island' };
    const mountain = { ...BASIC_LANDS[3]!, id: 'era-2017-mountain' };
    const sixty = (id: string) => Array<string>(60).fill(id);
    const fifteen = (id: string) => Array<string>(15).fill(id);
    const makeDeck = (id: string, player: string, archetype: string, eventId: string, cardId: string) => ({
      id,
      name: `${archetype} — ${player}`,
      archetype,
      player,
      placement: '1',
      eventId,
      eventDate: '2017-10-08',
      sourceUrl: 'https://www.mtgtop8.com/event?e=17000&f=ST',
      colors: ['R'] as const,
      mainboard: [{ name: cardId === island.id ? 'Island' : 'Mountain', count: 60 }],
      sideboard: [{ name: cardId === island.id ? 'Island' : 'Mountain', count: 15 }],
      compiledMain: 60,
      totalMain: 60,
      compiledSideboard: 15,
      totalSideboard: 15,
      completeMain: true,
      completeFull: true,
      missingCards: [],
      cardIds: sixty(cardId),
      sideboardCardIds: fifteen(cardId),
    });

    const bundle: CompiledHistoricalDecks = {
      version: 1,
      contentCode: `historical-decks-${'g'.repeat(64)}`,
      cards: [island, mountain],
      cohorts: [
        {
          id: 'ori-2015',
          format: 'standard',
          name: 'Magic Origins 2015 GP Finalists',
          eraLabel: 'Magic Origins (2015)',
          sets: ['ORI'],
          banlistNotes: 'August 2015 ORI Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=10300&f=ST',
          eventDate: '2015-08-30',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            makeDeck('gp-prague-2015-259503', 'Peter Vieren', 'UB Control', 'ori-2015', island.id),
            makeDeck(
              'gp-san-diego-2015-258632',
              'Artur Villela',
              'Golgari Constellation',
              'ori-2015',
              mountain.id,
            ),
          ],
        },
        {
          id: 'worlds-2017',
          format: 'standard',
          name: '2017 World Championship',
          eraLabel: 'KLD–HOU Standard (2017)',
          sets: ['KLD', 'AER', 'AKH', 'HOU'],
          banlistNotes: 'October 2017 Worlds.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=17131&f=ST',
          eventDate: '2017-10-08',
          totalDecks: 3,
          completeMainDecks: 3,
          completeFullDecks: 3,
          topMissingCards: [],
          decks: [
            makeDeck('worlds-2017-305889', 'William Jensen', 'Temur Energy', 'worlds-2017', island.id),
            makeDeck('worlds-2017-305890', 'Javier Dominguez', 'Red Deck Wins', 'worlds-2017', mountain.id),
            makeDeck('worlds-2017-305891', 'Kelvin Chew', 'UB Control', 'worlds-2017', island.id),
          ],
        },
        {
          id: 'gp-chicago-2012-modern',
          format: 'modern',
          name: 'Grand Prix Chicago 2012 Modern Top 8',
          eraLabel: 'Modern 2012–2016',
          sets: ['RTR'],
          banlistNotes: 'November 2012 Modern.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=3809&f=MO',
          eventDate: '2012-11-11',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            makeDeck('gp-chicago-2012-222386', 'Jacob Wilson', 'Jund', 'gp-chicago-2012-modern', mountain.id),
            makeDeck(
              'gp-chicago-2012-222384',
              'Edgar Flores',
              'Caw-Blade',
              'gp-chicago-2012-modern',
              island.id,
            ),
          ],
        },
      ],
    };

    const catalog = buildPlayLibraryCatalog(makeSnapshot({ compiledHistoricalDecks: bundle }));
    const oriEntry = catalog.find((e) => e.id === 'historical:ori-2015:prague-vs-sandiego');
    const worldsRamunapEntry = catalog.find((e) => e.id === 'historical:worlds-2017:ramunap-vs-scarab');
    const worldsFinalsEntry = catalog.find((e) => e.id === 'historical:worlds-2017:finals');
    const chicagoEntry = catalog.find((e) => e.id === 'historical:gp-chicago-2012-modern:jund-vs-cawblade');
    expect(oriEntry?.status.playable).toBe(true);
    expect(oriEntry?.classicEraGroup).toBe('2015 · Magic Origins era');
    expect(worldsRamunapEntry?.status.playable).toBe(true);
    expect(worldsRamunapEntry?.classicEraGroup).toBe('2017 · Amonkhet & Hour of Devastation era');
    expect(worldsFinalsEntry?.status.playable).toBe(true);
    expect(worldsFinalsEntry?.classicEraGroup).toBe('2017 · Ixalan era');
    expect(chicagoEntry?.status.playable).toBe(true);
    expect(chicagoEntry?.classicEraGroup).toBe('2012–2016 · Modern Classics');
  });

  it('exposes staged scd and commander-precons tables natively in Commander shelf and launches 1v1', () => {
    const catalog = buildPlayLibraryCatalog(
      makeSnapshot({
        nativeOnly: true,
        stagedSets: [
          {
            stem: 'scd',
            name: 'Starter Commander Decks 2022',
            code: 'SCD',
            what: 'Native Commander',
            cardCount: 400,
            reduced: false,
            origin: 'official',
            setUrl: 'sets/scd/set.json',
            artUrl: 'sets/scd/art.json',
            commanderTableUrl: 'sets/scd/commander-table.json',
          },
          {
            stem: 'commander-precons',
            name: 'Commander Preconstructed Decks',
            code: 'COMMANDER-PRECONS',
            what: 'Native Commander',
            cardCount: 180,
            reduced: false,
            origin: 'official',
            setUrl: 'sets/commander-precons/set.json',
            artUrl: 'sets/commander-precons/art.json',
            commanderTableUrl: 'sets/commander-precons/commander-table.json',
          },
        ],
      }),
    );

    const scdEntry = catalog.find((entry) => entry.id === 'commander:scd');
    const preconsEntry = catalog.find((entry) => entry.id === 'commander:commander-precons');
    expect(scdEntry?.status.playable).toBe(true);
    expect(scdEntry?.engine).toBe('kernel');
    expect(scdEntry?.launch).toEqual({
      kind: 'commander-1v1',
      sourceStem: 'commander:scd',
      deckId: 'first-flight',
      opponentDeckId: 'draconic-destruction',
    });

    expect(preconsEntry?.status.playable).toBe(true);
    expect(preconsEntry?.engine).toBe('kernel');
    expect(
      preconsEntry?.contents.kind === 'decklist'
        ? preconsEntry.contents.deckOptions?.map((opt) => opt.id)
        : undefined,
    ).toEqual([
      'elven-empire',
      'plunder-the-graves',
      'invent-superiority',
      'mardu-surge',
      'undead-unleashed',
      'veloci-ramp-tor',
      'draconic-domination',
      'dance-of-the-elements',
      'eldrazi-unbound',
      'vampiric-bloodlust',
      'heavenly-inferno',
      'world-shaper',
      'explorers-of-the-deep',
    ]);
    expect(preconsEntry?.launch).toEqual({
      kind: 'commander-1v1',
      sourceStem: 'commander:commander-precons',
      deckId: 'elven-empire',
      opponentDeckId: 'plunder-the-graves',
    });

    const onLaunch = vi.fn();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({
          nativeOnly: true,
          stagedSets: [
            {
              stem: 'commander-precons',
              name: 'Commander Preconstructed Decks',
              code: 'COMMANDER-PRECONS',
              what: 'Native Commander',
              cardCount: 180,
              reduced: false,
              origin: 'official',
              setUrl: 'sets/commander-precons/set.json',
              artUrl: 'sets/commander-precons/art.json',
              commanderTableUrl: 'sets/commander-precons/commander-table.json',
            },
          ],
        }),
        onLaunch,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Commander Preconstructed Decks/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Play as Elven Empire' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Play as Plunder the Graves' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play as Plunder the Graves' }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'commander-1v1',
        sourceStem: 'commander:commander-precons',
        deckId: 'plunder-the-graves',
        opponentDeckId: 'elven-empire',
      }),
      'bot',
    );
  });
});

describe('PlayLibrary layout & touch CSS invariants', () => {
  it('returns curated 1v1 Commander matchup briefings for featured pairs', () => {
    const elvenVsPlunder = getMatchupBriefing(
      'commander:commander-precons',
      'elven-empire',
      'plunder-the-graves',
    );
    const inventVsMardu = getMatchupBriefing(
      'commander:commander-precons',
      'invent-superiority',
      'mardu-surge',
    );
    const undeadVsVeloci = getMatchupBriefing(
      'commander:commander-precons',
      'undead-unleashed',
      'veloci-ramp-tor',
    );
    const draconicVsElements = getMatchupBriefing(
      'commander:commander-precons',
      'draconic-domination',
      'dance-of-the-elements',
    );
    const eldraziVsVampires = getMatchupBriefing(
      'commander:commander-precons',
      'eldrazi-unbound',
      'vampiric-bloodlust',
    );
    const heavenlyVsWorldShaper = getMatchupBriefing(
      'commander:commander-precons',
      'heavenly-inferno',
      'world-shaper',
    );
    const explorersVsWorldShaper = getMatchupBriefing(
      'commander:commander-precons',
      'explorers-of-the-deep',
      'world-shaper',
    );

    expect(elvenVsPlunder?.decks.map((d) => d.deckId)).toEqual(['elven-empire', 'plunder-the-graves']);
    expect(inventVsMardu?.decks.map((d) => d.deckId)).toEqual(['invent-superiority', 'mardu-surge']);
    expect(undeadVsVeloci?.decks.map((d) => d.deckId)).toEqual(['undead-unleashed', 'veloci-ramp-tor']);
    expect(undeadVsVeloci?.decks[0].keyCards).toContain('Wilhelt, the Rotcleaver');
    expect(undeadVsVeloci?.decks[1].keyCards).toContain('Pantlaza, Sun-Favored');
    expect(draconicVsElements?.decks.map((d) => d.deckId)).toEqual([
      'draconic-domination',
      'dance-of-the-elements',
    ]);
    expect(draconicVsElements?.decks[0].keyCards).toContain('The Ur-Dragon');
    expect(draconicVsElements?.decks[1].keyCards).toContain('Ashling, the Limitless');
    expect(eldraziVsVampires?.decks.map((d) => d.deckId)).toEqual(['eldrazi-unbound', 'vampiric-bloodlust']);
    expect(eldraziVsVampires?.decks[0].keyCards).toContain('Zhulodok, Void Gorger');
    expect(eldraziVsVampires?.decks[1].keyCards).toContain('Edgar Markov');
    expect(heavenlyVsWorldShaper?.decks.map((d) => d.deckId)).toEqual(['heavenly-inferno', 'world-shaper']);
    expect(heavenlyVsWorldShaper?.decks[0].keyCards).toContain('Kaalia of the Vast');
    expect(heavenlyVsWorldShaper?.decks[1].keyCards).toContain('Hearthhull, the Worldseed');
    expect(explorersVsWorldShaper?.decks.map((d) => d.deckId)).toEqual([
      'explorers-of-the-deep',
      'world-shaper',
    ]);
    expect(explorersVsWorldShaper?.decks[0].keyCards).toContain('Hakbal of the Surging Soul');
    expect(explorersVsWorldShaper?.decks[1].keyCards).toContain('Hearthhull, the Worldseed');
  });

  it('defines responsive drawer rules for phone/Retroid and >=44px touch targets without raw color literals', () => {
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-lib-sheet-backdrop');
    expect(css).toContain(".mtg-lib-filters:not([data-open='true'])");
    expect(css).toContain('.mtg-lib-cardpeek-backdrop');
    expect(css).toContain('.mtg-lib-rail');
    expect(css).toContain('scroll-snap-type: x mandatory');
    expect(css).toContain('min-width: 700px');
    expect(css).toContain('min-width: 1024px');
    expect(css).toContain('max-width: 48rem');
    expect(css).toContain('max-height: 36rem');
    expect(css).toContain(`min-block-size: ${String(TOUCH_TARGET_PX)}px`);
  });

  it('applies WUBRG identity attributes, resolves offline bundle art without extra fetches, and closes Filters via Done', () => {
    const bundle = makeHistoricalBundle();
    const withArt: CompiledHistoricalDecks = {
      ...bundle,
      art: {
        'his-5-forest': 'sets/historical-decks/art/mock-forest.jpg',
      },
    };
    const { container } = render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({ compiledHistoricalDecks: withArt }),
        onLaunch: vi.fn(),
      }),
    );

    const ktkCard = screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals featured setup/i });
    expect(attr(ktkCard, 'data-identity')).toBe('m');
    expect(attr(ktkCard, 'data-colors')).toBe('wubrg');

    const gpCard = screen.getByRole('article', {
      name: /GP Miami 2013 Finals — Jund vs Reanimator featured setup/i,
    });
    const gpHeroImg = (
      gpCard as unknown as {
        querySelector: (s: string) => { getAttribute: (k: string) => string | null } | null;
      }
    ).querySelector('.mtg-lib-card__hero-img');
    expect(gpHeroImg?.getAttribute('src')).toBe('sets/historical-decks/art/mock-forest.jpg');

    // Paris 2011 uses Island/Mountain/Plains which have no art entry in this fixture -> falls back cleanly
    const parisCard = screen.getByRole('article', {
      name: /PT Paris 2011 Finals — Caw-Blade vs Boros featured setup/i,
    });
    const parisHero = (
      parisCard as unknown as {
        querySelector: (s: string) => { getAttribute: (k: string) => string | null } | null;
      }
    ).querySelector('.mtg-lib-card__hero');
    expect(parisHero?.getAttribute('data-has-art')).toBe('false');

    // Filters drawer opens, selects a filter, clears all, and closes cleanly with Done
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE }));
    const panel = (
      container as unknown as { querySelector: (s: string) => { hidden: boolean } }
    ).querySelector('#mtg-lib-filters-panel');
    expect(panel.hidden).toBe(false);
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Play style' })).getByRole('button', { name: 'Vanguard' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: PLAY_LIBRARY_FILTERS_TOGGLE })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(panel.hidden).toBe(true);
  });
});

describe('Unfinished Saves hygiene for native constructed matches', () => {
  function makeCheckpointSession(choices: readonly number[], finished: boolean) {
    const setup: GameSetup = {
      seed: 'native-hygiene-seed',
      decks: [
        { name: 'Deck A', cards: Array<(typeof BASIC_LANDS)[0]>(60).fill(BASIC_LANDS[0]!) },
        { name: 'Deck B', cards: Array<(typeof BASIC_LANDS)[1]>(60).fill(BASIC_LANDS[1]!) },
      ],
      startingPlayer: 0,
      maximumTurns: 1,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    let session = createSession(setup, seats);
    if (finished) {
      for (let i = 0; i < 2000 && session.result === null; i += 1) {
        session = choose(session, 0);
      }
    } else {
      for (let i = 0; i < choices.length && session.result === null; i += 1) {
        session = choose(session, choices[i]!);
      }
    }
    const { seats: _seats, ...rest } = session;
    return rest;
  }

  function stagedConstructedRow(stem: string, code: string) {
    return {
      stem,
      name: code,
      code,
      what: 'Constructed',
      cardCount: 100,
      reduced: false,
      origin: 'official' as const,
      setUrl: `sets/${stem}/set.json`,
      nativeConstructedInventoryUrl: `sets/${stem}/native-constructed.json`,
    };
  }

  it('filters out 0-choice and finished native matches, and clears all stacked matches for a format in one Clear', () => {
    const writeNativeWithCheckpoint = (
      formatId: string,
      matchId: string,
      seed: string,
      choices: readonly number[],
      finished: boolean,
    ) => {
      const decks = ['deck-a', 'deck-b'] as const;
      expect(saveNativeMatch(formatId, matchId, { seed, requested: [...decks], decks: [...decks] })).toBe(
        true,
      );
      const ckKey = nativeMatchCheckpointKey(`printed:${formatId}`, matchId, decks, seed);
      const session = makeCheckpointSession(choices, finished);
      expect(
        saveCheckpoint(ckKey, {
          viewer: 0,
          rolled: true,
          strong: false,
          autoPass: DEFAULT_AUTO_PASS,
          watchBeats: new Set(),
          session: {
            ...session,
            state: { ...session.state, config: { ...session.state.config, seed } },
          },
        }),
      ).toBe(true);
    };

    // RTR opened without making any choices (0 choices) AND a finished RTR match -> neither surfaces
    writeNativeWithCheckpoint('rtr', 'rtr/saved-match-unstarted', 'rtr-seed-0', [], false);
    writeNativeWithCheckpoint('rtr', 'rtr/saved-match-done', 'rtr-seed-done', [0], true);
    expect(listNativeMatches('rtr')).toEqual([]);

    // M11 has two stacked in-progress matches -> surfaced once, and one 2-tap Clear wipes all stacked M11 saves
    writeNativeWithCheckpoint('m11', 'm11/saved-match-old', 'm11-seed-old', [0], false);
    writeNativeWithCheckpoint('m11', 'm11/saved-match-new', 'm11-seed-new', [0, 0], false);
    expect(listNativeMatches('m11')).toHaveLength(2);

    const view = render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({
          qualifiedConstructedFormats: new Set(['m11', 'rtr']),
          stagedSets: [stagedConstructedRow('m11', 'M11'), stagedConstructedRow('rtr', 'RTR')],
        }),
        onLaunch: vi.fn(),
        onResume: vi.fn(),
      }),
    );

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (1)')).toBeTruthy();
    expect(within(quickBand).getByText('Magic 2011 (M11)')).toBeTruthy();
    expect(within(quickBand).queryByText('Return to Ravnica (RTR)')).toBeNull();

    fireEvent.click(within(quickBand).getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Confirm clear?' }));

    expect(readNativeMatch('m11', 'm11/saved-match-new')).toBeNull();
    expect(readNativeMatch('m11', 'm11/saved-match-old')).toBeNull();
    expect(listNativeMatches('m11')).toEqual([]);

    view.unmount();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({
          qualifiedConstructedFormats: new Set(['m11', 'rtr']),
          stagedSets: [stagedConstructedRow('m11', 'M11'), stagedConstructedRow('rtr', 'RTR')],
        }),
        onLaunch: vi.fn(),
        onResume: vi.fn(),
      }),
    );
    expect(screen.queryByText(/Unfinished Saves \(/i)).toBeNull();
  });
});

describe('Draft Play Again vs Draft Deck persistence', () => {
  it('opens a completed draft deck instead of wiping draftSession when tapping Play Again / Open Draft Deck', () => {
    const packIds = Array.from({ length: 14 }, (_, i) => `rtr-${String(i + 1).padStart(3, '0')}`);
    const picks = Array.from({ length: 42 }, (_, i) => `rtr-pick-${String(i + 1)}`);
    const completedDraft = {
      version: 2 as const,
      seed: 'rtr-completed-draft-seed',
      picks,
      packIds,
      botPolicy: 'draftmancer-simple/v1' as const,
    };
    localStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify(completedDraft));
    writeDraftSessionSource({ sourceStem: 'rtr', setCode: 'RTR', setName: 'Return to Ravnica' });
    localStorage.setItem(
      draftBuildStorageKey(completedDraft.seed),
      JSON.stringify({ version: 1, poolIds: picks, chosen: picks.map((_, i) => i), basics: null }),
    );
    expect(isDraftSessionComplete(completedDraft)).toBe(true);

    localStorage.setItem(
      PLAY_LIBRARY_LAST_MATCHUP_KEY,
      JSON.stringify({
        entryId: 'draft:rtr',
        title: 'Return to Ravnica (RTR) Draft',
        summary: 'Draft · Bot',
        mode: 'Draft',
        opponent: 'bot',
        target: { kind: 'draft', sourceStem: 'rtr', seed: completedDraft.seed },
        seed: completedDraft.seed,
        updatedAt: Date.now(),
      }),
    );

    const onLaunch = vi.fn();
    const onResume = vi.fn();
    const snapshot = makeSnapshot({
      draftSession: completedDraft,
      stagedSets: [
        {
          stem: 'rtr',
          name: 'Return to Ravnica',
          code: 'RTR',
          what: 'Limited',
          cardCount: 274,
          reduced: false,
          origin: 'official',
          setUrl: 'sets/rtr/set.json',
          nativeLimitedModes: ['draft', 'sealed'],
        },
      ],
    });

    const view = render(h(PlayLibrary, { snapshot, onLaunch, onResume }));
    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Draft Deck')).toBeTruthy();

    // Clicking Open Draft Deck on Last Matchup routes through onResume and preserves draftSession
    const openBtns = within(quickBand).getAllByRole('button', { name: 'Open Draft Deck' });
    expect(openBtns.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(openBtns[openBtns.length - 1]!);
    expect(onResume).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'draft-session', sourceStem: 'rtr' } }),
    );
    expect(onLaunch).not.toHaveBeenCalled();
    expect(readDraftSession()).toEqual(completedDraft);

    // Explicit New Draft button on Last Matchup passes newDraft: true, while withLaunchSeed strips newDraft
    fireEvent.click(within(quickBand).getByRole('button', { name: 'New Draft' }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'draft', sourceStem: 'rtr', newDraft: true }),
      'bot',
    );
    const savedHistory = readLastMatchup();
    expect(savedHistory?.target.kind).toBe('draft');
    if (savedHistory?.target.kind === 'draft') {
      expect(savedHistory.target.newDraft).toBeUndefined();
    }
    const stripped = withLaunchSeed({ kind: 'draft', sourceStem: 'rtr', newDraft: true }, 's2');
    expect(stripped).toEqual({ kind: 'draft', sourceStem: 'rtr', seed: 's2' });

    view.unmount();

    // PlayLibraryDetail requires 2-tap confirmation on New Draft when an active draft exists
    render(h(PlayLibrary, { snapshot, onLaunch, onResume }));
    const draftShelf = screen.getByRole('region', { name: 'Draft & Sealed' });
    fireEvent.click(within(draftShelf).getByRole('button', { name: /Return to Ravnica \(RTR\) Draft/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /Open draft deck/i })).toBeTruthy();
    const detailNewBtn = within(dialog).getByRole('button', { name: 'New Draft' });
    fireEvent.click(detailNewBtn);
    expect(within(dialog).getByRole('button', { name: 'Confirm New Draft?' })).toBeTruthy();
    expect(readDraftSession()).toEqual(completedDraft);
  });

  it('resolves card hero artwork for official Set Theme Constructed entries such as XLN and M13', () => {
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot({
          qualifiedConstructedFormats: new Set([...NATIVE_CONSTRUCTED_FORMATS, 'xln', 'm13']),
          stagedSets: [
            {
              stem: 'xln',
              name: 'Ixalan',
              code: 'XLN',
              what: 'Constructed',
              cardCount: 279,
              reduced: false,
              origin: 'official',
              setUrl: 'sets/xln/set.json',
              nativeConstructedInventoryUrl: 'sets/xln/native-constructed-inventory.json',
            },
            {
              stem: 'm13',
              name: 'Magic 2013',
              code: 'M13',
              what: 'Constructed',
              cardCount: 249,
              reduced: false,
              origin: 'official',
              setUrl: 'sets/m13/set.json',
              nativeConstructedInventoryUrl: 'sets/m13/native-constructed-inventory.json',
            },
          ],
        }),
        onLaunch: vi.fn(),
      }),
    );
    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Constructed' }));
    const xlnBtn = screen.getByRole('button', { name: /Ixalan \(XLN\)/i });
    const xlnImg = (
      xlnBtn as unknown as {
        closest: (s: string) => {
          querySelector: (s: string) => { getAttribute: (k: string) => string | null } | null;
        } | null;
      }
    )
      .closest('.mtg-lib-card')
      ?.querySelector('.mtg-lib-card__thumb-img');
    expect(xlnImg?.getAttribute('src')).toContain('cards.scryfall.io/art_crop');
    const m13Btn = screen.getByRole('button', { name: /Magic 2013 \(M13\)/i });
    const m13Img = (
      m13Btn as unknown as {
        closest: (s: string) => {
          querySelector: (s: string) => { getAttribute: (k: string) => string | null } | null;
        } | null;
      }
    )
      .closest('.mtg-lib-card')
      ?.querySelector('.mtg-lib-card__thumb-img');
    expect(m13Img?.getAttribute('src')).toContain('cards.scryfall.io/art_crop');
  });
});
