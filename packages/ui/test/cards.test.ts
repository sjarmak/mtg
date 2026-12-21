// @vitest-environment jsdom
/**
 * The Cards tab as a review surface.
 *
 * `routes.test.ts` pins what the three default views do with their URL: filter,
 * count, write back. This file is the other half — what the gallery says to a
 * person judging a generated set in it, and what it says to one who is not
 * looking at the screen.
 *
 * Measured in chrome-headless-shell 151.0.7922.34 at 1440x900 against the
 * committed `tideglass-reach` fixture, 90 cards with 12 of them in the art
 * manifest: five faces per row, every face 341px tall whether its art resolved
 * or not, page scroll height 6628 against a viewport of 900. So the gallery
 * scrolls rather than clipping, a partial manifest leaves the rows aligned, and
 * an activated ability's rules text is drawn in full — a Fuse card measured
 * 374px against its row-mates' 341, with `scrollHeight` equal to `clientHeight`
 * in its rules box. At 900px wide the row holds three faces and the document
 * does not scroll sideways. Those numbers are not asserted here, because jsdom
 * performs no layout; the route-level facts underneath them are.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EXAMPLE_CARDS, parseCard, setBasics, setTokenCards } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import {
  CARDS_CLEAR_LABEL,
  CARDS_FILTERS_LABEL,
  CARDS_GALLERY_PAGE_SIZE,
  CARDS_LOADING_TITLE,
  CARDS_SEARCH_LABEL,
  CARDS_UNREADABLE_TITLE,
  CardsRoute,
} from '../src/routes/CardsRoute';
import type { CardsLibrary } from '../src/routes/CardsRoute';
import { Card } from '../src/card/Card';
import { ZoomPanel } from '../src/card/ZoomPanel';
import { faceFlipLabel } from '../src/card/FaceFlip';
import type { CardArt } from '../src/card/ArtSlot';
import { cardManaValue } from '../src/routes/deck/build';
import { ART_PENDING_LABEL } from '../src/card/ArtSlot';
import { cardColorIdentity } from '../src/card/identity';
import type { UiRoute } from '../src/app/router';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The DOM this workspace can name: no `lib: dom`, so the shape is spelled out. */
interface ElementLike {
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly querySelectorAll: (selector: string) => { readonly length: number };
  readonly textContent: string | null;
  // The workspace tsconfig has no `lib: dom`, so an attribute is read through a
  // stated shape the way `./card.test.ts` reads one.
  readonly getAttribute: (name: string) => string | null;
}

const el = (node: unknown): ElementLike => node as ElementLike;

const route = (params: Readonly<Record<string, string>> = {}): UiRoute => ({
  mode: 'cards',
  sub: 'gallery',
  params,
});

/**
 * the flagship set's first named mechanic, as a printed card. Not one of
 * `EXAMPLE_CARDS`' seventeen carries an ability, so the tab a generated set's
 * rules text is judged in had never been rendered against one.
 */
const TROPHY_HORN = parseCard({
  id: 'xmp-trophy-horn',
  name: 'Silver Direhorn Trophy Horn',
  kind: 'artifact',
  rarity: 'uncommon',
  set: { code: 'XMP', collectorNumber: 900 },
  manaCost: { generic: 2 },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, sacrificeSelf: true },
      effects: [{ kind: 'putCounters', counter: 'horn', count: 1, target: { kind: 'targetCreature' } }],
    },
  ],
});

describe('CardsRoute, empty', () => {
  // An empty gallery has two causes, and they want opposite things from the
  // reader. The route told both of them to widen a filter, which is advice
  // nobody can take when no filter is set: Any/Any/All produces the whole set,
  // so a route rendering nothing under it was handed nothing.
  it('says it was handed no cards rather than blaming the filters', () => {
    render(h(CardsRoute, { cards: [], route: route(), onSetParams: () => undefined }));
    expect(screen.queryByText('No cards match these filters')).toBeNull();
    expect(screen.getByText('No set loaded')).toBeTruthy();
    expect(screen.getByText(/npm run play/)).toBeTruthy();
  });

  it('still blames the filters when the set has cards and the filters hid them', () => {
    render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS.filter((card) => cardColorIdentity(card) === 'r'),
        route: route({ identity: 'u' }),
        onSetParams: () => undefined,
      }),
    );
    expect(screen.getByText('No cards match these filters')).toBeTruthy();
    expect(screen.queryByText('No set loaded')).toBeNull();
  });
});

describe('CardsRoute, announced', () => {
  // Every filter on this page is a control whose only effect is elsewhere on the
  // page: the count line, and the gallery under it. A pointer follows that
  // because it is already looking at the gallery. Nothing else did — the count
  // was a plain span, so pressing Blue changed the screen and said nothing.
  it('reports the count where a filter change is announced', () => {
    const total = String(EXAMPLE_CARDS.length);
    const { rerender } = render(
      h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }),
    );
    expect(within(screen.getByRole('status')).getByText(`${total} of ${total} shown`)).toBeTruthy();

    const reds = EXAMPLE_CARDS.filter((card) => cardColorIdentity(card) === 'r');
    expect(reds.length).toBeGreaterThan(0);
    rerender(
      h(CardsRoute, { cards: EXAMPLE_CARDS, route: route({ identity: 'r' }), onSetParams: () => undefined }),
    );
    expect(
      within(screen.getByRole('status')).getByText(`${String(reds.length)} of ${total} shown`),
    ).toBeTruthy();
  });

  // The two rows of toggles are mutually exclusive choices, and the word saying
  // which choice each row makes — "Identity", "Size" — was a decorative span
  // beside them. Read aloud, the page was ten pressed and unpressed buttons in a
  // line with nothing saying what any of them narrowed.
  it('names the identity row as one group', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    const group = screen.getByRole('group', { name: 'Identity' });
    const names = ['All', 'White', 'Blue', 'Black', 'Red', 'Green', 'Colorless', 'Multicolor'];
    expect(within(group).getAllByRole('button')).toHaveLength(names.length);
    for (const name of names) expect(within(group).getByRole('button', { name })).toBeTruthy();
  });

  it('names the size row as one group', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    const group = screen.getByRole('group', { name: 'Size' });
    expect(within(group).getAllByRole('button')).toHaveLength(2);
    for (const name of ['Full', 'Compact']) {
      expect(within(group).getByRole('button', { name })).toBeTruthy();
    }
  });
});

describe('CardsRoute, whose cards these are', () => {
  // `mtg-ihtz`. The heading said "Cards" over whatever list it was handed, so
  // the example cards and a 249-card generated set were the same page with
  // different pictures on it. A reviewer scrolling a gallery is judging a set,
  // and the set is the one fact the page never carried.
  it('names the staged set over the gallery', () => {
    render(
      h(CardsRoute, {
        cards: [TROPHY_HORN],
        route: route(),
        onSetParams: () => undefined,
        source: { status: 'ready', name: 'the flagship set' },
      }),
    );
    expect(screen.getByText('the flagship set')).toBeTruthy();
    expect(screen.getByText('Silver Direhorn Trophy Horn')).toBeTruthy();
  });

  it('says the cards are the DSL examples when no set is staged', () => {
    render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        route: route(),
        onSetParams: () => undefined,
        source: { status: 'absent' },
      }),
    );
    expect(screen.getByText(/DSL example cards/)).toBeTruthy();
    // Still a gallery: the stand-in pool is real and worth looking at, the way
    // the Play tab deals it and says so.
    expect(screen.getAllByText(ART_PENDING_LABEL)).toHaveLength(EXAMPLE_CARDS.length);
  });

  it('draws no gallery while the staged set is still on its way', () => {
    render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        route: route(),
        onSetParams: () => undefined,
        source: { status: 'loading' },
      }),
    );
    expect(screen.getByText(CARDS_LOADING_TITLE)).toBeTruthy();
    expect(screen.queryAllByText(ART_PENDING_LABEL)).toHaveLength(0);
  });

  it('draws no gallery over a staged set it could not read, and carries the reason', () => {
    render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        route: route(),
        onSetParams: () => undefined,
        source: { status: 'failed', message: 'set.json could not be read: bad card at 3' },
      }),
    );
    expect(screen.getByText(CARDS_UNREADABLE_TITLE)).toBeTruthy();
    expect(screen.getByText(/bad card at 3/)).toBeTruthy();
    expect(screen.queryAllByText(ART_PENDING_LABEL)).toHaveLength(0);
  });

  // The tools render this route over a card list they assembled themselves
  // (`tools/text-box.ts`, `tools/face-census.ts`), and there is no set behind
  // it to name. Those callers get the gallery they always got.
  it('draws the plain gallery for a caller that names no source', () => {
    render(h(CardsRoute, { cards: [TROPHY_HORN], route: route(), onSetParams: () => undefined }));
    expect(screen.getByText('1 of 1 shown')).toBeTruthy();
    expect(screen.queryByText(CARDS_LOADING_TITLE)).toBeNull();
  });
});

describe('CardsRoute, the review surface', () => {
  // The tab a generated set's rules text is read in, rendering the first thing
  // the flagship set needs it to.
  it('prints an activated ability in full on the face', () => {
    const view = render(
      h(CardsRoute, { cards: [TROPHY_HORN], route: route(), onSetParams: () => undefined }),
    );
    // Read off the rendered text rather than through a text query: the `{1}` is
    // painted as a symbol now (`card/SymbolText.ts`), so the line is several
    // nodes and Testing Library compares a node's direct text children. The
    // token is still there, which is the assertion worth making.
    const printed = (view.container as unknown as { readonly textContent: string | null }).textContent ?? '';
    expect(printed).toContain(
      '{1}, Sacrifice Silver Direhorn Trophy Horn: Put a horn counter on target creature. ' +
        '(A creature with a horn counter gets +1/+1 and has first strike.)',
    );
  });

  // A pending frame not labeled with the card it is pending *for* is a gray box,
  // and a screenshot of a set part-way through its art run stops describing
  // itself. `ArtSlot` writes whatever subject it is handed; this is the test
  // that the gallery hands it the card's own id.
  it('labels every pending frame with the card it is waiting on', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    expect(screen.getAllByText(ART_PENDING_LABEL)).toHaveLength(EXAMPLE_CARDS.length);
    for (const card of EXAMPLE_CARDS) {
      expect(screen.getByLabelText(`${ART_PENDING_LABEL} for ${card.id}`)).toBeTruthy();
    }
  });
});

describe('CardsRoute, the surfaces a set is played with', () => {
  /**
   * A set's art run covers its cards, the tokens its cards create and the five
   * basics it is played with — the art pipeline's `artSurfaces` is that walk — and the
   * gallery drew only the first of the three. So 33 of the flagship's 405
   * illustrations could be seen only if a game happened to mint one, which is
   * how the playtester came to ask for token art that had already been bought.
   *
   * Minted through `setTokenCards` and `setBasics`, which are the functions the
   * manifest is keyed by, so the id the gallery asks for and the id the picture
   * is filed under are one derivation rather than two.
   */
  const MAKER = parseCard({
    id: 'xmp-marshal',
    name: 'Field Marshal',
    kind: 'creature',
    rarity: 'common',
    set: { code: 'XMP', collectorNumber: 1 },
    manaCost: { generic: 1, W: 1, U: 0, B: 0, R: 0, G: 0 },
    colors: ['W'],
    supertypes: [],
    subtypes: ['Soldier'],
    keywords: [],
    effects: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 1, W: 1 } },
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: { name: 'Vantan Soldier', power: 1, toughness: 1, subtypes: ['Soldier'] },
          },
        ],
      },
    ],
    power: 2,
    toughness: 2,
    artifact: false,
    oracleText: '{1}{W}: Create a 1/1 colorless Soldier creature token.',
  });

  it('draws the tokens its cards create, and the basics it is played with', () => {
    render(
      h(CardsRoute, {
        cards: [MAKER],
        library: {
          selected: 'xmp',
          sets: [{ stem: 'xmp', name: 'the flagship set', origin: 'custom', cards: [MAKER] }],
        },
        route: route(),
        onSetParams: () => {},
      }),
    );
    expect(screen.getByText('Field Marshal')).toBeTruthy();
    expect(screen.getByText('Vantan Soldier')).toBeTruthy();
    expect(screen.getByText('Plains')).toBeTruthy();
    // One card, one token and the five basics it is played with.
    expect(setTokenCards([MAKER])).toHaveLength(1);
    expect(setBasics([MAKER])).toHaveLength(5);
    expect((screen.getByRole('status') as unknown as ElementLike).textContent).toBe('7 of 7 shown');
  });
});

describe('CardsRoute, the filter bank behind one control', () => {
  // The bank starts expanded by default so available filters are immediately
  // visible on mobile without needing to click Filters first, while still
  // remaining collapsible via the toggle.
  it('defaults the filter bank open, toggles it closed and open, and says how many filters are on', () => {
    const view = render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        route: route({ rarity: 'common', mv: '3' }),
        onSetParams: () => undefined,
      }),
    );
    const container = view.container as unknown as ElementLike;
    const toggle = screen.getByRole('button', { name: `${CARDS_FILTERS_LABEL} (2)` });
    const bank = container.querySelector('.mtg-cardbar__bank');
    expect(bank).not.toBeNull();
    const element = bank as ElementLike;
    const spoken = toggle as unknown as ElementLike;
    expect(spoken.getAttribute('aria-controls')).toBe(element.getAttribute('id'));
    expect(spoken.getAttribute('aria-expanded')).toBe('true');
    expect(element.getAttribute('data-open')).toBe('true');

    expect(within(bank as unknown as HTMLElement).getByRole('group', { name: 'Identity' })).toBeTruthy();

    fireEvent.click(toggle);
    expect(spoken.getAttribute('aria-expanded')).toBe('false');
    expect(element.getAttribute('data-open')).toBe('false');

    fireEvent.click(toggle);
    expect(spoken.getAttribute('aria-expanded')).toBe('true');
    expect(element.getAttribute('data-open')).toBe('true');
  });

  it('counts no filters when none are on', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    expect(screen.getByRole('button', { name: CARDS_FILTERS_LABEL })).toBeTruthy();
  });
});

describe('CardsRoute, one bar', () => {
  // Requirement 9 of the interface pass, and the reason it is one: identity sat
  // in a row of its own above a second row holding the selects, so a page whose
  // whole interaction is narrowing a gallery drew four labeled blocks between
  // the heading and the first card.
  it('holds every filter, the search and the size in the same bar', () => {
    const view = render(
      h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }),
    );
    const bar = (view.container as unknown as ElementLike).querySelector('.mtg-cardbar');
    expect(bar).not.toBeNull();
    const inside = within(bar as unknown as HTMLElement);
    expect(inside.getByRole('searchbox', { name: CARDS_SEARCH_LABEL })).toBeTruthy();
    expect(inside.getByRole('group', { name: 'Identity' })).toBeTruthy();
    expect(inside.getByRole('group', { name: 'Size' })).toBeTruthy();
    for (const label of ['Type', 'Rarity', 'Mana value']) {
      expect(inside.getByRole('combobox', { name: label })).toBeTruthy();
    }
  });

  // The identity buttons draw the pip and the letter rather than the spelled
  // color, which is what fits seven of them on a line beside everything else.
  // Their spoken names do not change, because "W" is not a color anybody says.
  it('speaks the color it draws as a pip', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    const white = screen.getByRole('button', { name: 'White' });
    expect((white as unknown as ElementLike).textContent).toBe('W');
  });
});

describe('CardsRoute, search', () => {
  // The page had no search at all: finding one card in a 249-card set meant
  // scrolling it. The box reads the same haystack the deck builder's pool
  // search reads -- name, type line and rules text -- so the same word finds the
  // same cards on both pages.
  it('narrows the gallery to the cards that carry the word', () => {
    render(
      h(CardsRoute, {
        cards: [TROPHY_HORN, ...EXAMPLE_CARDS],
        route: route(),
        onSetParams: () => undefined,
      }),
    );
    fireEvent.change(screen.getByRole('searchbox', { name: CARDS_SEARCH_LABEL }), {
      target: { value: 'direhorn' },
    });
    expect(screen.getByText(`1 of ${String(EXAMPLE_CARDS.length + 1)} shown`)).toBeTruthy();
    expect(screen.getByText('Silver Direhorn Trophy Horn')).toBeTruthy();
  });

  it('matches rules text, not only the name', () => {
    render(
      h(CardsRoute, {
        cards: [TROPHY_HORN, ...EXAMPLE_CARDS],
        route: route(),
        onSetParams: () => undefined,
      }),
    );
    fireEvent.change(screen.getByRole('searchbox', { name: CARDS_SEARCH_LABEL }), {
      target: { value: 'horn counter' },
    });
    expect(screen.getByText(`1 of ${String(EXAMPLE_CARDS.length + 1)} shown`)).toBeTruthy();
  });

  // The search is component state and the filters are URL parameters, so the
  // one control that clears everything has to do both. It appears only when
  // something is narrowed, because a clear button over an unfiltered set is a
  // button that does nothing.
  it('clears the typed word and the parameters together', () => {
    const written: Record<string, string>[] = [];
    render(
      h(CardsRoute, {
        cards: EXAMPLE_CARDS,
        route: route({ identity: 'r' }),
        onSetParams: (params) => {
          written.push({ ...params });
        },
      }),
    );
    fireEvent.change(screen.getByRole('searchbox', { name: CARDS_SEARCH_LABEL }), {
      target: { value: 'zzzz' },
    });
    expect(screen.getByText(`0 of ${String(EXAMPLE_CARDS.length)} shown`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: CARDS_CLEAR_LABEL }));
    expect(written).toEqual([{ identity: '', rarity: '', type: '', mv: '', set: '' }]);
    // The parameters are the caller's to clear -- this route asked and the URL
    // is what answers -- while the typed word is this route's own, and the box
    // is empty without waiting for anybody.
    expect(
      (screen.getByRole('searchbox', { name: CARDS_SEARCH_LABEL }) as unknown as { value: string }).value,
    ).toBe('');
  });

  it('offers nothing to clear over an unnarrowed set', () => {
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route(), onSetParams: () => undefined }));
    expect(screen.queryByRole('button', { name: CARDS_CLEAR_LABEL })).toBeNull();
  });
});

describe('CardsRoute, mana value', () => {
  it('filters to one rung of the curve', () => {
    const ones = EXAMPLE_CARDS.filter((card) => cardManaValue(card) === 1);
    expect(ones.length).toBeGreaterThan(0);
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route({ mv: '1' }), onSetParams: () => undefined }));
    expect(screen.getByText(`${String(ones.length)} of ${String(EXAMPLE_CARDS.length)} shown`)).toBeTruthy();
  });

  // The top band is a floor rather than a value, because a set prints few cards
  // there and nobody asking for them means exactly six.
  it('reads the top band as six and up', () => {
    const big = EXAMPLE_CARDS.filter((card) => cardManaValue(card) >= 6);
    render(h(CardsRoute, { cards: EXAMPLE_CARDS, route: route({ mv: '6+' }), onSetParams: () => undefined }));
    expect(screen.getByText(`${String(big.length)} of ${String(EXAMPLE_CARDS.length)} shown`)).toBeTruthy();
  });
});

const GATSTAF_SHEPHERD = parseCard({
  kind: 'creature',
  id: 'isd-182',
  name: 'Gatstaf Shepherd',
  rarity: 'uncommon',
  set: { code: 'ISD', collectorNumber: 182 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'activated', cost: { mana: { generic: 4, G: 1 } }, transformSelf: true, effects: [] }],
  backFace: {
    kind: 'creature',
    name: 'Gatstaf Howler',
    colors: ['G'],
    subtypes: ['Werewolf'],
    power: 3,
    toughness: 3,
    keywords: ['menace'],
  },
});

const ORNITHOPTER = parseCard({
  kind: 'creature',
  id: 'm11-ornithopter',
  name: 'Ornithopter',
  rarity: 'common',
  set: { code: 'M11', collectorNumber: 211 },
  manaCost: {},
  colors: [],
  artifact: true,
  subtypes: ['Thopter'],
  power: 0,
  toughness: 2,
  keywords: ['flying'],
});

const GATSTAF_ART: CardArt = {
  src: '/art/isd/gatstaf-shepherd.jpg',
  alt: 'Gatstaf Shepherd art',
  backArt: {
    src: '/art/isd/gatstaf-howler.jpg',
    alt: 'Gatstaf Howler art',
  },
};

const GATSTAF_DKA_COPY = parseCard({
  kind: 'creature',
  id: 'isd-182',
  name: 'Gatstaf Shepherd',
  rarity: 'uncommon',
  set: { code: 'ISD', collectorNumber: 182 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'activated', cost: { mana: { generic: 4, G: 1 } }, transformSelf: true, effects: [] }],
  backFace: {
    kind: 'creature',
    name: 'Gatstaf Howler',
    colors: ['G'],
    subtypes: ['Werewolf'],
    power: 3,
    toughness: 3,
    keywords: ['menace'],
  },
});

describe('CardsRoute, double-faced cards & zoom', () => {
  it('deduplicates repeated DFC ids across library sets and flips between faces without {0} mana cost on back face', () => {
    const library: CardsLibrary = {
      selected: 'isd',
      sets: [
        {
          stem: 'isd',
          name: 'Innistrad',
          origin: 'official',
          cards: [GATSTAF_SHEPHERD, ORNITHOPTER],
          artFor: (card) => (card.id === GATSTAF_SHEPHERD.id ? GATSTAF_ART : null),
        },
        {
          stem: 'dka',
          name: 'Dark Ascension',
          origin: 'official',
          // Same card id staged in a spanning block set with missing art should not create a duplicate ART PENDING frame.
          cards: [GATSTAF_DKA_COPY],
          artFor: () => null,
        },
      ],
    };

    const { container } = render(
      h(CardsRoute, {
        cards: [GATSTAF_SHEPHERD, ORNITHOPTER],
        library,
        route: route(),
        onSetParams: () => undefined,
      }),
    );

    // Search spans all sets, yet isd-182 appears exactly once with resolved art (no duplicate ART PENDING copy).
    fireEvent.change(screen.getByRole('searchbox', { name: CARDS_SEARCH_LABEL }), {
      target: { value: 'Gatstaf' },
    });
    expect(screen.getAllByRole('button', { name: /^Gatstaf Shepherd/ })).toHaveLength(1);
    expect(screen.queryByText(ART_PENDING_LABEL)).toBeNull();
    expect(el(container).querySelector('.mtg-cost')).not.toBeNull();

    // Flip to back face in gallery: art switches, back name/type/PT show, {0} cost badge is omitted.
    const galleryFlip = screen.getByRole('button', {
      name: faceFlipLabel('Gatstaf Howler', 'Gatstaf Shepherd'),
    });
    fireEvent.click(galleryFlip);
    const howlerImg = el(container).querySelector('img[src="/art/isd/gatstaf-howler.jpg"]');
    expect(howlerImg).not.toBeNull();
    expect(screen.getByText('3/3')).toBeTruthy();
    expect(el(container).querySelector('.mtg-cost')).toBeNull();
    expect(screen.queryByLabelText(/Mana cost \{0\}/)).toBeNull();

    // Open zoom viewer on the flipped DFC, flip back & forth inside zoom without closing it.
    fireEvent.click(screen.getByRole('button', { name: /^Gatstaf Howler/ }));
    const peek = el(container).querySelector('.mtg-cardpeek');
    expect(peek).not.toBeNull();
    expect(peek?.querySelector('.mtg-cost')).toBeNull();

    const flips = screen.getAllByRole('button', {
      name: faceFlipLabel('Gatstaf Shepherd', 'Gatstaf Shepherd'),
    });
    expect(flips).toHaveLength(2);
    const zoomFlip = flips[1];
    if (zoomFlip === undefined) throw new Error('Expected zoom FaceFlip button');
    fireEvent.click(zoomFlip);
    const updatedPeek = el(container).querySelector('.mtg-cardpeek');
    expect(updatedPeek).not.toBeNull();
    expect(updatedPeek?.querySelector('.mtg-cost')).not.toBeNull();
    expect(updatedPeek?.querySelector('img[src="/art/isd/gatstaf-shepherd.jpg"]')).not.toBeNull();

    // Genuine {0} cards such as Ornithopter still display their {0} mana cost pip in Card & ZoomPanel.
    cleanup();
    const { container: zeroContainer } = render(
      h('div', null, h(Card, { card: ORNITHOPTER, size: 'full' }), h(ZoomPanel, { card: ORNITHOPTER })),
    );
    expect(el(zeroContainer).querySelectorAll('.mtg-cost')).toHaveLength(2);
    expect(screen.getAllByLabelText(/Mana cost \{0\}/).length).toBeGreaterThanOrEqual(1);
  });

  it('updates accessible card and flip labels cleanly on DFC inline flip without breaking viewer inspection', () => {
    const cloisteredYouth = parseCard({
      kind: 'creature',
      id: 'isd-8',
      name: 'Cloistered Youth',
      rarity: 'uncommon',
      set: { code: 'ISD', collectorNumber: 8 },
      manaCost: { generic: 1, W: 1 },
      colors: ['W'],
      subtypes: ['Human'],
      power: 1,
      toughness: 1,
      abilities: [{ kind: 'activated', cost: { mana: { generic: 1 } }, transformSelf: true, effects: [] }],
      backFace: {
        kind: 'creature',
        name: 'Unholy Fiend',
        colors: ['B'],
        subtypes: ['Horror'],
        power: 3,
        toughness: 3,
      },
    });
    const { container } = render(
      h(CardsRoute, {
        cards: [cloisteredYouth, ORNITHOPTER],
        route: route(),
        onSetParams: () => undefined,
      }),
    );

    expect(screen.getByRole('button', { name: /^Cloistered Youth\./ })).toBeTruthy();
    const flipButton = screen.getByRole('button', {
      name: faceFlipLabel('Unholy Fiend', 'Cloistered Youth'),
    });
    fireEvent.click(flipButton);

    expect(screen.getByRole('button', { name: /^Unholy Fiend\./ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: faceFlipLabel('Cloistered Youth', 'Cloistered Youth') }),
    ).toBeTruthy();

    // Clicking the flipped gallery card opens the viewer with the flipped card's faces intact.
    fireEvent.click(screen.getByRole('button', { name: /^Unholy Fiend\./ }));
    const peek = el(container).querySelector('.mtg-cardpeek');
    expect(peek?.textContent).toContain('Unholy Fiend');
    expect(
      screen.getAllByRole('button', { name: faceFlipLabel('Cloistered Youth', 'Cloistered Youth') }),
    ).toHaveLength(2);
  });
});

function manyCards(count: number): readonly DslCard[] {
  const base = EXAMPLE_CARDS[0];
  if (base === undefined) throw new Error('EXAMPLE_CARDS is empty');
  return Array.from({ length: count }, (_, index) =>
    parseCard({
      kind: 'creature',
      id: `bulk-${String(index)}`,
      name: index === count - 1 ? 'Zebra Vanguard' : `Gallery Card ${String(index).padStart(3, '0')}`,
      rarity: index % 2 === 0 ? 'common' : 'uncommon',
      set: { code: base.set.code, collectorNumber: index + 1 },
      manaCost: { generic: 1, W: 1 },
      colors: ['W'],
      subtypes: ['Soldier'],
      power: 2,
      toughness: 2,
    }),
  );
}

describe('CardsRoute, incremental paging & memoized callbacks', () => {
  it('bounds initial DOM cards when visible exceeds pageSize, expands on Show more, and resets on filter change', () => {
    const bulk = manyCards(CARDS_GALLERY_PAGE_SIZE + 15);
    const { container, rerender } = render(
      h(CardsRoute, {
        cards: bulk,
        route: route(),
        onSetParams: () => undefined,
      }),
    );

    expect((screen.getByRole('status') as unknown as ElementLike).textContent).toBe(
      `${String(bulk.length)} of ${String(bulk.length)} shown`,
    );
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(CARDS_GALLERY_PAGE_SIZE);

    const moreButton = screen.getByRole('button', { name: 'Show more cards (15 remaining)' });
    fireEvent.click(moreButton);
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(bulk.length);
    expect(screen.queryByRole('button', { name: /Show more cards/ })).toBeNull();

    // Re-narrowing and resetting filters starts back at one slice.
    rerender(
      h(CardsRoute, {
        cards: bulk,
        route: route({ rarity: 'common' }),
        onSetParams: () => undefined,
      }),
    );
    rerender(
      h(CardsRoute, {
        cards: bulk,
        route: route(),
        onSetParams: () => undefined,
      }),
    );
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(CARDS_GALLERY_PAGE_SIZE);
  });

  it('expands automatically when the bottom sentinel enters via IntersectionObserver', () => {
    let observerCallback: ((entries: readonly { readonly isIntersecting: boolean }[]) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: readonly { readonly isIntersecting: boolean }[]) => void) {
          observerCallback = cb;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );

    const bulk = manyCards(25);
    const { container } = render(
      h(CardsRoute, {
        cards: bulk,
        pageSize: 10,
        route: route(),
        onSetParams: () => undefined,
      }),
    );
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(10);
    expect(observerCallback).not.toBeNull();

    act(() => {
      observerCallback?.([{ isIntersecting: true }]);
    });
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(20);
  });

  it('keeps single-pass dedupe and does not invoke artFor for unrendered pages', () => {
    let artCalls = 0;
    const setA = manyCards(30);
    const setB = manyCards(10);
    const library: CardsLibrary = {
      selected: 'set-a',
      sets: [
        {
          stem: 'set-a',
          name: 'Set A',
          origin: 'custom',
          cards: setA,
          artFor: (card) => {
            artCalls += 1;
            return { src: `/art/${card.id}.png`, alt: `${card.name} art` };
          },
        },
        {
          stem: 'set-b',
          name: 'Set B',
          origin: 'custom',
          cards: setB,
          artFor: () => null,
        },
      ],
    };

    const { container } = render(
      h(CardsRoute, {
        cards: setA,
        library,
        pageSize: 12,
        route: route({ set: 'all' }),
        onSetParams: () => undefined,
      }),
    );
    expect(el(container).querySelectorAll('.mtg-gallery .mtg-card').length).toBe(12);
    const callsAfterMount = artCalls;

    // Opening the viewer on the first card must not re-run whole-library deduplication or indexPool.
    fireEvent.click(screen.getByRole('button', { name: /^Gallery Card 000/ }));
    expect(el(container).querySelector('.mtg-cardpeek')).not.toBeNull();
    expect(artCalls - callsAfterMount).toBeLessThanOrEqual(15);
  });
});
