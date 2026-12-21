// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BASIC_LANDS, exampleCard, parseCard, type Card } from '@mtg/dsl';
import type { CompiledHistoricalDecks } from '../../src/lab/historical-decks';
import type { CommanderTable } from '../../src/lab/commander-table';
import { NATIVE_CONSTRUCTED_FORMATS } from '../../src/lab/native-constructed';
import { DeckCard } from '../../src/routes/deck/DeckCard';
import {
  computePopularityRank,
  FAVORITE_CONSTRUCTED_SET_PILLS,
  FAVORITE_CORE_SETS,
  TOP_FAVORITE_SETS,
} from '../../src/routes/play/constructed-explorer';
import { PlayLibrary } from '../../src/routes/play/PlayLibrary';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import { PreconPicker } from '../../src/routes/play/PreconPicker';
import type { PlayableDeck } from '../../src/routes/play/playable-deck';
import { uiStyleSheet } from '../../src/styles/index';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function attr(node: unknown, name: string): string | null {
  return (node as { readonly getAttribute: (key: string) => string | null }).getAttribute(name);
}

function makeTestCard(
  fixtureId:
    | 'slc-skywatch-sentinel'
    | 'slc-emberflow-raider'
    | 'slc-windrider-drake'
    | 'slc-radiant-charge'
    | 'slc-bronze-monument',
  overrides: {
    readonly id: string;
    readonly name: string;
    readonly setCode?: string;
    readonly rarity?: Card['rarity'];
    readonly supertypes?: Card['supertypes'];
    readonly colors?: Card['colors'];
    readonly manaCost?: Record<string, number>;
  },
): Card {
  const base = exampleCard(fixtureId);
  return parseCard({
    ...base,
    id: overrides.id,
    name: overrides.name,
    rarity: overrides.rarity ?? base.rarity,
    set: { code: overrides.setCode ?? base.set.code, collectorNumber: base.set.collectorNumber },
    ...(overrides.supertypes === undefined ? {} : { supertypes: overrides.supertypes }),
    ...(overrides.colors === undefined ? {} : { colors: overrides.colors }),
    ...(overrides.manaCost === undefined ? {} : { manaCost: overrides.manaCost }),
  });
}

function makeHistoricalBundle(): CompiledHistoricalDecks {
  const plains = { ...BASIC_LANDS[0]!, id: 'ce-plains' };
  const island = { ...BASIC_LANDS[1]!, id: 'ce-island' };
  const swamp = { ...BASIC_LANDS[2]!, id: 'ce-swamp' };
  const mountain = { ...BASIC_LANDS[3]!, id: 'ce-mountain' };
  const forest = { ...BASIC_LANDS[4]!, id: 'ce-forest' };
  const soldier = makeTestCard('slc-skywatch-sentinel', {
    id: 'ce-sentinel',
    name: 'Skywatch Sentinel',
    setCode: 'KTK',
  });
  const charge = makeTestCard('slc-radiant-charge', {
    id: 'ce-charge',
    name: 'Radiant Charge',
    setCode: 'KTK',
  });
  const relic = makeTestCard('slc-bronze-monument', {
    id: 'ce-monument',
    name: 'Bronze Monument',
    setCode: 'KTK',
  });
  const fifteen = (id: string) => Array<string>(15).fill(id);

  const deckFrom = (
    id: string,
    player: string,
    archetype: string,
    placement: string,
    eventId: string,
    eventDate: string,
    colors: Card['colors'],
  ) => ({
    id,
    name: `${eventId} #${placement} — ${player} (${archetype})`,
    archetype,
    player,
    placement,
    eventId,
    eventDate,
    sourceUrl: `https://example.invalid/${id}`,
    colors,
    mainboard: [
      { name: soldier.name, count: 20 },
      { name: charge.name, count: 12 },
      { name: relic.name, count: 4 },
      { name: 'Plains', count: 24 },
    ],
    sideboard: [{ name: 'Island', count: 15 }],
    compiledMain: 60,
    totalMain: 60,
    compiledSideboard: 15,
    totalSideboard: 15,
    completeMain: true,
    completeFull: true,
    missingCards: [],
    cardIds: [
      ...Array<string>(20).fill(soldier.id),
      ...Array<string>(12).fill(charge.id),
      ...Array<string>(4).fill(relic.id),
      ...Array<string>(24).fill(plains.id),
    ],
    sideboardCardIds: fifteen(island.id),
  });

  return {
    version: 1,
    contentCode: `historical-decks-${'f'.repeat(64)}`,
    cards: [plains, island, swamp, mountain, forest, soldier, charge, relic],
    art: {
      [soldier.id]: 'https://art.example.invalid/sentinel.jpg',
    },
    cohorts: [
      {
        id: 'pt-ktk-2014',
        format: 'standard',
        name: 'Pro Tour Khans of Tarkir 2014 Top 8',
        eraLabel: 'THS–KTK Standard (2014)',
        sets: ['THS', 'BNG', 'JOU', 'M15', 'KTK'],
        banlistNotes: 'October 2014 THS–KTK Standard.',
        sourceUrl: 'https://example.invalid/pt-ktk-2014',
        eventDate: '2014-10-12',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          deckFrom('pt-ktk-2014-247645', 'Ari Lax', 'Abzan Midrange', '1', 'pt-ktk-2014', '2014-10-12', [
            'W',
            'B',
            'G',
          ]),
          deckFrom('pt-ktk-2014-247650', 'Shaun McLaren', 'Jeskai Tempo', '2', 'pt-ktk-2014', '2014-10-12', [
            'U',
            'R',
            'W',
          ]),
        ],
      },
      {
        id: 'caw-blade-2011',
        format: 'standard',
        name: '2011 Caw-Blade Standard',
        eraLabel: 'ZEN–NPH Standard (2011)',
        sets: ['ZEN', 'WWK', 'ROE', 'M11', 'SOM', 'MBS', 'NPH'],
        banlistNotes: 'February 2011 ZEN–MBS Standard.',
        sourceUrl: 'https://example.invalid/pt-paris-2011',
        eventDate: '2011-02-13',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          deckFrom('pt-paris-2011-209238', 'Ben Stark', 'Mystic Caw Go', '1', 'pt-paris-2011', '2011-02-13', [
            'W',
            'U',
          ]),
          deckFrom(
            'pt-paris-2011-209239',
            'Paul Rietzl',
            'Boros Landfall',
            '2',
            'pt-paris-2011',
            '2011-02-13',
            ['R', 'W'],
          ),
        ],
      },
      {
        id: 'pt-rtr-2012-modern',
        format: 'modern',
        name: 'Pro Tour Return to Ravnica 2012 (Modern)',
        eraLabel: 'Modern 2012–2016',
        sets: ['MRD', 'ZEN', 'SOM', 'ISD', 'RTR'],
        banlistNotes: 'October 2012 Modern.',
        sourceUrl: 'https://example.invalid/pt-rtr-2012',
        eventDate: '2012-10-21',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          deckFrom(
            'pt-rtr-2012-221862',
            'Stanislav Cifka',
            'Sunny Side Up',
            '1',
            'pt-rtr-2012-modern',
            '2012-10-21',
            ['W', 'U'],
          ),
          deckFrom('pt-rtr-2012-221864', 'Yuuya Watanabe', 'Jund', '2', 'pt-rtr-2012-modern', '2012-10-21', [
            'B',
            'R',
            'G',
          ]),
        ],
      },
      {
        id: 'gp-la-2016-modern',
        format: 'modern',
        name: 'Grand Prix Los Angeles 2016 (Modern)',
        eraLabel: 'Modern 2012–2016',
        sets: ['MRD', 'ZEN', 'SOM', 'ISD', 'RTR', 'KTK', 'BFZ', 'OGW', 'SOI'],
        banlistNotes: 'May 2016 Modern.',
        sourceUrl: 'https://example.invalid/gp-la-2016',
        eventDate: '2016-05-22',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          deckFrom('gp-la-2016-271903', 'Simon Slutsky', 'Merfolk', '1', 'gp-la-2016-modern', '2016-05-22', [
            'U',
          ]),
          deckFrom('gp-la-2016-271919', 'Ethan Brown', 'Affinity', '2', 'gp-la-2016-modern', '2016-05-22', [
            'W',
            'U',
            'B',
            'R',
          ]),
        ],
      },
      {
        id: 'pt-bng-2014-modern',
        format: 'modern',
        name: 'Pro Tour Born of the Gods 2014 (Modern)',
        eraLabel: 'Modern 2012–2016',
        sets: ['MRD', 'TSP', 'LRW', 'BNG'],
        banlistNotes: 'February 2014 Modern.',
        sourceUrl: 'https://example.invalid/pt-bng-2014',
        eventDate: '2014-02-23',
        totalDecks: 2,
        completeMainDecks: 2,
        completeFullDecks: 2,
        topMissingCards: [],
        decks: [
          deckFrom(
            'pt-bng-2014-238473',
            'Shaun McLaren',
            'UWr Control',
            '1',
            'pt-bng-2014-modern',
            '2014-02-23',
            ['W', 'U', 'R'],
          ),
          deckFrom(
            'pt-bng-2014-238469',
            'Jacob Wilson',
            'Melira Pod',
            '2',
            'pt-bng-2014-modern',
            '2014-02-23',
            ['W', 'B', 'G'],
          ),
        ],
      },
    ],
  };
}

function makeSnapshot(overrides: Partial<PlayLibraryDeviceSnapshot> = {}): PlayLibraryDeviceSnapshot {
  const stagedCodes = ['isd', 'ktk', 'rtr', 'roe', 'akh-hou', 'm11', 'm13', 'ori', 'ths', 'm10'];
  return {
    stagedSets: [
      ...stagedCodes.map((stem) => ({
        stem,
        name: stem.toUpperCase(),
        code: stem.toUpperCase(),
        what: 'Constructed',
        cardCount: 240,
        reduced: false,
        origin: 'official' as const,
        setUrl: `sets/${stem}/set.json`,
        nativeConstructedInventoryUrl: `sets/${stem}/native-constructed.json`,
      })),
      {
        stem: 'commander-precons',
        name: 'Commander Preconstructed Decks',
        code: 'COMMANDER-PRECONS',
        what: 'Native Commander',
        cardCount: 180,
        reduced: false,
        origin: 'official' as const,
        setUrl: 'sets/commander-precons/set.json',
        artUrl: 'sets/commander-precons/art.json',
        commanderTableUrl: 'sets/commander-precons/commander-table.json',
      },
    ],
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    compiledHistoricalDecks: makeHistoricalBundle(),
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set([...NATIVE_CONSTRUCTED_FORMATS, ...stagedCodes]),
    fallbackCards: [],
    fallbackSetReady: false,
    fallbackSetName: null,
    fallbackSetCode: null,
    fallbackPrecons: null,
    draftSession: null,
    draftSessionSource: null,
    sealedSession: null,
    sealedSessionSource: null,
    savedGames: [],
    chaosStems: [],
    ...overrides,
  };
}

describe('Constructed Explorer metadata & Favorite Sets priority', () => {
  it('populates legalSets, year, tournamentName, and popularityRank prioritizing Top 5 Favorite Sets and Favorite Core Sets', () => {
    const catalog = buildPlayLibraryCatalog(makeSnapshot());
    const ptKtk = catalog.find((entry) => entry.id === 'historical:pt-ktk-2014:finals');
    expect(ptKtk?.legalSets).toEqual(['THS', 'BNG', 'JOU', 'M15', 'KTK']);
    expect(ptKtk?.year).toBe(2014);
    expect(ptKtk?.tournamentName).toBe('Pro Tour Khans of Tarkir 2014 Top 8');

    const rtrTheme = catalog.find((entry) => entry.id === 'constructed:rtr');
    const isdTheme = catalog.find((entry) => entry.id === 'constructed:isd');
    const akhTheme = catalog.find((entry) => entry.id === 'constructed:akh-hou');
    const ktkTheme = catalog.find((entry) => entry.id === 'constructed:ktk');
    const roeTheme = catalog.find((entry) => entry.id === 'constructed:roe');
    const m11Theme = catalog.find((entry) => entry.id === 'constructed:m11');
    const m13Theme = catalog.find((entry) => entry.id === 'constructed:m13');
    const oriTheme = catalog.find((entry) => entry.id === 'constructed:ori');
    const thsTheme = catalog.find((entry) => entry.id === 'constructed:ths');
    const m10Theme = catalog.find((entry) => entry.id === 'constructed:m10');

    expect(ktkTheme?.legalSets).toEqual(['KTK']);
    expect(ktkTheme?.year).toBe(2014);
    expect(rtrTheme?.popularityRank).toBeDefined();

    // Top 5 Favorite Sets outrank Favorite Core Sets, which outrank other sets
    for (const fav of [rtrTheme, isdTheme, akhTheme, ktkTheme, roeTheme]) {
      for (const core of [m11Theme, m13Theme, oriTheme]) {
        expect(fav!.popularityRank!).toBeLessThan(core!.popularityRank!);
      }
    }
    for (const core of [m11Theme, m13Theme, oriTheme]) {
      for (const other of [thsTheme, m10Theme]) {
        expect(core!.popularityRank!).toBeLessThan(other!.popularityRank!);
      }
    }

    expect(TOP_FAVORITE_SETS).toEqual(['RTR', 'ISD', 'AKH-HOU', 'KTK', 'ROE']);
    expect(FAVORITE_CORE_SETS).toEqual(['M11', 'M13', 'ORI']);
    expect(FAVORITE_CONSTRUCTED_SET_PILLS).toContain('AKH-HOU');
    expect(computePopularityRank({ sets: ['RTR'], format: 'Set Theme Decks' })).toBeLessThan(
      computePopularityRank({ sets: ['M11'], format: 'Set Theme Decks' }),
    );
  });

  it('filters Standard decks by Includes set = KTK to return PT KTK 2014 and KTK Set Theme decks', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Constructed' }));

    const explorer = screen.getByRole('region', { name: 'Constructed Explorer' });
    const includeSetGroup = within(explorer).getByRole('group', { name: 'Includes set' });
    fireEvent.click(within(includeSetGroup).getByRole('button', { name: 'KTK' }));

    // Includes both PT KTK 2014 Standard, GP LA 2016 Modern (has KTK), and KTK Set Theme
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Khans of Tarkir \(KTK\)/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT Paris 2011 Finals/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Innistrad \(ISD\)/i })).toBeNull();

    // Narrow to Standard (Historical) keeps PT KTK 2014 and drops Modern & Set Theme decks
    const formatGroup = within(explorer).getByRole('group', { name: 'Constructed format' });
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Standard (Historical)' }));
    expect(screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /GP Los Angeles 2016 Modern Finals/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Khans of Tarkir \(KTK\)/i })).toBeNull();
  });

  it('filters Modern Classics by Includes set, Year, and Sort accurately', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Constructed' }));

    const explorer = screen.getByRole('region', { name: 'Constructed Explorer' });
    const formatGroup = within(explorer).getByRole('group', { name: 'Constructed format' });
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Modern Classics' }));

    // Filter by RTR includes PT RTR 2012 and GP LA 2016, excludes PT BNG 2014 (no RTR in fixture)
    const includeSetGroup = within(explorer).getByRole('group', { name: 'Includes set' });
    fireEvent.click(within(includeSetGroup).getByRole('button', { name: 'RTR' }));
    expect(screen.getByRole('article', { name: /PT RTR 2012 Modern Finals/i })).toBeTruthy();
    expect(screen.getByRole('article', { name: /GP Los Angeles 2016 Modern Finals/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT BNG 2014 Modern Finals/i })).toBeNull();

    // Sort Oldest first vs Newest first reorders results cleanly
    const sortSelect = within(explorer).getByRole('combobox', { name: 'Sort constructed' });
    fireEvent.change(sortSelect, { target: { value: 'oldest' } });
    const resultsRegion = screen.getByRole('region', { name: 'Constructed Explorer results' });
    const oldestArticles = within(resultsRegion).getAllByRole('article');
    expect(attr(oldestArticles[0], 'aria-label')).toContain('PT RTR 2012');

    fireEvent.change(sortSelect, { target: { value: 'newest' } });
    const newestArticles = within(resultsRegion).getAllByRole('article');
    expect(attr(newestArticles[0], 'aria-label')).toContain('GP Los Angeles 2016');

    // Year filter narrows to 2016
    const yearSelect = within(explorer).getByRole('combobox', { name: 'Year' });
    fireEvent.change(yearSelect, { target: { value: '2016' } });
    expect(screen.getByRole('article', { name: /GP Los Angeles 2016 Modern Finals/i })).toBeTruthy();
    expect(screen.queryByRole('article', { name: /PT RTR 2012 Modern Finals/i })).toBeNull();
  });
});

describe('DeckCard hero art, PreconPicker, and PlayLibraryDetail grouped decklists & Commander precons', () => {
  it('renders signature hero art, scrim, color pips, and set pill on DeckCard and PreconPicker when artFor is provided', () => {
    const sentinel = makeTestCard('slc-skywatch-sentinel', {
      id: 'pk-sentinel',
      name: 'Skywatch Sentinel',
      setCode: 'KTK',
      rarity: 'rare',
      colors: ['W', 'U'],
      manaCost: { W: 1, U: 1 },
    });
    const island = BASIC_LANDS[1]!;
    const decks: PlayableDeck[] = [
      {
        id: 'jeskai-prowess',
        name: 'Jeskai Prowess',
        plan: 'Cast prowess threats and burn the finish.',
        cards: [sentinel, island],
        colors: ['W', 'U'],
        spells: 1,
        lands: 1,
        creatures: 1,
        rares: 1,
        centerpiece: 'Skywatch Sentinel',
        complete: true,
        origin: 'precon',
        sets: ['KTK'],
      },
    ];

    const { container } = render(
      h(PreconPicker, {
        decks,
        yourDeckId: 'jeskai-prowess',
        opponentDeckId: 'jeskai-prowess',
        onChooseYours: vi.fn(),
        onChooseTheirs: vi.fn(),
        onPlay: vi.fn(),
        artFor: (card) =>
          card.id === sentinel.id
            ? { src: 'https://art.example.invalid/sentinel.jpg', alt: card.name }
            : null,
      }),
    );

    const card = screen.getByRole('article', { name: 'Jeskai Prowess' });
    expect(attr(card, 'data-has-art')).toBe('true');
    const heroImg = (
      container as unknown as {
        querySelector: (sel: string) => { getAttribute: (k: string) => string | null } | null;
      }
    ).querySelector('.mtg-deckcard__hero-img');
    expect(heroImg?.getAttribute('src')).toBe('https://art.example.invalid/sentinel.jpg');
    expect(within(card).getByText('KTK')).toBeTruthy();

    // Direct DeckCard without artSrc remains compact without hero
    cleanup();
    const { container: plainContainer } = render(
      h(DeckCard, {
        name: 'Plain Deck',
        colors: ['G'],
        actionLabel: 'Open Plain Deck',
        onSelect: vi.fn(),
      }),
    );
    const plainHero = (
      plainContainer as unknown as {
        querySelector: (sel: string) => unknown;
      }
    ).querySelector('.mtg-deckcard__hero');
    expect(plainHero).toBeNull();
  });

  it('displays grouped Constructed decklist sections with mana curve and card inspection in PlayLibraryDetail', () => {
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch: vi.fn() }));

    const ktkCard = screen.getByRole('article', { name: /PT Khans of Tarkir 2014 Finals featured setup/i });
    fireEvent.click(within(ktkCard).getByRole('button', { name: /Inspect PT Khans of Tarkir 2014 Finals/i }));

    const dialog = screen.getByRole('dialog', { name: /PT Khans of Tarkir 2014 Finals details/i });
    expect(within(dialog).getByLabelText('Deck mana curve summary')).toBeTruthy();
    expect(within(dialog).getByText('Main Deck')).toBeTruthy();
    expect(within(dialog).getByText('Creatures')).toBeTruthy();
    expect(within(dialog).getByText('Spells')).toBeTruthy();
    expect(within(dialog).getByText('Artifacts & Enchantments')).toBeTruthy();
    expect(within(dialog).getByText('Lands')).toBeTruthy();

    // Click a card to inspect via ReadCard
    fireEvent.click(within(dialog).getByRole('button', { name: 'Inspect Skywatch Sentinel' }));
    expect(screen.getByRole('dialog', { name: 'Card inspector: Skywatch Sentinel' })).toBeTruthy();
  });

  it('exposes individual playable Commander Precon entries in PlayLibrary Commander category with commander art and grouped decklist', async () => {
    const commander = makeTestCard('slc-windrider-drake', {
      id: 'cmd-lathril',
      name: 'Skywatch Commander',
      supertypes: ['legendary'],
      colors: ['B', 'G'],
      manaCost: { generic: 2, B: 1, G: 1 },
    });
    const elf = makeTestCard('slc-skywatch-sentinel', {
      id: 'cmd-elf',
      name: 'Skywatch Sentinel',
      colors: ['G'],
      manaCost: { generic: 1, G: 1 },
    });
    const forest = BASIC_LANDS[4]!;
    const tablePayload: CommanderTable = {
      setCode: 'CMD',
      decks: [
        {
          id: 'elven-empire',
          name: 'Elven Empire',
          commander,
          alternativeCommanders: [],
          cards: [...Array<Card>(60).fill(elf), ...Array<Card>(39).fill(forest)],
        },
        {
          id: 'plunder-the-graves',
          name: 'Plunder the Graves',
          commander,
          alternativeCommanders: [],
          cards: [...Array<Card>(60).fill(elf), ...Array<Card>(39).fill(forest)],
        },
      ],
      art: {
        [commander.id]: 'https://art.example.invalid/lathril.jpg',
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => tablePayload,
      })),
    );

    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: makeSnapshot(), onLaunch }));

    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Commander' }));

    const elvenCard = screen.getByRole('button', { name: /Elven Empire — Playable on this device/i });
    fireEvent.click(elvenCard);

    const dialog = screen.getByRole('dialog', { name: /Elven Empire details/i });
    await waitFor(() => {
      expect(within(dialog).getByText('100 cards')).toBeTruthy();
    });
    expect(within(dialog).getAllByText('Commander').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText('Creatures')).toBeTruthy();
    expect(within(dialog).getByText('Lands')).toBeTruthy();
    const heroImg = (
      dialog as unknown as {
        querySelector: (sel: string) => { getAttribute: (k: string) => string | null } | null;
      }
    ).querySelector('.mtg-lib-sheet__hero-img');
    expect(heroImg?.getAttribute('src')).toBe('https://art.example.invalid/lathril.jpg');
  });

  it('includes Constructed Explorer and DeckCard hero styles in uiStyleSheet', () => {
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-lib-explorer');
    expect(css).toContain('.mtg-deckcard__hero');
    expect(css).toContain('.mtg-lib-detail__grouped-lists');
  });
});
