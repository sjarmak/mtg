// @vitest-environment jsdom
/**
 * Split, Aftermath, Room, and Adventure art persistence & framing in `ReadCard`,
 * transforming DFC `backArt` resolution in `dslPresentation` / `boardPosition`,
 * and full-view `Close` clearance CSS rules.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BASIC_LANDS, mana, parseCard } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import { Card } from '../../src/card/Card';
import { ART_PENDING_LABEL } from '../../src/card/ArtSlot';
import type { CardArt } from '../../src/card/ArtSlot';
import { dslPresentation } from '../../src/routes/draft/DraftPack';
import { ReadCard } from '../../src/routes/play/full-view';
import { findInspected } from '../../src/routes/play/inspect';
import { boardPosition } from '../../src/routes/play/position';
import { FULLVIEW_CSS } from '../../src/styles/board/fullview';
import { CARD_CSS } from '../../src/styles/card';
import { MOBILE_CSS } from '../../src/styles/mobile';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';

afterEach(cleanup);

interface DomElement {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): DomElement | null;
}

function asDom(container: unknown): DomElement {
  return container as DomElement;
}

const DRIVEN_DESPAIR = parseCard({
  kind: 'sorcery',
  id: 'hou-157',
  name: 'Driven // Despair',
  rarity: 'rare',
  set: { code: 'HOU', collectorNumber: 157 },
  manaCost: mana({ generic: 2, B: 1, G: 1 }),
  colors: ['B', 'G'],
  splitSpell: {
    aftermath: true,
    faces: [
      {
        kind: 'sorcery',
        name: 'Driven',
        manaCost: mana({ generic: 1, G: 1 }),
        colors: ['G'],
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'sorcery',
        name: 'Despair',
        manaCost: mana({ generic: 1, B: 1 }),
        colors: ['B'],
        effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetOpponent' } }],
      },
    ],
  },
});

const FIRE_ICE = parseCard({
  kind: 'instant',
  id: 'apc-128',
  name: 'Spark // Surge',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 10 },
  manaCost: mana({ generic: 2, R: 1, U: 1 }),
  colors: ['R', 'U'],
  splitSpell: {
    fuse: true,
    faces: [
      {
        kind: 'instant',
        name: 'Spark',
        manaCost: mana({ generic: 1, R: 1 }),
        colors: ['R'],
        effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      },
      {
        kind: 'instant',
        name: 'Surge',
        manaCost: mana({ generic: 1, U: 1 }),
        colors: ['U'],
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  },
});

const ROOM_CARD = parseCard({
  kind: 'enchantment',
  id: 'dsk-room-1',
  name: 'Sunlit Study // Moonlit Parlor',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 12 },
  manaCost: mana({ generic: 3, W: 1, U: 1 }),
  colors: ['W', 'U'],
  subtypes: ['Room'],
  splitRoom: {
    faces: [
      {
        kind: 'enchantment',
        name: 'Sunlit Study',
        manaCost: mana({ generic: 1, W: 1 }),
        colors: ['W'],
        subtypes: ['Room'],
        abilities: [],
      },
      {
        kind: 'enchantment',
        name: 'Moonlit Parlor',
        manaCost: mana({ generic: 2, U: 1 }),
        colors: ['U'],
        subtypes: ['Room'],
        abilities: [],
      },
    ],
  },
});

const ADVENTURE_CARD = parseCard({
  kind: 'creature',
  id: 'eld-adv-1',
  name: 'Giant Crusher',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 14 },
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Giant'],
  power: 4,
  toughness: 3,
  adventure: {
    kind: 'instant',
    name: 'Stomp',
    manaCost: mana({ generic: 1, R: 1 }),
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
  },
});

const GATSTAF_SHEPHERD = parseCard({
  kind: 'creature',
  id: 'isd-182',
  name: 'Gatstaf Shepherd',
  rarity: 'uncommon',
  set: { code: 'ISD', collectorNumber: 182 },
  manaCost: mana({ generic: 1, G: 1 }),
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

describe('Split, Aftermath, Room, Adventure, and DFC art in ReadCard and DraftPack', () => {
  it('keeps front art with distinct left/right framing on Driven // Despair halves without ART PENDING', () => {
    const art: CardArt = {
      src: 'https://cards.scryfall.io/art_crop/front/7/7/7713ba59.jpg',
      alt: 'Driven // Despair illustration',
      origin: 'official',
    };
    const { container } = render(h(ReadCard, { inspected: { key: 'hou-157', card: DRIVEN_DESPAIR, art } }));
    const root = asDom(container);

    // Face 0: Driven // Despair combined
    expect(root.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('aftermath-combined');
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(art.src);
    expect(screen.queryByText(ART_PENDING_LABEL)).toBeNull();

    // Face 1: Driven (left aftermath half)
    fireEvent.click(screen.getByRole('button', { name: 'Show Driven face of Driven // Despair' }));
    expect(root.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('aftermath-left');
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(art.src);
    expect(screen.queryByText(ART_PENDING_LABEL)).toBeNull();

    // Face 2: Despair (right aftermath half)
    fireEvent.click(screen.getByRole('button', { name: 'Show Despair face of Driven // Despair' }));
    expect(root.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('aftermath-right');
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(art.src);
    expect(screen.queryByText(ART_PENDING_LABEL)).toBeNull();
  });

  it('frames regular split, room, and adventure subfaces with non-null front art and leaves normal cards unchanged', () => {
    const splitArt: CardArt = { src: '/art/spark-surge.jpg', alt: 'Spark // Surge illustration' };
    const { container: splitContainer } = render(
      h(ReadCard, { inspected: { key: 'split', card: FIRE_ICE, art: splitArt } }),
    );
    const splitRoot = asDom(splitContainer);
    expect(splitRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-combined');
    fireEvent.click(screen.getByRole('button', { name: 'Show Spark face of Spark // Surge' }));
    expect(splitRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-left');
    expect(splitRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(splitArt.src);
    fireEvent.click(screen.getByRole('button', { name: 'Show Surge face of Spark // Surge' }));
    expect(splitRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-right');
    expect(splitRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(splitArt.src);

    cleanup();
    const roomArt: CardArt = { src: '/art/room.jpg', alt: 'Room illustration' };
    const { container: roomContainer } = render(
      h(ReadCard, { inspected: { key: 'room', card: ROOM_CARD, art: roomArt } }),
    );
    const roomRoot = asDom(roomContainer);
    expect(roomRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-combined');
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Sunlit Study face of Sunlit Study // Moonlit Parlor' }),
    );
    expect(roomRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-left');
    expect(roomRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(roomArt.src);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Moonlit Parlor face of Sunlit Study // Moonlit Parlor' }),
    );
    expect(roomRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe('split-right');
    expect(roomRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(roomArt.src);

    cleanup();
    const advArt: CardArt = { src: '/art/giant.jpg', alt: 'Giant Crusher illustration' };
    const { container: advContainer } = render(
      h(ReadCard, { inspected: { key: 'adv', card: ADVENTURE_CARD, art: advArt } }),
    );
    const advRoot = asDom(advContainer);
    expect(advRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show Stomp face of Giant Crusher' }));
    expect(advRoot.querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBeNull();
    expect(advRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(advArt.src);
    expect(screen.queryByText(ART_PENDING_LABEL)).toBeNull();

    cleanup();
    const basic = BASIC_LANDS[0]!;
    const { container: basicContainer } = render(
      h(Card, { card: basic, art: { src: '/art/plains.jpg', alt: 'Plains' } }),
    );
    expect(asDom(basicContainer).querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBeNull();

    expect(CARD_CSS).toContain("data-art-crop='aftermath-left'");
    expect(CARD_CSS).toContain("data-art-crop='aftermath-right'");
    expect(CARD_CSS).toContain("data-art-crop='split-combined'");
    expect(CARD_CSS).toContain("data-art-crop='aftermath-combined'");
    expect(CARD_CSS).not.toContain('object-fit: contain');
  });

  it('applies clean split/aftermath front-half art framing on direct Card tiles while leaving single-faced and DFC cards untouched', () => {
    const appealAuthority = parseCard({
      kind: 'sorcery',
      id: 'hou-152',
      name: 'Appeal // Authority',
      rarity: 'uncommon',
      set: { code: 'HOU', collectorNumber: 152 },
      manaCost: mana({ generic: 1, W: 1, G: 1 }),
      colors: ['W', 'G'],
      splitSpell: {
        aftermath: true,
        faces: [
          {
            kind: 'sorcery',
            name: 'Appeal',
            manaCost: mana({ G: 1 }),
            colors: ['G'],
            effects: [
              { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
            ],
          },
          {
            kind: 'sorcery',
            name: 'Authority',
            manaCost: mana({ generic: 1, W: 1 }),
            colors: ['W'],
            effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
          },
        ],
      },
    });

    const { container: aftermathContainer } = render(
      h(Card, {
        card: appealAuthority,
        art: { src: '/art/appeal-authority.jpg', alt: 'Appeal // Authority' },
      }),
    );
    expect(asDom(aftermathContainer).querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe(
      'aftermath-combined',
    );
    cleanup();

    const { container: splitContainer } = render(
      h(Card, { card: FIRE_ICE, art: { src: '/art/spark-surge.jpg', alt: 'Spark // Surge' } }),
    );
    expect(asDom(splitContainer).querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBe(
      'split-combined',
    );
    cleanup();

    const { container: dfcContainer } = render(
      h(Card, { card: GATSTAF_SHEPHERD, art: { src: '/art/gatstaf.jpg', alt: 'Gatstaf Shepherd' } }),
    );
    expect(asDom(dfcContainer).querySelector('.mtg-card')?.getAttribute('data-art-crop')).toBeNull();
  });

  it('folds DFC artFor(card, 1) into art.backArt in dslPresentation.inspectableOf and boardPosition', () => {
    const faceResolver = (card: typeof GATSTAF_SHEPHERD, copy = 0): CardArt | null => {
      if (card.id === GATSTAF_SHEPHERD.id) {
        return copy === 1
          ? { src: '/art/isd/gatstaf-howler.jpg', alt: 'Gatstaf Howler back face' }
          : { src: '/art/isd/gatstaf-shepherd.jpg', alt: 'Gatstaf Shepherd front face' };
      }
      return copy === 1
        ? { src: '/art/forest-2.jpg', alt: 'Forest 2' }
        : { src: '/art/forest-1.jpg', alt: 'Forest 1' };
    };

    const presentation = dslPresentation(faceResolver, undefined);
    const inspected = presentation.inspectableOf?.(GATSTAF_SHEPHERD);
    expect(inspected?.art).toEqual({
      src: '/art/isd/gatstaf-shepherd.jpg',
      alt: 'Gatstaf Shepherd front face',
      backArt: { src: '/art/isd/gatstaf-howler.jpg', alt: 'Gatstaf Howler back face' },
    });

    // Basic lands should not have copy 1 folded into backArt.
    const forest = BASIC_LANDS[4]!;
    expect(presentation.inspectableOf?.(forest).art).toEqual({
      src: '/art/forest-1.jpg',
      alt: 'Forest 1',
    });

    // ReadCard flips cleanly to Gatstaf Howler using the folded backArt.
    if (inspected === undefined) throw new Error('expected inspected card');
    const { container } = render(h(ReadCard, { inspected }));
    const root = asDom(container);
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(
      '/art/isd/gatstaf-shepherd.jpg',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show Gatstaf Howler face of Gatstaf Shepherd' }));
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe('/art/isd/gatstaf-howler.jpg');

    // Play boardPosition also preserves DFC backArt cleanly.
    const game = scenario({
      battlefield: [{ card: GATSTAF_SHEPHERD, controller: 0 }],
    });
    const board = boardPosition(game.state, 0, ['You', 'Bot'], faceResolver);
    const perm = board.you.battlefield.permanents[0];
    if (perm === undefined) throw new Error('expected Gatstaf Shepherd on battlefield');
    const boardInspected = findInspected(board, perm.key);
    expect(boardInspected?.art?.backArt?.src).toBe('/art/isd/gatstaf-howler.jpg');
  });

  it('keeps FullCardView Close button clear of the top-right card corner on portrait phones', () => {
    expect(FULLVIEW_CSS).toContain('.mtg-fullview:has(.mtg-fullview__close)');
    expect(FULLVIEW_CSS).toContain(`${String(TOUCH_TARGET_PX)}px + var(--mtg-space-2)`);
    expect(FULLVIEW_CSS).toContain('.mtg-fullview__close');
    expect(MOBILE_CSS).toContain('.mtg-fullview__close { position: absolute; z-index: 2;');
  });

  it('keeps landscape FullCardView and hand scrub bounded inside safe-area insets with P/T clear of the trim', () => {
    expect(FULLVIEW_CSS).toContain('place-items: safe center;');
    expect(FULLVIEW_CSS).toContain('inset-block-end: max(4px, var(--pad));');
    expect(FULLVIEW_CSS).toContain('@media (max-height: 34rem) and (min-width: 34rem)');
    expect(FULLVIEW_CSS).toContain('100dvh - max(var(--mtg-space-2), env(safe-area-inset-top, 0px))');
    expect(FULLVIEW_CSS).toContain('100dvh - env(safe-area-inset-top, 0px) -');
    expect(MOBILE_CSS).toContain('100dvh - 2 * var(--mtg-space-4) - env(safe-area-inset-top, 0px) -');
  });
});
