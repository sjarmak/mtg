// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { EXAMPLE_CARDS, basicLand, parseCard, type Card } from '@mtg/dsl';
import {
  battleBoxPoolCode,
  botSeat,
  choose,
  createSession,
  humanSeat,
  type DeckList,
  type GameSetup,
  type Seat,
} from '@mtg/kernel';
import { greedyBot } from '@mtg/sim';
import { ART_MANIFEST_VERSION } from '../../src/lab/art-manifest';
import type { CompiledBattleBox } from '../../src/lab/battle-box';
import type { CommanderTable } from '../../src/lab/commander-table';
import type { CompiledHistoricalDecks } from '../../src/lab/historical-decks';
import { SET_INDEX_URL, SET_INDEX_VERSION, type SetIndex } from '../../src/lab/set-index';
import { LabApp } from '../../src/dev/LabApp';
import { hashSource, routeHash } from '../../src/app/router';
import {
  SAVED_GAME_SCHEMA_VERSION,
  saveLocalGameRecord,
  savedGameId,
  type SavedGameRecord,
} from '../../src/replay/saved-games';

function makeCreature(
  id: string,
  name: string,
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  setCode: string,
  collectorNumber: number,
  legendary = false,
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: legendary ? 'rare' : 'common',
    set: { code: setCode, collectorNumber },
    colors: [...colors],
    manaCost: Object.fromEntries(colors.map((color) => [color, 1])),
    supertypes: legendary ? ['legendary'] : [],
    subtypes: ['Soldier'],
    keywords: [],
    effects: [],
    abilities: [],
    costReduction: null,
    power: 2,
    toughness: 2,
  });
}

function makeSingletonCommanderDeck(
  prefix: string,
  deckName: string,
  commanderName: string,
  colors: readonly ('W' | 'G' | 'B' | 'R')[],
  setCode = 'SCD',
): { readonly deck: DeckList; readonly nonLands: readonly Card[] } {
  const commander = makeCreature(`${prefix}-cmd`, commanderName, colors, setCode, 1, true);
  const spells = Array.from({ length: 99 }, (_, index) =>
    makeCreature(
      `${prefix}-card-${String(index + 1)}`,
      `${deckName} Unit ${String(index + 1)}`,
      [colors[0] ?? 'W'],
      setCode,
      index + 2,
    ),
  );
  return {
    deck: { name: deckName, commander, cards: spells },
    nonLands: [commander, ...spells],
  };
}

function buildCommanderSavedRecord(options: {
  readonly seed: string;
  readonly setCode: string | null;
  readonly artById?: Readonly<Record<string, string>>;
}): SavedGameRecord {
  const tokenTriumph = makeSingletonCommanderDeck('tt', 'Token Triumph', 'Emmara, Soul of the Accord', [
    'G',
    'W',
  ]);
  const chaosIncarnate = makeSingletonCommanderDeck('ci', 'Chaos Incarnate', 'Kardur, Doomscourge', [
    'B',
    'R',
  ]);
  const setup: GameSetup = {
    seed: options.seed,
    decks: [tokenTriumph.deck, chaosIncarnate.deck],
    startingPlayer: 0,
    maximumTurns: 3,
  };
  const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Chaos Incarnate'))];
  let session = createSession(setup, seats);
  session = choose(session, 0);
  const id = savedGameId(options.setCode, 'commander', options.seed);
  return {
    schemaVersion: SAVED_GAME_SCHEMA_VERSION,
    id,
    setup,
    seed: options.seed,
    choices: [...session.choices],
    setCode: options.setCode,
    format: 'commander',
    timestamp: '2026-12-20T12:00:00.000Z',
    result: session.result,
    viewer: 0,
    names: ['You', 'Chaos Incarnate'],
    botPolicy: 'greedy',
    turns: session.state.turn.number,
    decisions: session.decisions,
    status: 'saved',
    ...(options.artById === undefined ? {} : { artById: options.artById }),
  };
}

function buildConstructedSavedRecord(options: {
  readonly seed: string;
  readonly setCode: string;
  readonly cardId: string;
  readonly cardName: string;
}): SavedGameRecord {
  const creature = makeCreature(options.cardId, options.cardName, ['W'], options.setCode, 10);
  const plains = basicLand('Plains', options.setCode, 230);
  const deckA: DeckList = {
    name: `${options.setCode} White`,
    cards: [...Array.from({ length: 20 }, () => creature), ...Array.from({ length: 40 }, () => plains)],
  };
  const deckB: DeckList = {
    name: `${options.setCode} Mirror`,
    cards: [...Array.from({ length: 20 }, () => creature), ...Array.from({ length: 40 }, () => plains)],
  };
  const setup: GameSetup = {
    seed: options.seed,
    decks: [deckA, deckB],
    startingPlayer: 0,
    maximumTurns: 3,
  };
  const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
  let session = createSession(setup, seats);
  session = choose(session, 0);
  const id = savedGameId(options.setCode, 'constructed', options.seed);
  return {
    schemaVersion: SAVED_GAME_SCHEMA_VERSION,
    id,
    setup,
    seed: options.seed,
    choices: [...session.choices],
    setCode: options.setCode,
    format: 'constructed',
    timestamp: '2026-12-20T12:00:00.000Z',
    result: session.result,
    viewer: 0,
    names: ['You', 'Opponent'],
    botPolicy: 'greedy',
    turns: session.state.turn.number,
    decisions: session.decisions,
    status: 'saved',
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetchMap(routes: Readonly<Record<string, unknown>>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (Object.prototype.hasOwnProperty.call(routes, url)) {
        return jsonResponse(routes[url]);
      }
      return new Response('Not found', { status: 404 });
    }),
  );
}

function setHash(hash: string): void {
  const source = hashSource();
  if (source !== null) source.location.hash = hash;
}

function queryAll<T>(root: unknown, selector: string): readonly T[] {
  return [...(root as { querySelectorAll(selector: string): Iterable<T> }).querySelectorAll(selector)];
}

function artImages(root: unknown): readonly { readonly src: string }[] {
  return queryAll<{ readonly src: string }>(root, 'img.mtg-art__image');
}

function pendingArtElements(root: unknown): readonly unknown[] {
  return queryAll<unknown>(root, '[data-art-state="pending"]');
}

beforeEach(() => {
  (globalThis as unknown as { localStorage: { clear(): void } }).localStorage.clear();
});

afterEach(() => {
  cleanup();
  (globalThis as unknown as { localStorage: { clear(): void } }).localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setHash('');
});

describe('LabApp saved replay art resolution', () => {
  it('resolves non-land Commander precon cards via stored artById even when the active staged set has no art', async () => {
    const tokenTriumph = makeSingletonCommanderDeck('tt', 'Token Triumph', 'Emmara, Soul of the Accord', [
      'G',
      'W',
    ]);
    const chaosIncarnate = makeSingletonCommanderDeck('ci', 'Chaos Incarnate', 'Kardur, Doomscourge', [
      'B',
      'R',
    ]);
    const artById: Record<string, string> = {};
    for (const card of [...tokenTriumph.nonLands, ...chaosIncarnate.nonLands]) {
      artById[card.id] = `https://cdn.example/saved/${card.id}.jpg`;
    }
    const record = buildCommanderSavedRecord({
      seed: 'stored-art-by-id-1',
      setCode: 'SCD',
      artById,
    });
    expect(saveLocalGameRecord(record)).toBe(true);

    stubFetchMap({
      'sets/index.json': {
        formatVersion: SET_INDEX_VERSION,
        selected: 'xmp',
        sets: [
          {
            stem: 'xmp',
            name: 'Alpha Set',
            code: 'XMP',
            what: 'fixture',
            cardCount: 10,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/xmp/set.json',
          },
        ],
      } satisfies SetIndex,
    });

    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(h(LabApp, { setIndexUrl: SET_INDEX_URL, cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      const images = artImages(container);
      expect(images.length).toBeGreaterThan(0);
      expect(images.every((img) => img.src.startsWith('https://cdn.example/saved/'))).toBe(true);
    });
    expect(pendingArtElements(container)).toHaveLength(0);
  });

  it('resolves legacy Commander precon replays without artById via staged commanderTableUrl and artUrl', async () => {
    const tokenTriumph = makeSingletonCommanderDeck('tt', 'Token Triumph', 'Emmara, Soul of the Accord', [
      'G',
      'W',
    ]);
    const chaosIncarnate = makeSingletonCommanderDeck('ci', 'Chaos Incarnate', 'Kardur, Doomscourge', [
      'B',
      'R',
    ]);
    const record = buildCommanderSavedRecord({
      seed: 'legacy-scd-table-1',
      setCode: 'SCD',
    });
    expect(record.artById).toBeUndefined();
    expect(saveLocalGameRecord(record)).toBe(true);

    const scdTable: CommanderTable = {
      setCode: 'SCD',
      decks: [
        {
          id: 'token-triumph',
          name: tokenTriumph.deck.name,
          commander: tokenTriumph.deck.commander!,
          alternativeCommanders: [],
          cards: [...tokenTriumph.deck.cards],
        },
        {
          id: 'chaos-incarnate',
          name: chaosIncarnate.deck.name,
          commander: chaosIncarnate.deck.commander!,
          alternativeCommanders: [],
          cards: [...chaosIncarnate.deck.cards],
        },
      ],
      art: Object.fromEntries(
        [...tokenTriumph.nonLands, ...chaosIncarnate.nonLands].map((card) => [
          card.id,
          `https://cdn.example/scd-table/${card.id}.jpg`,
        ]),
      ),
    };

    stubFetchMap({
      'sets/index.json': {
        formatVersion: SET_INDEX_VERSION,
        selected: 'xmp',
        sets: [
          {
            stem: 'xmp',
            name: 'Alpha Set',
            code: 'XMP',
            what: 'fixture',
            cardCount: 10,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/xmp/set.json',
          },
          {
            stem: 'scd',
            name: 'Starter Commander Decks',
            code: 'SCD',
            what: 'fixture',
            cardCount: 200,
            reduced: false,
            origin: 'official',
            setUrl: 'sets/scd/set.json',
            artUrl: 'sets/scd/art.json',
            commanderTableUrl: 'sets/scd/commander-table.json',
          },
        ],
      } satisfies SetIndex,
      'sets/scd/commander-table.json': scdTable,
      'sets/scd/art.json': {
        formatVersion: ART_MANIFEST_VERSION,
        art: Object.fromEntries(
          [...tokenTriumph.nonLands, ...chaosIncarnate.nonLands].map((card) => [
            card.id,
            [{ href: `https://cdn.example/scd-art/${card.id}.jpg`, alt: `${card.name} art` }],
          ]),
        ),
      },
    });

    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(h(LabApp, { setIndexUrl: SET_INDEX_URL, cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      const images = artImages(container);
      expect(images.length).toBeGreaterThan(0);
      expect(pendingArtElements(container)).toHaveLength(0);
      expect(images.every((img) => img.src.startsWith('https://cdn.example/scd-'))).toBe(true);
    });
  });

  it('resolves legacy Commander replays without artById via props.commanderTable.art and nativeTableArtUrl', async () => {
    const tokenTriumph = makeSingletonCommanderDeck('tt', 'Token Triumph', 'Emmara, Soul of the Accord', [
      'G',
      'W',
    ]);
    const chaosIncarnate = makeSingletonCommanderDeck('ci', 'Chaos Incarnate', 'Kardur, Doomscourge', [
      'B',
      'R',
    ]);
    const record = buildCommanderSavedRecord({
      seed: 'legacy-props-cmd-1',
      setCode: 'SCD',
    });
    expect(saveLocalGameRecord(record)).toBe(true);

    const [firstNonLand, ...restTokenTriumph] = tokenTriumph.nonLands;
    const propsCommanderTable: CommanderTable = {
      setCode: 'SCD',
      decks: [
        {
          id: 'token-triumph',
          name: tokenTriumph.deck.name,
          commander: tokenTriumph.deck.commander!,
          alternativeCommanders: [],
          cards: [...tokenTriumph.deck.cards],
        },
        {
          id: 'chaos-incarnate',
          name: chaosIncarnate.deck.name,
          commander: chaosIncarnate.deck.commander!,
          alternativeCommanders: [],
          cards: [...chaosIncarnate.deck.cards],
        },
      ],
      art: Object.fromEntries(
        [...restTokenTriumph, ...chaosIncarnate.nonLands].map((card) => [
          card.id,
          `https://cdn.example/props-cmd/${card.id}.jpg`,
        ]),
      ),
    };

    stubFetchMap({
      'art/native-tables.json': {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          [firstNonLand!.id]: [
            { href: `https://cdn.example/native-table/${firstNonLand!.id}.jpg`, alt: 'Commander art' },
          ],
        },
      },
    });

    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        commanderTable: propsCommanderTable,
        nativeTableArtUrl: 'art/native-tables.json',
      }),
    );

    await waitFor(() => {
      const images = artImages(container);
      expect(images.length).toBeGreaterThan(0);
      expect(pendingArtElements(container)).toHaveLength(0);
    });
  });

  it('resolves legacy Native Constructed replays without artById via matched nativeConstructedInventoryUrl', async () => {
    const record = buildConstructedSavedRecord({
      seed: 'legacy-m11-1',
      setCode: 'M11',
      cardId: 'm11-elite-vanguard',
      cardName: 'Elite Vanguard',
    });
    expect(saveLocalGameRecord(record)).toBe(true);

    stubFetchMap({
      'sets/index.json': {
        formatVersion: SET_INDEX_VERSION,
        selected: 'xmp',
        sets: [
          {
            stem: 'xmp',
            name: 'Alpha Set',
            code: 'XMP',
            what: 'fixture',
            cardCount: 10,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/xmp/set.json',
          },
          {
            stem: 'm11',
            name: 'Magic 2011',
            code: 'M11',
            what: 'fixture',
            cardCount: 249,
            reduced: false,
            origin: 'official',
            setUrl: 'sets/m11/set.json',
            artUrl: 'sets/m11/art.json',
            nativeConstructedInventoryUrl: 'sets/m11/native-constructed-inventory.json',
          },
        ],
      } satisfies SetIndex,
      'sets/m11/art.json': {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          'm11-plains-230': [{ href: 'https://cdn.example/m11/plains.jpg', alt: 'Plains' }],
        },
      },
      'sets/m11/native-constructed-inventory.json': {
        schemaVersion: 1,
        formats: [
          {
            id: 'm11',
            name: 'Magic 2011',
            origin: 'printed',
            startingLife: 20,
            decks: [
              {
                id: 'm11-white',
                name: 'M11 White',
                cards: [
                  {
                    physicalId: 'phys-elite-vanguard',
                    name: 'Elite Vanguard',
                    count: 4,
                    art: {
                      status: 'available',
                      source: 'scryfall',
                      scryfallId: '00000000-0000-0000-0000-000000000001',
                      images: [
                        {
                          face: 0,
                          uris: { art_crop: 'https://cdn.example/m11/elite-vanguard.jpg' },
                        },
                      ],
                    },
                  },
                ],
                native: { kind: 'available', cardIds: ['m11-elite-vanguard'] },
              },
            ],
          },
        ],
      },
    });

    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(h(LabApp, { setIndexUrl: SET_INDEX_URL, cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      const images = artImages(container);
      expect(images.some((img) => img.src === 'https://cdn.example/m11/elite-vanguard.jpg')).toBe(true);
      expect(pendingArtElements(container)).toHaveLength(0);
    });
  });

  it('resolves legacy Historical replays without artById via compiledHistoricalDecks.art', async () => {
    const record = buildConstructedSavedRecord({
      seed: 'historical/1996-pro-tour/match-1',
      setCode: 'HIST',
      cardId: 'hist-savannah-lions',
      cardName: 'Savannah Lions',
    });
    expect(saveLocalGameRecord(record)).toBe(true);

    const historicalBundle: CompiledHistoricalDecks = {
      version: 1,
      contentCode: `historical-decks-${'a'.repeat(64)}`,
      cohorts: [],
      cards: [],
      art: {
        'hist-savannah-lions': 'https://cdn.example/hist/savannah-lions.jpg',
        'hist-plains-230': 'https://cdn.example/hist/plains.jpg',
      },
    };

    stubFetchMap({});
    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(
      h(LabApp, { cards: EXAMPLE_CARDS, compiledHistoricalDecks: historicalBundle }),
    );

    await waitFor(() => {
      const images = artImages(container);
      expect(images.some((img) => img.src === 'https://cdn.example/hist/savannah-lions.jpg')).toBe(true);
      expect(pendingArtElements(container)).toHaveLength(0);
    });
  });

  it('resolves legacy Battle Box replays without artById via compiledBattleBox.art', async () => {
    const spell = makeCreature('bbx-spell-1', 'Tarmogoyf', ['G'], 'BBX', 1);
    const deckA: DeckList = { name: 'You', cards: Array.from({ length: 12 }, () => spell) };
    const deckB: DeckList = { name: 'Opponent', cards: Array.from({ length: 12 }, () => spell) };
    const lands = (['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const).flatMap((name, i) => [
      basicLand(name, 'BBX', i + 1),
      basicLand(name, 'BBX', i + 6),
    ]);
    const setup: GameSetup = {
      seed: 'battle-box-legacy-1',
      decks: [deckA, deckB],
      landStation: lands,
      startingPlayer: 0,
      maximumTurns: 3,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    const session = choose(createSession(setup, seats), 0);
    const record: SavedGameRecord = {
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id: savedGameId('BBX', 'battle-box', setup.seed),
      setup,
      seed: setup.seed,
      choices: [...session.choices],
      setCode: 'BBX',
      format: 'battle-box',
      timestamp: '2026-12-20T12:00:00.000Z',
      result: session.result,
      viewer: 0,
      names: ['You', 'Opponent'],
      botPolicy: 'greedy',
      turns: session.state.turn.number,
      decisions: session.decisions,
      status: 'saved',
    };
    expect(saveLocalGameRecord(record)).toBe(true);

    const presetCards = Array.from({ length: 20 }, (_, i) =>
      makeCreature(`bbx-pool-${String(i)}`, `Unit ${String(i)}`, ['G'], 'BBX', i + 11),
    );
    const battleBoxBundle: CompiledBattleBox = {
      version: 1,
      presets: [
        {
          id: 'taproom-battle-box',
          name: 'Taproom Battle Box',
          subtitle: 'Fixture',
          description: 'Fixture',
          compiledCount: 20,
          totalCount: 20,
          contentCode: battleBoxPoolCode(presetCards),
          cards: presetCards,
        },
      ],
      lands,
      art: {
        'bbx-spell-1': 'https://cdn.example/bbx/tarmogoyf.jpg',
      },
    };

    stubFetchMap({
      'compiled-battle-box.json': battleBoxBundle,
    });
    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(
      h(LabApp, { cards: EXAMPLE_CARDS, compiledBattleBoxUrl: 'compiled-battle-box.json' }),
    );

    await waitFor(() => {
      const images = artImages(container);
      expect(images.some((img) => img.src === 'https://cdn.example/bbx/tarmogoyf.jpg')).toBe(true);
      expect(pendingArtElements(container)).toHaveLength(0);
    });
  });

  it('resolves legacy different-set Draft replays without artById via matched staged set artUrl', async () => {
    const dccCard = makeCreature('dcc-sky-drake', 'Sky Drake', ['U'], 'DCC', 12);
    const island = basicLand('Island', 'DCC', 99);
    const deckA: DeckList = {
      name: 'Draft A',
      cards: [...Array.from({ length: 23 }, () => dccCard), ...Array.from({ length: 17 }, () => island)],
    };
    const deckB: DeckList = {
      name: 'Draft B',
      cards: [...Array.from({ length: 23 }, () => dccCard), ...Array.from({ length: 17 }, () => island)],
    };
    const setup: GameSetup = {
      seed: 'dcc-draft-legacy-1',
      decks: [deckA, deckB],
      startingPlayer: 0,
      maximumTurns: 3,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    const session = choose(createSession(setup, seats), 0);
    const record: SavedGameRecord = {
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id: savedGameId('DCC', 'draft', setup.seed),
      setup,
      seed: setup.seed,
      choices: [...session.choices],
      setCode: 'DCC',
      format: 'draft',
      timestamp: '2026-12-20T12:00:00.000Z',
      result: session.result,
      viewer: 0,
      names: ['You', 'Opponent'],
      botPolicy: 'greedy',
      turns: session.state.turn.number,
      decisions: session.decisions,
      status: 'saved',
    };
    expect(saveLocalGameRecord(record)).toBe(true);

    stubFetchMap({
      'sets/index.json': {
        formatVersion: SET_INDEX_VERSION,
        selected: 'xmp',
        sets: [
          {
            stem: 'xmp',
            name: 'Alpha Set',
            code: 'XMP',
            what: 'fixture',
            cardCount: 10,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/xmp/set.json',
          },
          {
            stem: 'dcc',
            name: 'Beta Set',
            code: 'DCC',
            what: 'fixture',
            cardCount: 100,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/dcc/set.json',
            artUrl: 'sets/dcc/art.json',
          },
        ],
      } satisfies SetIndex,
      'sets/dcc/art.json': {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          'dcc-sky-drake': [{ href: 'https://cdn.example/dcc/sky-drake.jpg', alt: 'Sky Drake' }],
          'dcc-island': [{ href: 'https://cdn.example/dcc/island.jpg', alt: 'Island' }],
        },
      },
    });

    setHash(routeHash({ mode: 'analysis', sub: 'replay', params: { saved: record.id } }));
    const { container } = render(h(LabApp, { setIndexUrl: SET_INDEX_URL, cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      const images = artImages(container);
      expect(images.some((img) => img.src === 'https://cdn.example/dcc/sky-drake.jpg')).toBe(true);
      expect(pendingArtElements(container)).toHaveLength(0);
    });
  });
});
