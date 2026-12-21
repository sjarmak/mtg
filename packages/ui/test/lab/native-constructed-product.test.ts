// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import { parsePrintedConstructedFormat } from '@mtg/printed-card';
import type { UiRoute } from '../../src/app/router';
import { loadPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import type { LoadedPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import { PrintedPreconRoute } from '../../src/routes/printed/PrintedPreconRoute';
import { printedSelection } from '../../src/dev/section-views';
import { httpObservedBackend } from '../../src/net/backend-gateway';
import { LabApp } from '../../src/dev/LabApp';
import { hashSource } from '../../src/app/router';
import * as deal from '../../src/routes/play/deal';
import * as nativeConstructed from '../../src/lab/native-constructed';
import {
  cardBelongsToFormat,
  nativeConstructedQualified,
  nativeConstructedSetup,
  printedCardName,
  readNativeConstructedInventory,
  validateNativeConstructedDeck,
} from '../../src/lab/native-constructed';

it('refuses a structurally valid inventory with unqualified executable cards', async () => {
  const inventory = readNativeConstructedInventory({
    schemaVersion: 1,
    formats: [
      {
        id: 'm11',
        name: 'Magic 2011',
        origin: 'printed',
        startingLife: 20,
        decks: [
          {
            id: 'white-blue-flyers',
            name: 'Flyers',
            cards: [
              {
                physicalId: 'fixture',
                name: EXAMPLE_CARDS[0]!.name,
                count: 60,
                art: [...loaded.printings.values()][0]!.art,
              },
            ],
            native: { kind: 'available', cardIds: Array<string>(60).fill(EXAMPLE_CARDS[0]!.id) },
          },
        ],
      },
    ],
  });
  expect(await nativeConstructedQualified(inventory, EXAMPLE_CARDS)).toBe(false);
});

const row = {
  id: 'm11',
  name: 'Magic 2011',
  kind: 'limited',
  formatUrl: 'formats/m11/m11-limited-format-v1.json',
  constructedFormatUrl: 'formats/m11/m11-constructed-format-v1.json',
  constructedAdmissionUrl: 'formats/m11/fixture-admission.json',
  catalogs: [{ code: 'M11', url: 'formats/m11/m11-printed-catalog-v1.json' }],
  availability: {
    browse: 'available',
    draft: 'unavailable',
    sealed: 'unavailable',
    play: { status: 'supported', reason: 'Fixture Forge availability.' },
  },
};
let loaded: LoadedPrintedConstructedFormat;

beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto);
  const format = parsePrintedConstructedFormat(
    JSON.parse(readFileSync('packages/data/data/m11/m11-constructed-format-v1.json', 'utf8')),
  );
  loaded = await loadPrintedConstructedFormat(row, async (url) =>
    url === row.constructedAdmissionUrl
      ? {
          schemaVersion: 1,
          formatId: format.id,
          cards: [...new Set(format.decks.flatMap((deck) => deck.cards.map((slot) => slot.physicalId)))],
        }
      : JSON.parse(readFileSync(`packages/data/data/m11/${url.split('/').at(-1)!}`, 'utf8')),
  );
});

beforeEach(() => vi.stubGlobal('crypto', webcrypto));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const route = (params: Record<string, string> = {}): UiRoute => ({
  mode: 'play',
  sub: 'constructed',
  params,
});

function launch(parityVerified = true) {
  return {
    formatId: 'm11',
    parityVerified,
    availableDeckIds: loaded.format.decks.map((deck) => deck.id),
    onPlay: vi.fn(),
  };
}

function page(nativeConstructed = launch(), params: Record<string, string> = {}) {
  render(
    h(PrintedPreconRoute, {
      loaded,
      title: row.name,
      sourceCode: undefined,
      page: 'constructed',
      route: route(params),
      onSetParams: vi.fn(),
      nativeConstructed,
    }),
  );
  return nativeConstructed.onPlay;
}

it('launches the selected M11 pair in human/bot order only after explicit parity qualification', () => {
  const onPlay = page(launch(), { deck: 'red-green-ramp', against: 'white-blue-flyers' });
  fireEvent.click(screen.getByRole('button', { name: 'Play against bot' }));
  expect(onPlay).toHaveBeenCalledExactlyOnceWith(['red-green-ramp', 'white-blue-flyers']);
  expect(screen.queryByText('No Forge backend is connected.')).toBeNull();
  expect(screen.queryByText('Bot · Forge engine')).toBeNull();
});

it.each(['deck', 'against'])('refuses an unresolved saved deck in %s without selecting a preset', (seat) => {
  const onPlay = page(launch(), { [seat]: 'saved/missing' });
  expect(screen.getByRole('option', { name: 'Unavailable saved deck', selected: true })).toBeDefined();
  expect(screen.getByText(/selected saved M11 deck is unavailable/)).toBeDefined();
  const play = screen.getByRole('button', { name: 'Play against bot' });
  fireEvent.click(play);
  expect(onPlay).not.toHaveBeenCalled();
});

const storage = () =>
  (
    globalThis as unknown as {
      localStorage: {
        setItem(key: string, value: string): void;
        getItem(key: string): string | null;
        removeItem(key: string): void;
      };
    }
  ).localStorage;
const shelfKey = 'mtg.m11.saved-decks.v1';

it('saves two printings of the same basic in slot order and selects the list for either seat', () => {
  const basic = BASIC_LANDS[0]!;
  const printings = [232, 230].map((collectorNumber) => ({
    ...basic,
    id: `fixture-${String(collectorNumber)}`,
    set: { code: 'M11', collectorNumber },
  }));
  const nativeConstructed = { ...launch(), cards: new Map(printings.map((card) => [card.id, card])) };
  let params: Record<string, string> = {};
  const onSetParams = (next: Readonly<Record<string, string>>) => {
    params = { ...params, ...next };
  };
  const view = () =>
    h(PrintedPreconRoute, {
      loaded,
      title: row.name,
      sourceCode: undefined,
      page: 'constructed',
      route: route(params),
      onSetParams,
      nativeConstructed,
    });
  const rendered = render(view());
  try {
    fireEvent.click(screen.getByRole('button', { name: 'New M11 deck' }));
    fireEvent.change(screen.getByLabelText('Deck name'), { target: { value: 'Distinct printings' } });
    for (const [index, card] of printings.entries()) {
      fireEvent.change(screen.getByLabelText('Add printing'), { target: { value: card.id } });
      fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
      fireEvent.change(screen.getAllByRole('spinbutton')[index]!, {
        target: { value: index === 0 ? '43' : '17' },
      });
    }
    const other = {
      id: 'saved/concurrent',
      deck: {
        schemaVersion: 1,
        formatId: 'm11',
        name: 'Concurrent deck',
        slots: [{ cardId: 'fixture-230', count: 60 }],
      },
    };
    storage().setItem(shelfKey, JSON.stringify([other]));
    fireEvent.click(screen.getByRole('button', { name: 'Save deck' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(params['deck']).toMatch(/^saved\//);
    expect(
      JSON.parse(storage().getItem(shelfKey)!).find((row: { id: string }) => row.id === other.id),
    ).toEqual(other);
    rendered.unmount();
    const reopened = render(view());
    fireEvent.change(screen.getByLabelText('Opponent deck'), { target: { value: params['deck'] } });
    reopened.rerender(view());
    fireEvent.click(screen.getAllByRole('button', { name: /^View / })[0]!);
    expect(
      screen.getAllByRole('option', { name: 'Distinct printings (saved)', selected: true }),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Play against bot' }));
    const expected = {
      schemaVersion: 1,
      formatId: 'm11',
      name: 'Distinct printings',
      slots: [
        { cardId: 'fixture-232', count: 43 },
        { cardId: 'fixture-230', count: 17 },
      ],
    };
    expect(nativeConstructed.onPlay).toHaveBeenCalledExactlyOnceWith([expected, expected]);
  } finally {
    (globalThis as { readonly localStorage?: { clear(): void } }).localStorage?.clear();
  }
});

it('keeps an unreadable shelf intact even when it became unreadable after the editor opened', () => {
  const card = { ...BASIC_LANDS[0]!, set: { code: 'M11', collectorNumber: 232 } };
  const nativeConstructed = { ...launch(), cards: new Map([[card.id, card]]) };
  try {
    page(nativeConstructed);
    fireEvent.click(screen.getByRole('button', { name: 'New M11 deck' }));
    fireEvent.change(screen.getByLabelText('Deck name'), { target: { value: 'Basic deck' } });
    fireEvent.change(screen.getByLabelText('Add printing'), { target: { value: card.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '60' } });
    storage().setItem(shelfKey, '{unreadable');
    fireEvent.click(screen.getByRole('button', { name: 'Save deck' }));
    expect(screen.getByRole('alert')).toBe(screen.getByText(/could not be read/));
    expect(storage().getItem(shelfKey)).toBe('{unreadable');
    cleanup();
    const onPlay = page(nativeConstructed);
    expect(screen.getByRole('alert')).toBe(screen.getByText(/could not be read/));
    fireEvent.click(screen.getByRole('button', { name: 'Play against bot' }));
    expect(onPlay).toHaveBeenCalledOnce();
  } finally {
    storage().removeItem(shelfKey);
  }
});

it('launches native M11 through the existing printed selection entry', () => {
  const native = launch();
  render(
    printedSelection(
      {
        state: { status: 'ready', value: { kind: 'constructed', loaded } },
        title: row.name,
        sourceCode: undefined,
      },
      'constructed',
      {
        route: route({ deck: 'blue-black-control', against: 'red-green-ramp' }),
        navigate: vi.fn(),
        goTo: vi.fn(),
        goToSub: vi.fn(),
        setParams: vi.fn(),
        landing: 0,
      },
      httpObservedBackend({ id: 'forge-2.0.14' }),
      undefined,
      undefined,
      undefined,
      native,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Play against bot' }));
  expect(native.onPlay).toHaveBeenCalledExactlyOnceWith(['blue-black-control', 'red-green-ramp']);
});

it.each(['unqualified', 'wrong-format'])('retains Forge when native eligibility is %s', (reason) => {
  const native = launch(reason !== 'unqualified');
  if (reason === 'wrong-format') native.formatId = 'm13';
  const onPlay = page(native);
  fireEvent.click(screen.getByRole('button', { name: 'Play Forge match' }));
  expect(onPlay).not.toHaveBeenCalled();
  expect(screen.getByText('No Forge backend is connected.')).toBeTruthy();
});

it.each(['missing-human', 'missing-bot'])(
  'refuses an uncompiled deck without offering Forge when native eligibility is %s',
  (reason) => {
    const native = launch();
    const [first, second] = native.availableDeckIds as [string, string];
    const missing = reason === 'missing-human' ? first : second;
    native.availableDeckIds = native.availableDeckIds.filter((id) => id !== missing);
    const onPlay = page(native, { deck: first, against: second });
    expect(screen.queryByRole('button', { name: 'Play Forge match' })).toBeNull();
    expect(screen.getByText(/not compiled for the DSL kernel yet/)).toBeTruthy();
    expect(onPlay).not.toHaveBeenCalled();
  },
);

it('keeps an unrelated printed format on Forge even when a matching native callback is supplied', () => {
  const native = { ...launch(), formatId: 'unrelated-printed-format' };
  render(
    h(PrintedPreconRoute, {
      loaded: { ...loaded, format: { ...loaded.format, id: 'unrelated-printed-format' } },
      title: 'Another format',
      sourceCode: undefined,
      page: 'constructed',
      route: route(),
      onSetParams: vi.fn(),
      nativeConstructed: native,
    }),
  );
  expect(screen.getByRole('button', { name: 'Play Forge match' })).toBeTruthy();
  expect(native.onPlay).not.toHaveBeenCalled();
});

it('keeps a remote deck submission on its existing path', () => {
  const native = launch();
  const onSubmitDeck = vi.fn();
  render(
    h(PrintedPreconRoute, {
      loaded,
      title: row.name,
      sourceCode: undefined,
      page: 'constructed',
      route: route(),
      onSetParams: vi.fn(),
      nativeConstructed: native,
      onSubmitDeck,
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Submit this deck to the table' }));
  expect(onSubmitDeck).toHaveBeenCalledOnce();
  expect(native.onPlay).not.toHaveBeenCalled();
});

it.each(['missing-inventory', 'invalid-inventory', 'wrong-set', 'unqualified-assets'] as const)(
  'retains Forge for unqualified staged assets: %s',
  async (qualified) => {
    hashSource()!.location.hash =
      '#/play/constructed?source=printed%3Am11&deck=blue-black-control&against=red-green-ramp';
    const adapter = vi
      .spyOn(deal, 'dealNativeConstructedGame')
      .mockReturnValue(deal.dealMirrorGame(EXAMPLE_CARDS).config);
    vi.stubGlobal('fetch', async (url: string) => {
      const body =
        url === 'formats/index.json'
          ? { schemaVersion: 2, formats: [row] }
          : url === row.constructedAdmissionUrl
            ? { schemaVersion: 1, formatId: loaded.format.id, cards: [...loaded.printings.keys()] }
            : url.startsWith('formats/m11/')
              ? JSON.parse(readFileSync(`packages/data/data/m11/${url.split('/').at(-1)!}`, 'utf8'))
              : url === 'inventory.json' && qualified !== 'missing-inventory'
                ? {
                    schemaVersion: 1,
                    formats: [
                      {
                        id: 'm11',
                        name: row.name,
                        origin: 'printed',
                        startingLife: 20,
                        decks: loaded.format.decks.map(({ id, name }) => ({
                          id,
                          name,
                          cards: [
                            {
                              physicalId: 'fixture',
                              name: EXAMPLE_CARDS[0]!.name,
                              count: 60,
                              art: [...loaded.printings.values()][0]!.art,
                            },
                          ],
                          native: {
                            kind: 'available',
                            cardIds: Array<string>(60).fill(EXAMPLE_CARDS[0]!.id),
                          },
                        })),
                      },
                    ],
                  }
                : url === 'set.json'
                  ? {
                      set: {
                        code: qualified === 'wrong-set' ? 'M13' : 'M11',
                        name: row.name,
                        origin: 'official',
                      },
                      cards: EXAMPLE_CARDS,
                    }
                  : null;
      return {
        ok: body !== null,
        status: body === null ? 404 : 200,
        headers: { get: () => 'application/json' },
        json: async () => (url === 'inventory.json' && qualified === 'invalid-inventory' ? {} : body),
      };
    });
    render(
      h(LabApp, {
        cards: [],
        printedFormatIndexUrl: 'formats/index.json',
        setUrl: 'set.json',
        nativeConstructedInventoryUrl: 'inventory.json',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Native Constructed could not be loaded:'),
    );
    expect(await screen.findByRole('button', { name: 'Play Forge match' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play against bot' })).toBeNull();
    expect(adapter).not.toHaveBeenCalled();
  },
);

it('accepts component set codes for multi-set block formats like kld-aer and rejects unrelated sets', () => {
  const basic = BASIC_LANDS[0]!;
  const kldPlains = { ...basic, id: 'kld-250', set: { code: 'KLD', collectorNumber: 250 } };
  const aerPlains = { ...basic, id: 'aer-185', set: { code: 'AER', collectorNumber: 185 } };
  const m11Plains = { ...basic, id: 'm11-230', set: { code: 'M11', collectorNumber: 230 } };
  expect(cardBelongsToFormat(kldPlains, 'kld-aer')).toBe(true);
  expect(cardBelongsToFormat(aerPlains, 'kld-aer')).toBe(true);
  expect(cardBelongsToFormat(m11Plains, 'kld-aer')).toBe(false);
  expect(cardBelongsToFormat(m11Plains, 'm11')).toBe(true);
  const cards = new Map([kldPlains, aerPlains, m11Plains].map((card) => [card.id, card]));
  const ok = validateNativeConstructedDeck(cards, 'kld-aer', {
    schemaVersion: 1,
    formatId: 'kld-aer',
    name: 'Block Basics',
    slots: [
      { cardId: 'kld-250', count: 30 },
      { cardId: 'aer-185', count: 30 },
    ],
  });
  expect(ok.ok).toBe(true);
  const bad = validateNativeConstructedDeck(cards, 'kld-aer', {
    schemaVersion: 1,
    formatId: 'kld-aer',
    name: 'Wrong Set',
    slots: [{ cardId: 'm11-230', count: 60 }],
  });
  expect(bad.ok).toBe(false);
});

it('matches transform DFC printed names (Front // Back) when resolving native Constructed decks', () => {
  const baseCreature = EXAMPLE_CARDS.find((card) => card.kind === 'creature')!;
  const dfc = {
    ...baseCreature,
    id: 'isd-114',
    name: 'Screeching Bat',
    set: { code: 'ISD', collectorNumber: 114 },
    backFace: {
      kind: 'creature' as const,
      name: 'Stalking Vampire',
      artifact: false,
      supertypes: [],
      colors: ['B' as const],
      subtypes: ['Vampire'],
      power: 5,
      toughness: 5,
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    },
  };
  expect(printedCardName(dfc)).toBe('Screeching Bat // Stalking Vampire');
  const inventory = readNativeConstructedInventory({
    schemaVersion: 1,
    formats: [
      {
        id: 'isd',
        name: 'Innistrad',
        origin: 'printed',
        startingLife: 20,
        decks: [
          {
            id: 'vampires',
            name: 'Vampires',
            cards: [
              {
                physicalId: 'isd-printed-v1:0114',
                name: 'Screeching Bat // Stalking Vampire',
                count: 4,
                art: [...loaded.printings.values()][0]!.art,
              },
            ],
            native: { kind: 'available', cardIds: Array<string>(4).fill('isd-114') },
          },
        ],
      },
    ],
  });
  const setup = nativeConstructedSetup(
    inventory,
    new Map([['isd-114', dfc]]),
    'isd',
    ['vampires', 'vampires'],
    'dfc-seed',
  );
  expect(setup.decks[0].cards).toHaveLength(4);
  expect(setup.decks[0].cards[0]!.id).toBe('isd-114');
});

it('launches seeded autoplay=1 native Constructed match cleanly without a React #185 update loop', async () => {
  hashSource()!.location.hash =
    '#/play/constructed?against=red-green-ramp&autoplay=1&deck=blue-black-control&seed=autoplay-seed-1&source=printed%3Am11';
  vi.spyOn(nativeConstructed, 'nativeConstructedQualified').mockResolvedValue(true);
  vi.spyOn(nativeConstructed, 'nativeFormatPinned').mockReturnValue(true);
  const mirror = deal.dealMirrorGame(EXAMPLE_CARDS).config;
  const dealSpy = vi.spyOn(deal, 'dealNativeConstructedGame').mockReturnValue(mirror);
  vi.stubGlobal('fetch', async (url: string) => {
    const body =
      url === 'formats/index.json'
        ? { schemaVersion: 2, formats: [row] }
        : url === row.constructedAdmissionUrl
          ? { schemaVersion: 1, formatId: loaded.format.id, cards: [...loaded.printings.keys()] }
          : url.startsWith('formats/m11/')
            ? JSON.parse(readFileSync(`packages/data/data/m11/${url.split('/').at(-1)!}`, 'utf8'))
            : url === 'inventory.json'
              ? {
                  schemaVersion: 1,
                  formats: [
                    {
                      id: 'm11',
                      name: row.name,
                      origin: 'printed',
                      startingLife: 20,
                      decks: loaded.format.decks.map(({ id, name }) => ({
                        id,
                        name,
                        cards: [
                          {
                            physicalId: 'fixture',
                            name: EXAMPLE_CARDS[0]!.name,
                            count: 60,
                            art: [...loaded.printings.values()][0]!.art,
                          },
                        ],
                        native: {
                          kind: 'available',
                          cardIds: Array<string>(60).fill(EXAMPLE_CARDS[0]!.id),
                        },
                      })),
                    },
                  ],
                }
              : url === 'set.json'
                ? {
                    set: { code: 'M11', name: row.name, origin: 'official' },
                    cards: EXAMPLE_CARDS,
                  }
                : null;
    return {
      ok: body !== null,
      status: body === null ? 404 : 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    };
  });

  render(
    h(LabApp, {
      cards: [],
      printedFormatIndexUrl: 'formats/index.json',
      setUrl: 'set.json',
      nativeConstructedInventoryUrl: 'inventory.json',
    }),
  );

  const rollBtn = await screen.findByRole('button', { name: 'Roll for first' });
  expect(rollBtn).toBeTruthy();
  expect(dealSpy).toHaveBeenCalledTimes(1);
  expect(hashSource()!.location.hash).not.toContain('autoplay=1');

  // Advance past the opening roll into the live board (DrawnMark) without any update loop.
  fireEvent.click(rollBtn);
  const skipBtn = screen.queryByRole('button', { name: 'Skip the roll' });
  if (skipBtn !== null) fireEvent.click(skipBtn);
  fireEvent.click(await screen.findByRole('button', { name: 'Begin' }));
  expect(await screen.findByRole('button', { name: 'Keep this hand' })).toBeTruthy();
  expect(dealSpy).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Game' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Back to Constructed decks' }));
  expect(await screen.findByRole('button', { name: 'Play against bot' })).toBeTruthy();
  expect(dealSpy).toHaveBeenCalledTimes(1);
});
