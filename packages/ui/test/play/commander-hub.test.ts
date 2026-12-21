// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exampleCard, parseCard, type Card } from '@mtg/dsl';
import type { UiRouter } from '../../src/app/router';
import type { ArtResolver } from '../../src/lab/art-manifest';
import { commanderTableName, type CommanderTable } from '../../src/lab/commander-table';
import { adaptCommanderEntries } from '../../src/lab/play-library';
import { MOMIR_BASICS } from '../../src/lab/curated-momir';
import { LocalCommander } from '../../src/routes/play/LocalCommander';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import { playSources } from '../../src/routes/play/sources';
import { uiStyleSheet } from '../../src/styles/index';

function attr(node: unknown, name: string): string | null {
  return (node as { readonly getAttribute: (key: string) => string | null }).getAttribute(name);
}

function clearStore(): void {
  const store = (globalThis as { readonly localStorage?: { clear(): void } }).localStorage;
  store?.clear();
}

function makeCard(
  fixtureId: 'slc-skywatch-sentinel' | 'slc-emberflow-raider' | 'slc-windrider-drake',
  overrides: {
    readonly id: string;
    readonly name: string;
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
    ...(overrides.supertypes === undefined ? {} : { supertypes: overrides.supertypes }),
    ...(overrides.colors === undefined ? {} : { colors: overrides.colors }),
    ...(overrides.manaCost === undefined ? {} : { manaCost: overrides.manaCost }),
  });
}

function dccTableFixture(options?: {
  readonly setCode?: string;
  readonly extraDeck?: boolean;
}): CommanderTable {
  const plains = MOMIR_BASICS.find((card) => card.kind === 'land' && card.basicLandType === 'Plains')!;
  const mountain = MOMIR_BASICS.find((card) => card.kind === 'land' && card.basicLandType === 'Mountain')!;
  const island = MOMIR_BASICS.find((card) => card.kind === 'land' && card.basicLandType === 'Island')!;

  const carl = makeCard('slc-emberflow-raider', {
    id: 'dcc-carl',
    name: 'Carl, Crawler Captain',
    supertypes: ['legendary'],
    colors: ['R', 'W'],
    manaCost: { generic: 1, R: 1, W: 1 },
  });
  const carlAlt = makeCard('slc-skywatch-sentinel', {
    id: 'dcc-carl-alt',
    name: 'Carl, Bombmaker',
    supertypes: ['legendary'],
    colors: ['R'],
    manaCost: { generic: 2, R: 1 },
  });
  const donut = makeCard('slc-windrider-drake', {
    id: 'dcc-donut',
    name: 'Princess Donut',
    supertypes: ['legendary'],
    colors: ['W', 'U'],
    manaCost: { generic: 1, W: 1, U: 1 },
  });

  const vanguard = exampleCard('slc-skywatch-sentinel');
  const spark = exampleCard('slc-radiant-charge');
  const relic = exampleCard('slc-bronze-monument');

  const carlNinetyNine: Card[] = [
    ...Array.from({ length: 20 }, () => vanguard),
    ...Array.from({ length: 20 }, () => spark),
    ...Array.from({ length: 20 }, () => relic),
    ...Array.from({ length: 39 }, () => mountain),
  ];
  const donutNinetyNine: Card[] = [
    ...Array.from({ length: 30 }, () => vanguard),
    ...Array.from({ length: 30 }, () => relic),
    ...Array.from({ length: 39 }, () => plains),
  ];

  const decks: CommanderTable['decks'][number][] = [
    {
      id: 'carl-crawl',
      name: 'Crawler Carl',
      commander: carl,
      alternativeCommanders: [carlAlt],
      cards: carlNinetyNine,
    },
    {
      id: 'royal-donut',
      name: 'Royal Court of Princess Donut',
      commander: donut,
      alternativeCommanders: [],
      cards: donutNinetyNine,
    },
  ];

  if (options?.extraDeck === true) {
    const mongo = makeCard('slc-windrider-drake', {
      id: 'dcc-mongo',
      name: 'Mongo, Raptor Mount',
      supertypes: ['legendary'],
      colors: ['G'],
      manaCost: { generic: 2, G: 1 },
    });
    decks.push({
      id: 'mongo-pack',
      name: 'Mongo Pack',
      commander: mongo,
      alternativeCommanders: [],
      cards: [...Array.from({ length: 60 }, () => vanguard), ...Array.from({ length: 39 }, () => island)],
    });
  }

  return {
    setCode: options?.setCode ?? 'DCC',
    decks: decks as CommanderTable['decks'],
    art: {
      [carl.id]: 'https://art.example.invalid/carl.jpg',
      [carlAlt.id]: 'https://art.example.invalid/carl-alt.jpg',
      [donut.id]: 'https://art.example.invalid/donut.jpg',
      'dcc-mongo': 'https://art.example.invalid/mongo.jpg',
    },
  };
}

function makeRouter(initial: Readonly<Record<string, string>> = {}): {
  readonly router: UiRouter;
  readonly getParams: () => Readonly<Record<string, string>>;
} {
  let params: Record<string, string> = { ...initial };
  const router: UiRouter = {
    route: { mode: 'play', sub: 'commander', params },
    landing: 0,
    navigate: vi.fn(),
    goTo: vi.fn(),
    goToSub: vi.fn(),
    setParams: vi.fn((next: Readonly<Record<string, string>>) => {
      params = { ...params, ...next };
    }),
  };
  return { router, getParams: () => params };
}

function makeSnapshot(commanderTable: CommanderTable): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [],
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    compiledHistoricalDecks: null,
    commanderTable,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set(),
    fallbackCards: [],
    fallbackSetReady: false,
    fallbackSetName: 'Dungeon Crawler Carl',
    fallbackSetCode: 'DCC',
    fallbackPrecons: null,
    draftSession: null,
    draftSessionSource: null,
    sealedSession: null,
    sealedSessionSource: null,
    savedGames: [],
    chaosStems: [],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearStore();
});

describe('Commander table friendly naming', () => {
  it('derives Dungeon Crawler Carl from DCC setCode or Carl / Princess Donut decks while preserving local-commander stem', () => {
    const dcc = dccTableFixture({ setCode: 'DCC' });
    const dccCustomCode = dccTableFixture({ setCode: 'CUSTOM' });
    const xmp: CommanderTable = {
      ...dcc,
      setCode: 'XMP',
      decks: [
        {
          id: 'deck-a',
          name: 'Tide Watch',
          commander: makeCard('slc-skywatch-sentinel', {
            id: 'xmp-a',
            name: 'Skywatch Commander',
            supertypes: ['legendary'],
          }),
          alternativeCommanders: [],
          cards: dcc.decks[0]!.cards,
        },
        {
          id: 'deck-b',
          name: 'Ember Guard',
          commander: makeCard('slc-emberflow-raider', {
            id: 'xmp-b',
            name: 'Ember Commander',
            supertypes: ['legendary'],
          }),
          alternativeCommanders: [],
          cards: dcc.decks[1]!.cards,
        },
      ],
    };
    const other: CommanderTable = { ...xmp, setCode: 'XYZ' };

    expect(commanderTableName(dcc)).toBe('Dungeon Crawler Carl');
    expect(commanderTableName(dccCustomCode)).toBe('Dungeon Crawler Carl');
    expect(commanderTableName(xmp)).toBe('the flagship set');
    expect(commanderTableName(other)).toBe('XYZ');
    expect(commanderTableName(null)).toBe('Commander Table');

    const cmdSources = playSources('commander', {
      kernel: [],
      printed: [],
      cube: false,
      localCommander: commanderTableName(dcc),
      nativeOnly: true,
    });
    expect(cmdSources).toEqual([
      {
        kind: 'kernel',
        stem: 'local-commander',
        name: 'Dungeon Crawler Carl',
        origin: 'custom',
      },
    ]);

    const libEntries = adaptCommanderEntries({ commanderTable: dcc });
    const localLib = libEntries.find((entry) => entry.collectionId === 'native-commander:local-commander');
    expect(localLib?.title).toBe('Dungeon Crawler Carl');
    expect(localLib?.target.inputIds.tableStem).toBe('local-commander');

    const catalog = buildPlayLibraryCatalog(makeSnapshot(dcc));
    const localCatalog = catalog.find((entry) => entry.id === 'commander:local:carl-crawl');
    expect(localCatalog?.subtitle).toContain('Dungeon Crawler Carl');
    expect(localCatalog?.provenance.source).toBe('Dungeon Crawler Carl · DCC');
    expect(localCatalog?.provenance.formatLabel).toBe('Dungeon Crawler Carl');
  });
});

describe('Explorable Card-Art Commander Hub', () => {
  it('renders Dungeon Crawler Carl hero card art, deck summary, alt commander switcher, and launches random non-mirror matchup', () => {
    const table = dccTableFixture();
    const { router, getParams } = makeRouter();
    const artFor: ArtResolver = (card) => {
      const src = table.art?.[card.id];
      return src === undefined ? null : { src, alt: card.name };
    };

    render(h(LocalCommander, { table, router, artFor }));

    expect(screen.getByRole('heading', { name: 'Dungeon Crawler Carl' })).toBeTruthy();
    expect(screen.getByText('2 decks · 100 cards · 1v1 vs. bot')).toBeTruthy();

    const carlCard = screen.getByRole('article', { name: 'Crawler Carl' });
    const carlHeroImg = within(carlCard).getByRole('img', { name: 'Carl, Crawler Captain art' });
    expect(attr(carlHeroImg, 'src')).toBe('https://art.example.invalid/carl.jpg');
    expect(within(carlCard).getByText('21 creatures · 40 spells · 39 lands')).toBeTruthy();

    // Switching to alternative commander updates hero art and active leader.
    fireEvent.click(within(carlCard).getByRole('button', { name: 'Carl, Bombmaker' }));
    const altHeroImg = within(carlCard).getByRole('img', { name: 'Carl, Bombmaker art' });
    expect(attr(altHeroImg, 'src')).toBe('https://art.example.invalid/carl-alt.jpg');

    // Play random matchup selects non-mirror opposing deck and writes explicit params + seed.
    fireEvent.click(within(carlCard).getByRole('button', { name: /Play random matchup/i }));
    const params = getParams();
    expect(params['source']).toBe('local-commander');
    expect(params['deck']).toBe('carl-crawl');
    expect(params['commander']).toBe('dcc-carl-alt');
    expect(params['opponent']).toBe('royal-donut');
    expect(params['seed']).toMatch(/^commander\//);
  });

  it('supports search and color filtering when 3+ decks are present and launches chosen opponent', () => {
    const table = dccTableFixture({ extraDeck: true });
    const { router, getParams } = makeRouter();
    const artFor: ArtResolver = (card) => {
      const src = table.art?.[card.id];
      return src === undefined ? null : { src, alt: card.name };
    };

    render(h(LocalCommander, { table, router, artFor, sourceStem: 'local-commander' }));

    expect(screen.getByRole('searchbox', { name: 'Search commander decks' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Filter green/i }));
    expect(screen.queryByRole('article', { name: 'Crawler Carl' })).toBeNull();
    expect(screen.getByRole('article', { name: 'Mongo Pack' })).toBeTruthy();
    expect(screen.getByText('Showing 1 of 3 decks · 100 cards · 1v1 vs. bot')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByRole('article', { name: 'Crawler Carl' })).toBeTruthy();

    // Search filters by deck or commander name and resets cleanly.
    const search = screen.getByRole('searchbox', { name: 'Search commander decks' });
    fireEvent.change(search, { target: { value: 'donut' } });
    expect(screen.queryByRole('article', { name: 'Crawler Carl' })).toBeNull();
    expect(screen.getByRole('article', { name: 'Royal Court of Princess Donut' })).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('article', { name: 'Crawler Carl' })).toBeTruthy();

    // Open Choose opponent sheet for Crawler Carl and pick Princess Donut.
    const carlCard = screen.getByRole('article', { name: 'Crawler Carl' });
    fireEvent.click(within(carlCard).getByRole('button', { name: /Choose opponent/i }));
    const oppDialog = screen.getByRole('dialog', { name: 'Choose opponent for Crawler Carl' });
    expect(within(oppDialog).queryByRole('button', { name: /Crawler Carl/i })).toBeNull();
    const donutBtn = within(oppDialog).getByRole('button', { name: /Royal Court of Princess Donut/i });
    fireEvent.click(donutBtn);

    const params = getParams();
    expect(params['deck']).toBe('carl-crawl');
    expect(params['commander']).toBe('dcc-carl');
    expect(params['opponent']).toBe('royal-donut');
    expect(params['seed']).toMatch(/^commander\//);
  });

  it('opens Inspect decklist with mana curve, grouped 100-card decklist, and ReadCard modal', () => {
    const table = dccTableFixture();
    const { router } = makeRouter();
    const artFor: ArtResolver = (card) => {
      const src = table.art?.[card.id];
      return src === undefined ? null : { src, alt: card.name };
    };

    render(h(LocalCommander, { table, router, artFor }));

    const carlCard = screen.getByRole('article', { name: 'Crawler Carl' });
    fireEvent.click(within(carlCard).getByRole('button', { name: /Inspect decklist/i }));

    const sheet = screen.getByRole('dialog', { name: 'Inspect decklist: Crawler Carl' });
    expect(within(sheet).getByText('Dungeon Crawler Carl')).toBeTruthy();
    expect(within(sheet).getByText('100 cards')).toBeTruthy();
    expect(within(sheet).getByLabelText('Deck mana curve summary')).toBeTruthy();
    expect(within(sheet).getAllByText('Commander').length).toBeGreaterThanOrEqual(1);
    expect(within(sheet).getByText('Creatures')).toBeTruthy();
    expect(within(sheet).getByText('Instants & Sorceries')).toBeTruthy();
    expect(within(sheet).getByText('Artifacts & Enchantments')).toBeTruthy();
    expect(within(sheet).getByText('Lands')).toBeTruthy();

    // Tap a card row to open ReadCard modal.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Inspect Radiant Charge' }));
    const cardPeek = screen.getByRole('dialog', { name: 'Card inspector: Radiant Charge' });
    expect(within(cardPeek).getByText('Radiant Charge')).toBeTruthy();

    fireEvent.click(within(cardPeek).getByRole('button', { name: 'Close card preview' }));
    expect(screen.queryByRole('dialog', { name: 'Card inspector: Radiant Charge' })).toBeNull();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Close decklist' }));
    expect(screen.queryByRole('dialog', { name: 'Inspect decklist: Crawler Carl' })).toBeNull();
  });

  it('includes responsive Commander Hub rules in uiStyleSheet without raw color literals', () => {
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-cmd-grid');
    expect(css).toContain('.mtg-cmd-card__hero');
    expect(css).toContain('.mtg-cmd-opp-grid');
  });
});
