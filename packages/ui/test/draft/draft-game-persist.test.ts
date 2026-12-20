// @vitest-environment jsdom
/**
 * Draft deck persistence, in-game Rematch/Return controls, and DFC back-face
 * art rendering in `ReadCard`.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { BASIC_LANDS, EXAMPLE_CARDS, isLand } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { DraftPick, HumanDraftProgress } from '@mtg/draft-export';
import { Card as CardView } from '../../src/card/Card';
import { CARD_CSS } from '../../src/styles/card';
import { MOBILE_CSS } from '../../src/styles/mobile';
import { DraftGame, draftBuildStorageKey } from '../../src/routes/draft/DraftGame';
import { ReadCard } from '../../src/routes/play/full-view';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const BASE_SPELLS = EXAMPLE_CARDS.filter((card) => !isLand(card));
const SET: readonly Card[] = [
  ...Array.from({ length: 90 }, (_, index) => {
    const base = BASE_SPELLS[index % BASE_SPELLS.length]!;
    return {
      ...base,
      id: `${base.id}-copy-${String(index)}`,
      name: `${base.name} #${String(index)}`,
    };
  }),
  ...BASIC_LANDS,
];

interface ElementLike {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): ElementLike | null;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
}

function makeSeat(
  index: number,
  cards: readonly Card[],
): { readonly seat: number; readonly picks: DraftPick[] } {
  return {
    seat: index,
    picks: cards.map((card, at) => ({
      round: 1 + Math.floor(at / 15),
      pickNumber: 1 + (at % 15),
      seat: index,
      card,
      packSize: 15 - (at % 15),
      openedBy: index,
    })),
  };
}

function makeDraft(seed: string): HumanDraftProgress {
  const spells = SET.filter((card) => card.kind !== 'land');
  return {
    seed,
    humanSeat: 0,
    picks: spells.slice(0, 45).map((card) => card.id),
    seats: [makeSeat(0, spells.slice(0, 45)), makeSeat(1, spells.slice(45, 90))],
    rounds: 3,
    directions: [],
    ratings: [],
    botPolicy: 'native-deck-conditioned/v1',
    nextPick: null,
    result: null,
  };
}

describe('draft deck persistence and in-game controls', () => {
  it('auto-saves draft deck edits and restores them when remounting the same draft', () => {
    const seed = 'lab/test/draft-persist';
    const draft = makeDraft(seed);
    const { container, unmount } = render(h(DraftGame, { draft, set: SET }));
    const root = container as unknown as ElementLike;
    const clearButton = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Clear');
    if (clearButton === undefined) throw new Error('expected Clear deck button');
    fireEvent.click(clearButton as unknown as Element);

    const savedRaw = localStorage.getItem(draftBuildStorageKey(seed));
    expect(savedRaw).not.toBeNull();
    const parsed = JSON.parse(savedRaw ?? '{}') as { readonly chosen?: readonly number[] };
    expect(parsed.chosen).toEqual([]);

    unmount();
    const remounted = render(h(DraftGame, { draft, set: SET }));
    const remountRoot = remounted.container as unknown as ElementLike;
    const deckPane = remountRoot.querySelector('.mtg-deck__pane[data-pane="deck"] .mtg-deck__pane-note');
    expect(deckPane?.textContent).toContain('0 of 40 cards');
  });

  it('offers both Rematch and Back to draft deckbuilding in game utilities once playing', () => {
    const draft = makeDraft('lab/test/draft-rematch');
    const { container } = render(h(DraftGame, { draft, set: SET }));
    const root = container as unknown as ElementLike;
    const playButton = Array.from(root.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Play drafted deck'),
    );
    if (playButton === undefined) throw new Error('expected Play drafted deck button');
    fireEvent.click(playButton as unknown as Element);
    const buttons = Array.from((container as unknown as ElementLike).querySelectorAll('button')).map(
      (b) => b.textContent,
    );
    expect(buttons).toContain('Rematch');
    expect(buttons).toContain('Back to draft deckbuilding');
  });

  it('renders DFC backArt when flipping to the back face in ReadCard', () => {
    const dfc = parseCard({
      id: 'isd-182',
      name: 'Gatstaf Shepherd',
      rarity: 'uncommon',
      set: { code: 'ISD', collectorNumber: 182 },
      kind: 'creature',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      supertypes: [],
      subtypes: ['Human', 'Werewolf'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      abilities: [
        { kind: 'activated', cost: { mana: { generic: 4, G: 1 } }, transformSelf: true, effects: [] },
      ],
      backFace: {
        kind: 'creature',
        name: 'Gatstaf Howler',
        colors: ['G'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 3,
        toughness: 3,
        keywords: ['menace'],
        effects: [],
        abilities: [],
      },
    });
    const { container } = render(
      h(ReadCard, {
        inspected: {
          key: 'isd-182',
          card: dfc,
          art: {
            src: 'sets/dka/art/front.jpg',
            alt: 'Gatstaf Shepherd front',
            origin: 'official',
            backArt: {
              src: 'sets/dka/art/back.jpg',
              alt: 'Gatstaf Howler back',
              origin: 'official',
            },
          },
        },
      }),
    );
    const root = container as unknown as ElementLike;
    expect(root.querySelector('img')?.getAttribute('src')).toBe('sets/dka/art/front.jpg');
    const flipButton = Array.from(root.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Gatstaf Howler'),
    );
    if (flipButton === undefined) throw new Error('expected face flip button for Gatstaf Howler');
    fireEvent.click(flipButton as unknown as Element);
    expect(root.querySelector('img')?.getAttribute('src')).toBe('sets/dka/art/back.jpg');
  });

  it('renders a compact .mtg-card__dfc badge on double-faced cards with mobile title sizing rules', () => {
    const dfc = parseCard({
      id: 'dfc-badge-test',
      name: 'Gatstaf Shepherd',
      rarity: 'uncommon',
      set: { code: 'ISD', collectorNumber: 182 },
      kind: 'creature',
      manaCost: { G: 1, generic: 1 },
      colors: ['G'],
      supertypes: [],
      subtypes: ['Human', 'Werewolf'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      abilities: [
        { kind: 'activated', cost: { mana: { generic: 4, G: 1 } }, transformSelf: true, effects: [] },
      ],
      backFace: {
        kind: 'creature',
        name: 'Gatstaf Howler',
        colors: ['G'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 3,
        toughness: 3,
        keywords: ['menace'],
        effects: [],
        abilities: [],
      },
    });
    const { container } = render(h(CardView, { card: dfc, size: 'board' }));
    const root = container as unknown as ElementLike;
    const badge = root.querySelector('.mtg-card__dfc');
    expect(badge?.textContent).toBe('⇄');
    expect(CARD_CSS).toContain('.mtg-card__dfc');
    expect(MOBILE_CSS).toContain(".mtg-card[data-phone-face='hand'] .mtg-card__dfc");
    expect(MOBILE_CSS).toContain(".mtg-board[data-ask='shut'] .mtg-undo[data-armed='true']");
    expect(MOBILE_CSS).toContain(".mtg-board[data-ask='shut'] .mtg-priority__mana");
  });
});
