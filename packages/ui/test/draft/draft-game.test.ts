// @vitest-environment jsdom
/**
 * Post-draft deckbuilder parity with Sealed (`DraftGame`, `SupremeDraftGame`,
 * and `SealedBuilder`).
 *
 * Verifies:
 * 1. Unsplit 42-card drafts (both with an all-deck `writePickSplit` record and
 *    with no split record) open on a legal suggested 40-card `Your deck` and
 *    remaining cards in `Sideboard` — matching `SealedGame`.
 * 2. Explicit in-draft splits (`1 <= sideboard < pool`) and persisted
 *    `draftBuildStorageKey` edits are still honored.
 * 3. `DraftGame`, `SupremeDraftGame`, and `SealedGame` share `Your deck` and
 *    `Sideboard` tabs/headings, render `Review picks` inline inside
 *    `.mtg-builder__bar` instead of stacking a separate top `banner`, and
 *    default `backLabel` by `source`.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { isLand, parseCard } from '@mtg/dsl';
import type { DraftPick, HumanDraftProgress, SupremeDraftProgress } from '@mtg/draft-export';
import {
  DraftGame,
  SupremeDraftGame,
  draftBuildStorageKey,
  kernelSplitKey,
} from '../../src/routes/draft/DraftGame';
import { REVIEW_PICKS_LABEL } from '../../src/routes/draft/DraftReview';
import { writePickSplit } from '../../src/routes/draft/pick-split';
import { DECK_LABEL, SEALED_POOL_LABEL, SealedBuilder } from '../../src/routes/play/SealedBuilder';
import { SealedGame } from '../../src/routes/play/SealedGame';
import { deckFor, openSealed } from '../../src/routes/play/sealed';

afterEach(() => {
  cleanup();
  localStorage.clear();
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

const SET: readonly Card[] = (
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { readonly cards: readonly unknown[] }
).cards.map((card) => parseCard(card));

const SPELLS = SET.filter((card) => !isLand(card));

interface ElementLike {
  readonly textContent: string | null;
  readonly getAttribute: (name: string) => string | null;
  readonly hasAttribute: (name: string) => boolean;
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly querySelectorAll: (selector: string) => ArrayLike<ElementLike>;
}

function asElement(value: unknown): ElementLike {
  return value as ElementLike;
}

function makeSeat(
  index: number,
  cards: readonly Card[],
  withOffered: boolean,
): { readonly seat: number; readonly picks: DraftPick[] } {
  return {
    seat: index,
    picks: cards.map((card, at) => ({
      round: 1 + Math.floor(at / 14),
      pickNumber: 1 + (at % 14),
      seat: index,
      card,
      packSize: 14 - (at % 14),
      openedBy: index,
      ...(withOffered ? { offered: [card, SPELLS[(at + 1) % SPELLS.length]!] } : {}),
    })),
  };
}

function makeDraft(seed: string, poolSize = 42, withOffered = false): HumanDraftProgress {
  const pool = SPELLS.slice(0, poolSize);
  const botPool = SPELLS.slice(poolSize, poolSize * 2);
  return {
    seed,
    humanSeat: 0,
    picks: pool.map((card) => card.id),
    seats: [makeSeat(0, pool, withOffered), makeSeat(1, botPool, false)],
    rounds: 3,
    directions: [],
    ratings: [],
    botPolicy: 'native-deck-conditioned/v1',
    nextPick: null,
    result: null,
  };
}

function makeSupreme(seed: string, poolSize = 42, withOffered = false): SupremeDraftProgress {
  const pool = SPELLS.slice(0, poolSize);
  return {
    seed,
    totalPacks: 18,
    picksPerPack: 2,
    totalPicks: 36,
    picks: pool.map((card) => card.id),
    picked: pool.map((card, at) => ({
      round: 1 + Math.floor(at / 2),
      pickNumber: 1 + (at % 2),
      seat: 0,
      card,
      packSize: 15 - (at % 2),
      openedBy: 0,
      ...(withOffered ? { offered: [card, SPELLS[(at + 1) % SPELLS.length]!] } : {}),
    })),
    pool,
    ratings: [],
    nextPick: null,
    complete: true,
  };
}

function readDeckNote(container: unknown): string {
  const note = asElement(container).querySelector('[data-pane="deck"] .mtg-deck__pane-note');
  if (note === null) throw new Error('missing deck pane note');
  return note.textContent ?? '';
}

function readPoolNote(container: unknown): string {
  const note = asElement(container).querySelector('[data-pane="pool"] .mtg-deck__pane-note');
  if (note === null) throw new Error('missing pool pane note');
  return note.textContent ?? '';
}

describe('post-draft initial build parity with Sealed', () => {
  it('opens an unsplit 42-card draft with a legal 40-card suggested deck and remaining Sideboard cards', () => {
    const seed = 'lab/test/unsplit-42-draft';
    const draft = makeDraft(seed, 42);
    // Simulate drafting all 42 cards with default destination ('deck'), which leaves sideboard empty.
    writePickSplit(kernelSplitKey(seed), []);

    const { container } = render(h(DraftGame, { draft, set: SET }));
    expect(readDeckNote(container)).toMatch(/^40 of 40 cards · /);
    expect(readPoolNote(container)).toMatch(/^Pool 42 · Sideboard [1-9]\d*/);
    const play = asElement(screen.getByRole('button', { name: 'Play drafted deck' }));
    expect(play.hasAttribute('disabled')).toBe(false);
  });

  it('opens an unsplit 42-card Supreme Draft with a legal 40-card suggested deck and Sideboard cards', () => {
    const seed = 'lab/test/unsplit-42-supreme';
    const supreme = makeSupreme(seed, 42);
    writePickSplit(kernelSplitKey(seed), []);

    const { container } = render(h(SupremeDraftGame, { supreme, set: SET }));
    expect(readDeckNote(container)).toMatch(/^40 of 40 cards · /);
    expect(readPoolNote(container)).toMatch(/^Pool 42 · Sideboard [1-9]\d*/);
    const play = asElement(screen.getByRole('button', { name: 'Play drafted deck' }));
    expect(play.hasAttribute('disabled')).toBe(false);
  });

  it('honors explicit in-draft sideboard splits on both DraftGame and SupremeDraftGame', () => {
    const draftSeed = 'lab/test/explicit-split-draft';
    const draft = makeDraft(draftSeed, 42);
    const draftPool = draft.seats[0]!.picks.map((pick) => pick.card);
    writePickSplit(kernelSplitKey(draftSeed), [
      { at: 0, key: draftPool[0]!.id },
      { at: 1, key: draftPool[1]!.id },
    ]);

    const first = render(h(DraftGame, { draft, set: SET }));
    expect(readPoolNote(first.container)).toMatch(/^Pool 42 · Sideboard 2(?:\b| ·)/);
    cleanup();

    const supremeSeed = 'lab/test/explicit-split-supreme';
    const supreme = makeSupreme(supremeSeed, 42);
    writePickSplit(kernelSplitKey(supremeSeed), [{ at: 0, key: supreme.pool[0]!.id }]);

    const second = render(h(SupremeDraftGame, { supreme, set: SET }));
    expect(readPoolNote(second.container)).toMatch(/^Pool 42 · Sideboard 1(?:\b| ·)/);
  });

  it('preserves persisted post-draft edits over any in-draft split or suggestion', () => {
    const seed = 'lab/test/persisted-draft-build';
    const draft = makeDraft(seed, 42);
    const pool = draft.seats[0]!.picks.map((pick) => pick.card);
    writePickSplit(kernelSplitKey(seed), [{ at: 0, key: pool[0]!.id }]);
    localStorage.setItem(
      draftBuildStorageKey(seed),
      JSON.stringify({
        version: 1,
        poolIds: pool.map((card) => card.id),
        chosen: [0, 1, 2],
        basics: { W: 2, U: 0, B: 0, R: 0, G: 0 },
      }),
    );

    const { container } = render(h(DraftGame, { draft, set: SET }));
    expect(readDeckNote(container)).toMatch(/^5 of 40 cards · /);
    expect(readPoolNote(container)).toMatch(/^Pool 42 · Sideboard 39(?:\b| ·)/);
  });
});

describe('Draft and Sealed builder chrome and labels parity', () => {
  it('standardizes Your deck and Sideboard tabs/headings and inlines Review picks inside .mtg-builder__bar', () => {
    expect(SEALED_POOL_LABEL).toBe('Sideboard');

    const sealedView = render(h(SealedGame, { set: SET, seed: 'lab/test/sealed-parity' }));
    const sealedRoot = asElement(sealedView.container);
    expect(screen.getByRole('heading', { name: DECK_LABEL })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sideboard' })).toBeTruthy();
    expect(
      within(sealedRoot.querySelector('.mtg-builder__switch') as never).getByRole('button', {
        name: /Sideboard/,
      }),
    ).toBeTruthy();
    cleanup();

    const draft = makeDraft('lab/test/draft-chrome-parity', 42, true);
    let reviewed = false;
    const draftView = render(
      h(DraftGame, {
        draft,
        set: SET,
        reviewing: false,
        onReview: (open): void => {
          reviewed = open;
        },
      }),
    );
    const draftRoot = asElement(draftView.container);
    expect(screen.getByRole('heading', { name: DECK_LABEL })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sideboard' })).toBeTruthy();
    expect(
      within(draftRoot.querySelector('.mtg-builder__switch') as never).getByRole('button', {
        name: /Sideboard/,
      }),
    ).toBeTruthy();
    expect(draftRoot.querySelector('.mtg-review__entry')).toBeNull();

    const bar = draftRoot.querySelector('.mtg-builder__bar');
    expect(bar).not.toBeNull();
    const reviewBtn = within(bar as never).getByRole('button', { name: REVIEW_PICKS_LABEL });
    fireEvent.click(reviewBtn);
    expect(reviewed).toBe(true);
    cleanup();

    const supreme = makeSupreme('lab/test/supreme-chrome-parity', 42, true);
    const supremeView = render(
      h(SupremeDraftGame, {
        supreme,
        set: SET,
        reviewing: false,
        onReview: (): void => undefined,
      }),
    );
    const supremeRoot = asElement(supremeView.container);
    expect(supremeRoot.querySelector('.mtg-review__entry')).toBeNull();
    const supremeBar = supremeRoot.querySelector('.mtg-builder__bar');
    expect(within(supremeBar as never).getByRole('button', { name: REVIEW_PICKS_LABEL })).toBeTruthy();
  });

  it('defaults backLabel by source and honors an explicit backLabel override', () => {
    const build = openSealed(SET, 'lab/test/back-label');
    const deck = deckFor(build);

    render(
      h(SealedBuilder, {
        build,
        deck,
        onToggle: () => undefined,
        onSuggest: () => undefined,
        onClear: () => undefined,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        onPlay: () => undefined,
        onBack: () => undefined,
        contextNote: 'Draft back button default.',
        seed: 'lab/test/back-label',
        source: 'draft',
      }),
    );
    expect(asElement(screen.getByRole('button', { name: 'Back to Draft' })).textContent).toBe('‹ Draft');
    cleanup();

    render(
      h(SealedBuilder, {
        build,
        deck,
        onToggle: () => undefined,
        onSuggest: () => undefined,
        onClear: () => undefined,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        onPlay: () => undefined,
        onBack: () => undefined,
        contextNote: 'Sealed back button default.',
        seed: 'lab/test/back-label',
        source: 'sealed',
      }),
    );
    expect(asElement(screen.getByRole('button', { name: 'Back to Sealed' })).textContent).toBe('‹ Sealed');
    cleanup();

    render(
      h(SealedBuilder, {
        build,
        deck,
        onToggle: () => undefined,
        onSuggest: () => undefined,
        onClear: () => undefined,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        onPlay: () => undefined,
        onBack: () => undefined,
        backLabel: '‹ Lobby',
        contextNote: 'Custom back button.',
        seed: 'lab/test/back-label',
        source: 'draft',
      }),
    );
    expect(screen.getByRole('button', { name: '‹ Lobby' })).toBeTruthy();
  });
});
