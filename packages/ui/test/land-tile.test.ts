/**
 * The mana base's tile, and the two things the playtester asked of it on 2026-08-14:
 * "I want the lands to show up a bit bigger too so it's obvious they're lands".
 *
 * The size half is geometry and cannot be asserted here — jsdom lays nothing
 * out, so `../tools/board-crowding.ts` and `../tools/card-uniformity.ts` are
 * where the tile's 85.2 x 56 and the spell face it did not cost were read in
 * chrome-headless-shell 151, and `../src/styles/board/lands.ts` carries the
 * walk. What is checkable without a browser is the other half: *what* the tile
 * draws to say it is a land, and where that drawing comes from.
 *
 * The answer is the mana symbol, over the picture, from `../src/card/symbols.ts`
 * — the same registry the rules box, the title bar's cost pips, the floating
 * mana pool and the deck tile all read. A second drawing of a mana symbol is the
 * defect `mtg-bc2.45.5` closed one surface over and the one this file exists to
 * stop from reappearing on a third.
 */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, EXAMPLE_CARDS, isLand } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import { Card } from '../src/card/Card';
import type { CardSize } from '../src/card/Card';
import { ART_REGIONS } from '../src/card/anatomy';
import { BASIC_LAND_PRINTINGS } from '../src/card/basic-land-printings';
import { printedCardArt, printedDisplayCard } from '../src/card/printed-card-art';
import { SCRYFALL_SYMBOL_BASE } from '../src/card/symbols';
import { uiStyleSheet } from '../src/styles/index';

const SHEET = uiStyleSheet();

function tile(card: DslCard, size: CardSize = 'art'): string {
  return renderToStaticMarkup(h(Card, { card, size }));
}

/** The one basic every assertion below is written about. */
function island(): DslCard {
  const found = BASIC_LANDS.find((land) => isLand(land) && land.basicLandType === 'Island');
  if (found === undefined) throw new Error('no Island among the basics');
  return found;
}

function creature(): DslCard {
  const card = EXAMPLE_CARDS.find((candidate) => candidate.kind === 'creature');
  if (card === undefined) throw new Error('the example set prints no creature');
  return card;
}

describe('a land in play says which mana it makes', () => {
  it('draws one symbol for every color the land produces, and names it as printed', () => {
    for (const land of BASIC_LANDS) {
      if (!isLand(land)) throw new Error(`${land.id} is among the basics and is not a land`);
      const markup = tile(land);
      expect(land.producesMana.length, `${land.id} produces nothing`).toBe(1);
      for (const color of land.producesMana) {
        // `data-symbol` is the token as printed, which is what both faces are
        // checked on elsewhere and what says this came through the registry
        // rather than out of a second drawing keyed some other way.
        expect(markup, `${land.id} draws no {${color}}`).toContain(`data-symbol="{${color}}"`);
      }
      const drawn = [...markup.matchAll(/data-symbol="\{[WUBRG]\}"/g)];
      expect(drawn.length, `${land.id} draws ${String(drawn.length)} symbols for one color`).toBe(1);
    }
  });

  it('draws the matching symbol for every printed basic land used by an observed match', () => {
    const expected = new Map([
      ['Plains', 'W'],
      ['Island', 'U'],
      ['Swamp', 'B'],
      ['Mountain', 'R'],
      ['Forest', 'G'],
    ]);

    for (const printing of BASIC_LAND_PRINTINGS) {
      const object = {
        oid: `land-${printing.name.toLocaleLowerCase()}`,
        name: printing.name,
        // Forge's runtime projection deliberately carries only the coarse
        // permanent type here; the pinned printing still owns the subtype
        // needed to tell one basic land from another at a glance.
        typeLine: 'Land',
        power: null,
        toughness: null,
      };
      const markup = renderToStaticMarkup(
        h(Card, {
          card: printedDisplayCard(printing, object),
          art: printedCardArt(printing, object),
          size: 'art',
        }),
      );
      const color = expected.get(printing.name);
      if (color === undefined) throw new Error(`no expected mana color for ${printing.name}`);
      expect(markup, `${printing.name} draws no {${color}}`).toContain(`data-symbol="{${color}}"`);
      expect(markup.match(/data-symbol="\{[WUBRG]\}"/g)).toHaveLength(1);
    }
  });

  it('shows each basic-land type on a printed typed dual even when Forge reports only Land', () => {
    const plains = BASIC_LAND_PRINTINGS[0];
    if (plains === undefined) throw new Error('the pinned basic-land printings are empty');
    const plateau = {
      ...plains,
      name: 'Plateau',
      typeLine: 'Land — Mountain Plains',
      faces: [{ ...plains.faces[0]!, name: 'Plateau', typeLine: 'Land — Mountain Plains' }],
    };
    const markup = renderToStaticMarkup(
      h(Card, {
        card: printedDisplayCard(plateau, {
          oid: 'land-plateau',
          name: 'Plateau',
          typeLine: 'Land',
          power: null,
          toughness: null,
        }),
        size: 'art',
      }),
    );

    expect(markup).toContain('data-symbol="{R}"');
    expect(markup).toContain('data-symbol="{W}"');
    expect(markup.match(/data-symbol="\{[WUBRG]\}"/g)).toHaveLength(2);
  });

  it('shows exact structured outputs on a printed dual with no basic-land subtype', () => {
    const island = BASIC_LAND_PRINTINGS[1];
    if (island === undefined) throw new Error('the pinned basic-land printings are empty');
    const harbor = {
      ...island,
      name: 'Hinterland Harbor',
      typeLine: 'Land',
      producedMana: ['U', 'G'] as const,
      faces: [{ ...island.faces[0]!, name: 'Hinterland Harbor', typeLine: 'Land' }],
    };
    const markup = renderToStaticMarkup(
      h(Card, {
        card: printedDisplayCard(harbor, {
          oid: 'land-hinterland-harbor',
          name: 'Hinterland Harbor',
          typeLine: 'Land',
          power: null,
          toughness: null,
        }),
        size: 'art',
      }),
    );

    expect(markup).toContain('data-symbol="{U}"');
    expect(markup).toContain('data-symbol="{G}"');
    expect(markup.match(/data-symbol="\{[WUBRG]\}"/g)).toHaveLength(2);
    expect(markup).toContain('Produces blue or green mana.');
  });

  it('takes the artwork from the one registry rather than drawing a second one', () => {
    // The `scryfall` set is asked for by name because it is the one whose answer
    // is a *reference* — an href this tree does not hold — so a tile that
    // produced the same picture without going through `symbolArt` could not
    // produce this string. The lab's own drawings are checked from the other
    // end below, since that is what a launcher with no network paints with.
    const referenced = renderToStaticMarkup(h(Card, { card: island(), size: 'art', symbols: 'scryfall' }));
    expect(referenced).toContain(`${SCRYFALL_SYMBOL_BASE}U.svg`);
    const drawn = renderToStaticMarkup(h(Card, { card: island(), size: 'art', symbols: 'original' }));
    expect(drawn, 'the drawn set paints no disc identity').toContain('data-glyph="u"');
  });

  it('is drawn over the picture rather than laid out under it, so the tile is still all art', () => {
    // Positioned, inside the window, and out of the accessible tree. Inside is
    // the load-bearing part and it is the same guard `.mtg-card__corner` has:
    // the window is `overflow: hidden`, so a badge pinned to its corner is
    // clipped by the picture instead of escaping onto whatever is below it.
    const markup = tile(island());
    const windowAt = markup.indexOf('class="mtg-art"');
    const manaAt = markup.indexOf('mtg-card__mana');
    expect(windowAt, 'the tile draws no art window').toBeGreaterThanOrEqual(0);
    expect(manaAt, 'the symbol is not inside the window').toBeGreaterThan(windowAt);
    expect(markup).toMatch(/class="mtg-card__mana" aria-hidden="true"/);
    const rule = /\.mtg-card__mana \{([^}]*)\}/.exec(SHEET)?.[1] ?? '';
    expect(rule, 'the symbol is laid out and takes the tile height').toContain('position: absolute');
    expect(rule, 'the symbol is not sized against the tile').toMatch(/font-size: clamp\(.*cqw/);
    expect(rule, 'the symbol is not pinned to the top edge').toContain('inset-block-start: 3px');
    expect(rule, 'the symbol is not pinned to the right edge').toContain('inset-inline-end: 3px');
    expect(rule, 'the symbol remains in the old lower-left corner').not.toContain('inset-block-end');
    expect(rule, 'the symbol remains in the old lower-left corner').not.toContain('inset-inline-start');

    // And the region list is unchanged by it, which is the point of an overlay:
    // a tile is still nothing but a picture, and the region list says so.
    expect([...ART_REGIONS]).toEqual(['art', 'title']);
  });

  it('identifies a board land without adding a mana overlay to full land faces or to creatures', () => {
    const board = tile(island(), 'board');
    expect(board).toMatch(/class="mtg-card__mana" aria-hidden="true"><abbr\b[^>]*data-symbol="\{U\}"/);
    expect(board).toContain('aria-label="Island. Basic Land — Island. Produces blue mana."');
    expect(board).toContain('data-region="title"');
    expect(board).toContain('data-region="type"');
    expect(tile(island(), 'full')).not.toContain('mtg-card__mana');
    for (const size of ['art', 'board', 'full'] as const) {
      expect(tile(creature(), size), `a ${size} creature drew a land pip`).not.toContain('mtg-card__mana');
    }
  });
});

/**
 * The other region that left the column on 2026-08-14, and the reason it did.
 *
 * The playtester: "its art is all smushed". The board face's foot row carried the
 * P/T and cost about 15px of a 115.4px face at 1280x800 with the picture paying
 * for it, so the badge moved out of flow into the card's own corner — where the
 * full face has drawn it since it dropped its own footer, and where a printed
 * card has drawn it since 1993.
 */
describe('a board face draws its power and toughness out of the column', () => {
  it('puts the badge in the corner and draws no foot row for an ordinary creature', () => {
    const markup = tile(creature(), 'board');
    expect(markup, 'the badge is missing entirely').toContain('mtg-card__pt');
    expect(markup, 'the badge is in the corner sibling').toContain('class="mtg-card__stats"');
    expect(markup, 'the face still spends a row on the foot').not.toContain('data-region="footer"');
  });

  it('still lays the row out when a caller has a footnote for it', () => {
    // `Battlefield` passes one for an attached permanent, and that is the whole
    // remaining occupant of the region. Dropping the row unconditionally would
    // take `Equipping <name>` off the board with it.
    const markup = renderToStaticMarkup(
      h(Card, { card: creature(), size: 'board', footnote: 'Equipping a thing' }),
    );
    expect(markup).toContain('data-region="footer"');
    expect(markup).toContain('Equipping a thing');
  });

  it('leaves the compact face its foot, because that face has no picture to protect', () => {
    const markup = tile(creature(), 'compact');
    expect(markup).toContain('data-region="footer"');
    expect(markup, 'the compact face grew a corner badge').not.toContain('class="mtg-card__stats"');
  });
});
