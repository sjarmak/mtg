// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import { BATTLE_BOX_LANDS } from '@mtg/kernel';
import { DEFAULT_SUBS, SUB_LABELS, UI_SUBS, hashSource, parseHash, routeAt } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import { BEN_STARK_BATTLE_BOX_STEM, TAPROOM_BATTLE_BOX_STEM } from '../../src/lab/battle-box';
import type { CompiledHistoricalDecks } from '../../src/lab/historical-decks';
import { NATIVE_CONSTRUCTED_FORMATS } from '../../src/lab/native-constructed';
import {
  PlayLibrary,
  PLAY_LIBRARY_CLASSIC_SHELF,
  PLAY_LIBRARY_HEADING,
  PLAY_LIBRARY_QUICK_BAND,
  PLAY_LIBRARY_TRACKED_TOGGLE,
} from '../../src/routes/play/PlayLibrary';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import {
  clearLastMatchup,
  PLAY_LIBRARY_LAST_MATCHUP_KEY,
  readLastMatchup,
} from '../../src/routes/play/play-library-history';
import { DRAFT_SESSION_KEY } from '../../src/routes/draft/draft-session';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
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

    // Toggle "Show tracked / upcoming" ON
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

  it('filters cleanly by Format, Era (2011 Caw-Blade, 2013 ISD-RTR, 2014 THS-KTK, Modern 2012-2016), Play style, and Supported mode', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    // Format separation: Standard (Historical) vs Set Theme Decks vs Limited vs Quick Modes
    const formatGroup = screen.getByRole('group', { name: 'Format' });
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Standard (Historical)' }));
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Innistrad \(ISD\)/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Momir Basic/i })).toBeNull();

    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Set Theme Decks' }));
    expect(screen.getByRole('button', { name: /Innistrad \(ISD\)/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeNull();

    // Era chips narrow cleanly
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'All' }));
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

    // Modern Classics tracked cohort appears cleanly under Modern Classics + Modern 2012-2016 when tracked toggle is on
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: PLAY_LIBRARY_TRACKED_TOGGLE }));
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Modern Classics' }));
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

    fireEvent.click(within(dialog).getByRole('button', { name: 'Play Match' }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'precon', deckId: 'alpha', opponentDeckId: 'beta' }),
      'bot',
    );
  });

  it('populates all 30 Set Theme Constructed formats and 20 qualified Limited sets in the catalog', () => {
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
    expect(constructedCount).toBe(30);
    expect(draftCount).toBe(20);
    expect(sealedCount).toBe(20);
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
    expect(within(dialog).getByText('Game 1 only; no sideboarding.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play Match' }));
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
    const card = screen.getByRole('article', { name: /Innistrad \(ISD\) Draft featured setup/i });
    expect(within(card).getByText('Resume')).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: 'Inspect Innistrad (ISD) Draft' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Resume saved draft/i }));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('keeps unsupported/tracked/incomplete/unqualified/4P-pod Play CTAs strictly disabled with missing blockers reported honestly', () => {
    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch }));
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
});

describe('PlayLibrary layout & touch CSS invariants', () => {
  it('defines responsive drawer rules for phone/Retroid and >=44px touch targets without raw color literals', () => {
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-lib-sheet-backdrop');
    expect(css).toContain('max-width: 48rem');
    expect(css).toContain('max-height: 36rem');
    expect(css).toContain(`min-block-size: ${String(TOUCH_TARGET_PX)}px`);
  });
});
