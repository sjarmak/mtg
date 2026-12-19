// @vitest-environment jsdom
/**
 * Unit verification for #538 and #537:
 *  - LabApp scopes Customize > Decks to the selected set (excluding NPF and
 *    other unrelated staged sets), even after visiting the Cards tab or when a
 *    deck server exposes multi-set workbench variations.
 *  - ConstructedBuilder memoizes the pool grid and individual pool card faces
 *    so toggling Tools/Filters re-renders zero pool cards and editing one card
 *    only re-renders that card.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EXAMPLE_CARDS, parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import { LabApp } from '../../src/dev/LabApp';
import { hashSource } from '../../src/app/router';
import { SET_INDEX_VERSION } from '../../src/lab/set-index';
import { ART_MANIFEST_VERSION } from '../../src/lab/art-manifest';
import { ART_PENDING_LABEL } from '../../src/card/ArtSlot';
import { BUILD_LABEL, IMPORT_LABEL } from '../../src/routes/DeckRoute';
import {
  CONSTRUCTED_POOL_LABEL,
  ConstructedBuilder,
  addCopyLabel,
} from '../../src/routes/deck/ConstructedBuilder';
import { ConstructedGame } from '../../src/routes/deck/ConstructedGame';
import { addCopy, deckFor, emptyBuild, selectable } from '../../src/routes/deck/build';
import { DECK_TEXT_LABEL, LOAD_TEXT_LABEL } from '../../src/routes/deck/DeckFilePanel';
import { toSavedDeck, writeSavedDecks } from '../../src/routes/deck/saved-decks';
import { resetDeckKeeping } from '../../src/routes/deck/deck-keeping';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  const host = globalThis as { readonly localStorage?: { clear?: () => void } };
  host.localStorage?.clear?.();
  resetDeckKeeping();
});

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);

const RAW_FIXTURE = JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as {
  readonly set: Record<string, unknown>;
  readonly cards: readonly Record<string, unknown>[];
};

const FIXTURE_NONBASICS = RAW_FIXTURE.cards.filter(
  (card) =>
    !(card['kind'] === 'land' && Array.isArray(card['supertypes']) && card['supertypes'].includes('basic')),
);

function makeSetDoc(
  code: string,
  name: string,
  count: number,
  offset: number,
): {
  readonly doc: unknown;
  readonly art: unknown;
  readonly cards: readonly Card[];
} {
  const rawCards: Record<string, unknown>[] = [];
  const artEntries: Record<string, readonly { readonly href: string; readonly alt: string }[]> = {};
  for (let index = 0; index < count; index += 1) {
    const template = FIXTURE_NONBASICS[(offset + index) % FIXTURE_NONBASICS.length]!;
    const baseName = String(template['name']);
    const id = `${code.toLowerCase()}-${String(index + 1)}`;
    const cardName = `${baseName} ${id}`;
    const oracleText =
      typeof template['oracleText'] === 'string'
        ? template['oracleText'].replaceAll(baseName, cardName)
        : template['oracleText'];
    rawCards.push({
      ...template,
      id,
      name: cardName,
      ...(oracleText === undefined ? {} : { oracleText }),
      set: { code, collectorNumber: index + 1 },
    });
    artEntries[id] = [{ href: `art/${id}.png`, alt: `${cardName} illustration` }];
  }
  return {
    doc: { set: { ...RAW_FIXTURE.set, code, name, origin: 'official' }, cards: rawCards },
    art: { formatVersion: ART_MANIFEST_VERSION, art: artEntries },
    cards: rawCards.map((card) => parseCard(card)),
  };
}

const M11 = makeSetDoc('M11', 'Magic 2011', 4, 0);
const RTR = makeSetDoc('RTR', 'Return to Ravnica', 3, 10);
const NPF = makeSetDoc('NPF', 'native promotion pool', 6, 20);

const INDEX = {
  formatVersion: SET_INDEX_VERSION,
  selected: 'm11',
  sets: [
    {
      stem: 'm11',
      name: 'Magic 2011',
      code: 'M11',
      what: 'test fixture',
      cardCount: M11.cards.length,
      reduced: true,
      origin: 'official',
      setUrl: 'sets/m11/set.json',
      artUrl: 'sets/m11/art.json',
    },
    {
      stem: 'rtr',
      name: 'Return to Ravnica',
      code: 'RTR',
      what: 'test fixture',
      cardCount: RTR.cards.length,
      reduced: true,
      origin: 'official',
      setUrl: 'sets/rtr/set.json',
      artUrl: 'sets/rtr/art.json',
    },
    {
      stem: 'npf',
      name: 'native promotion pool',
      code: 'NPF',
      what: 'test fixture',
      cardCount: NPF.cards.length,
      reduced: true,
      origin: 'official',
      setUrl: 'sets/npf/set.json',
    },
  ],
};

const ROUTES: Readonly<Record<string, unknown>> = {
  'sets/index.json': INDEX,
  'sets/m11/set.json': M11.doc,
  'sets/m11/art.json': M11.art,
  'sets/rtr/set.json': RTR.doc,
  'sets/rtr/art.json': RTR.art,
  'sets/npf/set.json': NPF.doc,
};

function stubFetch(seen: string[], variations?: readonly Record<string, unknown>[]): void {
  vi.stubGlobal('fetch', (input: string) => {
    const url = String(input);
    seen.push(url);
    if (url.endsWith('/deck-api/variations')) {
      if (variations === undefined) return Promise.reject(new Error('connection refused'));
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ variations, unreadable: [] }),
        text: () => Promise.resolve(''),
      });
    }
    const body = ROUTES[url];
    if (body === undefined) {
      return Promise.resolve({
        ok: false,
        status: 404,
        headers: { get: () => null },
        json: () => Promise.resolve(null),
        text: () => Promise.resolve(''),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    });
  });
}

function mountLab(hash: string, seen: string[], variations?: readonly Record<string, unknown>[]): void {
  const source = hashSource();
  if (source === null) throw new Error('expected browser location');
  source.location.hash = hash;
  stubFetch(seen, variations);
  render(h(LabApp, { setIndexUrl: 'sets/index.json', cards: EXAMPLE_CARDS }));
}

describe('Customize > Decks selected-set pool scoping (#538)', () => {
  it('lists only the selected set in New deck, skips fetching NPF/RTR, and shows zero ART PENDING', async () => {
    const seen: string[] = [];
    mountLab('#/customize/decks', seen);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: BUILD_LABEL })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: BUILD_LABEL }));
    // LabApp mounts GlobalStyles (mobile-first CSS in jsdom), so switch to the pool pane.
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTED_POOL_LABEL }));

    const pool = screen.getByRole('group', { name: CONSTRUCTED_POOL_LABEL });
    for (const card of M11.cards) {
      expect(within(pool).getByText(card.name)).toBeTruthy();
    }
    for (const card of [...RTR.cards, ...NPF.cards]) {
      expect(within(pool).queryByText(card.name)).toBeNull();
    }
    expect(within(pool).queryByText(ART_PENDING_LABEL)).toBeNull();
    expect(within(pool).getAllByRole('img').length).toBeGreaterThanOrEqual(M11.cards.length);
    expect(seen).not.toContain('sets/npf/set.json');
    expect(seen).not.toContain('sets/rtr/set.json');
  });

  it('stays scoped to the selected set even after visiting Cards (which loads the full library)', async () => {
    const seen: string[] = [];
    mountLab('#/cards', seen);

    await waitFor(() => {
      expect(seen).toContain('sets/npf/set.json');
    });

    fireEvent.click(screen.getByRole('link', { name: 'Customize' }));
    fireEvent.click(screen.getByRole('link', { name: 'Decks' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: BUILD_LABEL })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: BUILD_LABEL }));
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTED_POOL_LABEL }));

    const pool = screen.getByRole('group', { name: CONSTRUCTED_POOL_LABEL });
    for (const card of M11.cards) {
      expect(within(pool).getByText(card.name)).toBeTruthy();
    }
    for (const card of [...RTR.cards, ...NPF.cards]) {
      expect(within(pool).queryByText(card.name)).toBeNull();
    }
    expect(within(pool).queryByText(ART_PENDING_LABEL)).toBeNull();
  });

  it('keeps saved decks and imported decklists working against the selected set', async () => {
    const target = M11.cards[0]!;
    const build = addCopy(addCopy(emptyBuild(M11.cards), target.id), target.id);
    writeSavedDecks([
      toSavedDeck('saved-m11', 'my selected-set list', build, '2026-12-18T00:00:00.000Z', {
        name: 'Magic 2011',
        origin: 'official',
      }),
    ]);

    const seen: string[] = [];
    mountLab('#/customize/decks', seen);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open my selected-set list' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open my selected-set list' }));
    expect(screen.getByDisplayValue('my selected-set list')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All decks' }));
    fireEvent.click(screen.getByRole('button', { name: IMPORT_LABEL }));
    fireEvent.change(screen.getByLabelText(DECK_TEXT_LABEL), {
      target: { value: `4 ${target.name}\n20 Plains\n` },
    });
    fireEvent.click(screen.getByRole('button', { name: LOAD_TEXT_LABEL }));
    expect(screen.getByText(/Built .* from the list/u)).toBeTruthy();
  });
});

describe('ConstructedBuilder pool memoization (#537)', () => {
  it('skips re-rendering pool cards when toggling Tools or Filters, and only re-renders the edited card on +', () => {
    const pool = selectable(M11.cards);
    const calls: string[] = [];
    const artFor = (card: Card): { readonly src: string; readonly alt: string } => {
      calls.push(card.id);
      return { src: `art/${card.id}.png`, alt: card.name };
    };

    render(h(ConstructedGame, { pool, artFor }));

    // Initial render calls artFor for indexing + each rendered card face.
    calls.length = 0;

    // Toggling Tools and Filters must not re-render any pool card face.
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(calls).toEqual([]);

    // Adding one copy of card 0 must not re-render any other pool card face.
    const first = pool[0]!;
    const poolIds = new Set(pool.map((card) => card.id));
    const poolRegion = screen.getByRole('group', { name: CONSTRUCTED_POOL_LABEL });
    fireEvent.click(within(poolRegion).getByRole('button', { name: addCopyLabel(first.name) }));
    const poolArtCalls = calls.filter((id) => poolIds.has(id));
    expect(poolArtCalls.every((id) => id === first.id)).toBe(true);
    expect(poolArtCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps ConstructedBuilder stateless props compatible when rendered directly', () => {
    const build = emptyBuild(M11.cards);
    render(
      h(ConstructedBuilder, {
        build,
        deck: deckFor(build),
        onAdd: () => undefined,
        onCut: () => undefined,
        onClear: () => undefined,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        onLoad: () => undefined,
        onPlay: () => undefined,
      }),
    );
    expect(screen.getByRole('group', { name: CONSTRUCTED_POOL_LABEL })).toBeTruthy();
  });
});
