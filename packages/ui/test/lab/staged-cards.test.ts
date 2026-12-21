// @vitest-environment jsdom
/**
 * What the Cards tab says it is showing, from the fetch inward.
 *
 * The third of `mtg-ihtz`'s three, and the one with no wrong number in it: the
 * gallery drew whatever list `LabApp` had at that instant under a heading that
 * said "Cards" and nothing else. Before the staged set lands that list is the
 * DSL example cards, which is one frame; when the staged document fails to
 * parse it is the example cards for as long as the tab is open, and a person
 * who staged a 249-card set and is scrolling seventeen example cards has no way
 * to find that out from this page.
 *
 * The route-level states are pinned in `../cards.test.ts`. This file is the
 * wire: the set arrives the way `npm run play` delivers it, through `LabApp`'s
 * fetch, so nothing here asserts that a prop was passed.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { LabApp } from '../../src/dev/LabApp';
import { SET_PICKER_LABEL } from '../../src/app/SetPicker';
import { SET_INDEX_URL, SET_INDEX_VERSION } from '../../src/lab/set-index';
import { CARDS_LOADING_TITLE, CARDS_UNREADABLE_TITLE } from '../../src/routes/CardsRoute';
import { hashSource } from '../../src/app/router';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** `path.join` rather than `new URL(…, import.meta.url)`: see `staged-play.test.ts`. */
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

const SET_DOCUMENT: unknown = JSON.parse(readFileSync(SET_FIXTURE, 'utf8'));
const SET_NAME = 'Tideglass Reach';

function stubFetch(routes: Readonly<Record<string, unknown>>): void {
  vi.stubGlobal('fetch', (url: string) => {
    const body = routes[url];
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
      headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    });
  });
}

function setHash(hash: string): void {
  const source = hashSource();
  if (source === null) throw new Error('this test needs a browser location');
  source.location.hash = hash;
}

function openCards(): void {
  setHash('#/cards');
  render(h(LabApp, { replayUrl: 'missing.jsonl', setUrl: 'set.json', cards: EXAMPLE_CARDS }));
}

/**
 * The tab itself, not the shell around it.
 *
 * The shell title already names the staged set, and it named it while this tab
 * drew another set's cards under "Cards" — a heading beside a title is not the
 * same claim as a heading over a gallery. So every assertion here is scoped to
 * the page, or it would pass on the chrome.
 */
function page(): ReturnType<typeof within> {
  return within(screen.getByRole('main'));
}

describe('the Cards tab names the set it is drawing', () => {
  it.each([false, true])('retains official origin in the gallery and viewer with art=%s', async (loaded) => {
    const card = EXAMPLE_CARDS[0]!;
    stubFetch({
      'set.json': { set: { name: 'Official fixture', origin: 'official' }, cards: [card] },
      ...(loaded
        ? {
            'art.json': {
              formatVersion: 2,
              art: { [card.id]: [{ href: 'fixture.png', alt: 'Fixture art' }] },
            },
          }
        : {}),
    });
    setHash('#/cards');
    const view = render(h(LabApp, { setUrl: 'set.json', artUrl: 'art.json', cards: EXAMPLE_CARDS }));
    await screen.findByText(card.name);
    const root = view.container as unknown as { querySelector(selector: string): unknown };
    const galleryCard = root.querySelector('.mtg-gallery .mtg-card') as {
      getAttribute(name: string): string | null;
    };
    await waitFor(() => expect(galleryCard.getAttribute('data-origin')).toBe('official'));
    if (loaded) await screen.findByRole('img', { name: 'Fixture art' });
    fireEvent.click(galleryCard as unknown as HTMLElement);
    await waitFor(() => {
      const viewerCard = root.querySelector('.mtg-cardpeek .mtg-card') as {
        getAttribute(name: string): string | null;
      } | null;
      expect(viewerCard?.getAttribute('data-origin')).toBe('official');
    });
  });

  it('shows no gallery on the first render, then the staged set by name', async () => {
    stubFetch({ 'set.json': SET_DOCUMENT });
    openCards();

    // Synchronously, before the fetch resolves: the example cards used to be on
    // screen here, indistinguishable from a set.
    expect(page().getByText(CARDS_LOADING_TITLE)).toBeTruthy();
    expect(page().queryByText('Skywatch Sentinel')).toBeNull();

    await waitFor(() => {
      expect(page().getByText(SET_NAME)).toBeTruthy();
    });
    expect(page().getByText('Saltshrine Acolyte')).toBeTruthy();
  });

  it('says the gallery is the example cards when nothing is staged', async () => {
    stubFetch({});
    openCards();

    await waitFor(() => {
      expect(page().getByText(/DSL example cards/)).toBeTruthy();
    });
    expect(page().getByText('Skywatch Sentinel')).toBeTruthy();
  });

  it('draws no example cards under a staged set that could not be read', async () => {
    stubFetch({ 'set.json': { cards: [{ id: 'not-a-card' }] } });
    openCards();

    await waitFor(() => {
      expect(page().getByText(CARDS_UNREADABLE_TITLE)).toBeTruthy();
    });
    expect(page().queryByText('Skywatch Sentinel')).toBeNull();
    expect(page().queryByText(SET_NAME)).toBeNull();
  });

  it('caches previously loaded sets on switch-back and aborts superseded in-flight fetches cleanly', async () => {
    const allCards = (SET_DOCUMENT as { readonly cards: readonly { readonly name: string }[] }).cards;
    const alphaDoc = { set: { code: 'ALP', name: 'Alpha Fixture' }, cards: allCards.slice(0, 4) };
    const betaDoc = { set: { code: 'BET', name: 'Beta Fixture' }, cards: allCards.slice(4, 8) };
    const gammaDoc = { set: { code: 'GAM', name: 'Gamma Fixture' }, cards: allCards.slice(8, 12) };
    const alphaCard = allCards[0]!.name;
    const betaCard = allCards[4]!.name;
    const gammaCard = allCards[8]!.name;

    const indexDoc = {
      formatVersion: SET_INDEX_VERSION,
      selected: 'alpha',
      sets: [
        {
          stem: 'alpha',
          name: 'Alpha Fixture',
          code: 'ALP',
          what: 'fixture',
          cardCount: 4,
          reduced: false,
          origin: 'custom' as const,
          setUrl: 'sets/alpha/set.json',
        },
        {
          stem: 'beta',
          name: 'Beta Fixture',
          code: 'BET',
          what: 'fixture',
          cardCount: 4,
          reduced: false,
          origin: 'custom' as const,
          setUrl: 'sets/beta/set.json',
        },
        {
          stem: 'gamma',
          name: 'Gamma Fixture',
          code: 'GAM',
          what: 'fixture',
          cardCount: 4,
          reduced: false,
          origin: 'custom' as const,
          setUrl: 'sets/gamma/set.json',
        },
      ],
    };

    let alphaFetches = 0;
    let resolveSlowBeta: ((value: unknown) => void) | null = null;
    const signalsByUrl: Record<string, { readonly aborted?: boolean } | undefined> = {};

    const jsonResponse = (body: unknown) => ({
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    });

    vi.stubGlobal('fetch', (url: string, init?: { readonly signal?: { readonly aborted?: boolean } }) => {
      signalsByUrl[url] = init?.signal;
      if (url === SET_INDEX_URL) return Promise.resolve(jsonResponse(indexDoc));
      if (url === 'sets/alpha/set.json') {
        alphaFetches += 1;
        return Promise.resolve(jsonResponse(alphaDoc));
      }
      if (url === 'sets/gamma/set.json') return Promise.resolve(jsonResponse(gammaDoc));
      if (url === 'sets/beta/set.json') {
        return new Promise((resolve) => {
          resolveSlowBeta = resolve;
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        headers: { get: () => null },
        json: () => Promise.resolve(null),
        text: () => Promise.resolve(''),
      });
    });

    setHash('#/cards');
    render(h(LabApp, { setUrl: 'set.json', setIndexUrl: SET_INDEX_URL, cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      expect(page().getByText(alphaCard)).toBeTruthy();
    });
    expect(alphaFetches).toBe(1);

    // Switch to slow beta, then supersede with gamma before beta settles.
    fireEvent.change(screen.getByLabelText(SET_PICKER_LABEL), { target: { value: 'beta' } });
    await waitFor(() => {
      expect(resolveSlowBeta).not.toBeNull();
    });
    fireEvent.change(screen.getByLabelText(SET_PICKER_LABEL), { target: { value: 'gamma' } });

    await waitFor(() => {
      expect(page().getByText(gammaCard)).toBeTruthy();
    });

    // Switching back to alpha reuses the in-memory cache without re-fetching.
    fireEvent.change(screen.getByLabelText(SET_PICKER_LABEL), { target: { value: 'alpha' } });
    await waitFor(() => {
      expect(page().getByText(alphaCard)).toBeTruthy();
    });
    expect(alphaFetches).toBe(1);

    // Navigating away from Cards while beta is still in-flight aborts the fetch cleanly.
    fireEvent.click(screen.getAllByRole('link', { name: 'Play' })[0]!);
    await waitFor(() => {
      expect(signalsByUrl['sets/beta/set.json']?.aborted).toBe(true);
    });

    // Resolving the canceled beta response afterwards never returns to alpha/beta cards.
    resolveSlowBeta!(jsonResponse(betaDoc));
    await Promise.resolve();
    expect(page().queryByText(betaCard)).toBeNull();
  });
});
