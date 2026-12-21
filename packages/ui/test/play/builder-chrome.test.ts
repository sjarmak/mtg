// @vitest-environment jsdom
/**
 * A builder spends its window on cards, not on sentences about cards.
 *
 * `mtg-i195`. Above the panes the sealed screen carried a counts bar, a
 * paragraph naming the pool ("Six packs, one deck to build.") and, inside the
 * deck pane, a line explaining the gesture ("Click a copy to select it, then
 * return it to the pool."). Both are read once and then scrolled past on every
 * pick after that, on the screen whose whole activity is moving cards between
 * two panes.
 *
 * The note is not deleted -- it moves into the Game details disclosure the
 * seed already lives in, which is where this project puts a fact you go looking
 * for rather than one you work from. The gesture line is deleted: the selection
 * bar that appears on a click names the move in a button, so the sentence was
 * describing a control that describes itself.
 *
 * What this file holds is that the note is still reachable and the paragraphs
 * are gone. What the panes then do with the room is
 * `../deck/builder-workbench.browser.test.ts`'s.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DECK_LABEL, SealedBuilder } from '../../src/routes/play/SealedBuilder';
import { deckFor, openSealed } from '../../src/routes/play/sealed';
import { GAME_DETAILS_LABEL, GAME_SETUP_LABEL } from '../../src/routes/game-details';
import { LIMITED_CSS } from '../../src/styles/limited';
import { uiStyleSheet } from '../../src/styles';
import { PHONE_MAX_REM } from '../../src/styles/mobile';
import { SCREEN_MAX_REM } from '../../src/styles/panel';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';

afterEach(cleanup);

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

function loadSet(): readonly Card[] {
  const raw: unknown = JSON.parse(readFileSync(SET_FIXTURE, 'utf8'));
  const { cards } = raw as { cards: unknown[] };
  return cards.map((card) => parseCard(card));
}

const SEED = 'lab/test/builder-chrome';
const NOTE = 'Six packs, one deck to build.';

/** No `lib: dom` in this workspace, so the shapes this file reaches for are spelled out. */
interface NodeLike {
  readonly textContent: string | null;
  readonly querySelector: (selector: string) => NodeLike | null;
  readonly querySelectorAll: (selector: string) => {
    readonly length: number;
    readonly [index: number]: NodeLike;
  };
}

function builder(): NodeLike {
  const build = openSealed(loadSet(), SEED);
  const { container } = render(
    h(SealedBuilder, {
      build,
      deck: deckFor(build),
      onToggle: () => undefined,
      onSuggest: () => undefined,
      onClear: () => undefined,
      onAdjustBasics: () => undefined,
      onSuggestBasics: () => undefined,
      onPlay: () => undefined,
      contextNote: NOTE,
      seed: SEED,
      source: 'sealed' as const,
    }),
  );
  return container as unknown as NodeLike;
}

function texts(root: NodeLike, selector: string): readonly string[] {
  const found = root.querySelectorAll(selector);
  return Array.from({ length: found.length }, (_, index) => found[index]?.textContent ?? '');
}

describe('the builder keeps its prose out of the workspace', () => {
  it('draws no paragraph above the panes carrying the pool note', () => {
    const root = builder();
    const above = root.querySelector('.mtg-builder__above');
    expect(above, 'the builder drew no box above its panes').not.toBeNull();
    expect(texts(above as NodeLike, 'p')).not.toContain(NOTE);
  });

  it('keeps the note reachable under Game details, beside the seed', () => {
    const root = builder();
    const details = root.querySelector('details.mtg-gamedetails');
    expect(details, 'the builder drew no Game details disclosure').not.toBeNull();
    const disclosure = details as NodeLike;
    expect(disclosure.textContent ?? '').toContain(GAME_DETAILS_LABEL);
    expect(texts(disclosure, 'dt')).toContain(GAME_SETUP_LABEL);
    expect(texts(disclosure, 'dd')).toContain(NOTE);
    // The seed it was folded in beside is still there: this moved a fact into
    // the disclosure rather than swapping one for another.
    expect(texts(disclosure, 'dd')).toContain(SEED);
  });

  it('leaves the gesture to the control that performs it', () => {
    const root = builder();
    expect(root.textContent ?? '').not.toContain('Click a copy to select it');
    expect(root.textContent ?? '').not.toContain('Click a card to cut it');
    // And the deck pane still says what it is, so nothing lost a label with
    // the line.
    expect(texts(root, '.mtg-deck__pane-title')).toContain(DECK_LABEL);
  });

  it('dismisses Lands and Details disclosures via Done, outside pointerdown, and Escape', () => {
    const build = openSealed(loadSet(), SEED);
    const { baseElement, container, getByRole } = render(
      h(SealedBuilder, {
        build,
        deck: deckFor(build),
        onToggle: () => undefined,
        onSuggest: () => undefined,
        onClear: () => undefined,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        onPlay: () => undefined,
        contextNote: NOTE,
        seed: SEED,
        source: 'sealed' as const,
      }),
    );

    const root = container as unknown as {
      readonly querySelector: (
        selector: string,
      ) => ({ readonly open?: boolean } & Parameters<typeof fireEvent.click>[0]) | null;
    };
    const body = baseElement as unknown as typeof root;
    const landsDetails = root.querySelector('details.mtg-basics-disclosure');
    const landsSummary = root.querySelector('details.mtg-basics-disclosure > summary');
    expect(landsDetails).not.toBeNull();
    expect(landsSummary).not.toBeNull();
    expect(landsDetails?.open).toBe(false);

    fireEvent.click(landsSummary!);
    expect(landsDetails?.open).toBe(true);
    expect(body.querySelector('.mtg-basics-portal .mtg-manabar')).not.toBeNull();
    fireEvent.click(getByRole('button', { name: 'Close lands' }));
    expect(landsDetails?.open).toBe(false);
    expect(body.querySelector('.mtg-basics-portal')).toBeNull();

    fireEvent.click(landsSummary!);
    expect(landsDetails?.open).toBe(true);
    fireEvent.pointerDown(container);
    expect(landsDetails?.open).toBe(false);

    const detailsEl = root.querySelector('details.mtg-limited__details');
    const detailsSummary = root.querySelector('details.mtg-limited__details > summary');
    expect(detailsEl).not.toBeNull();
    expect(detailsSummary).not.toBeNull();
    expect(detailsEl?.open).toBe(false);

    fireEvent.click(detailsSummary!);
    expect(detailsEl?.open).toBe(true);
    fireEvent.click(getByRole('button', { name: 'Close details' }));
    expect(detailsEl?.open).toBe(false);

    fireEvent.click(detailsSummary!);
    expect(detailsEl?.open).toBe(true);
    fireEvent.keyDown(container, { key: 'Escape' });
    expect(detailsEl?.open).toBe(false);
  });

  it('renders view and sort controls inside Your deck and stacks mobile pane heads into two rows', () => {
    const root = builder();
    const deckPane = root.querySelector('[data-pane="deck"]');
    expect(deckPane).not.toBeNull();
    const organize = (deckPane as NodeLike).querySelector('.mtg-limited__organize');
    expect(organize).not.toBeNull();
    const organizeText = organize?.textContent ?? '';
    expect(organizeText).toContain('Stacked columns');
    expect(organizeText).toContain('Separate cards');
    expect(organizeText).toContain('Mana value');
    expect(organizeText).toContain('Color');
    expect(organizeText).toContain('Card type');

    // View toggle precedes Group by pills so Stacked/Separate + sort options are immediately visible on narrow phones.
    const groups = (organize as NodeLike).querySelectorAll('[role="group"]');
    expect(groups.length).toBe(2);
    expect(
      within(organize as never)
        .getAllByRole('button')
        .map((button) => (button as unknown as NodeLike).textContent),
    ).toEqual(
      expect.arrayContaining(['Stacked columns', 'Separate cards', 'Mana value', 'Color', 'Card type']),
    );
    expect(organizeText.indexOf('Stacked columns')).toBeLessThan(organizeText.indexOf('Mana value'));

    // Mobile stylesheet stacks pane-head vertically with independent scrollable rows so organize never hides past deck-tools/filters.
    const mobileHeader = `@media (max-width: ${String(PHONE_MAX_REM)}rem), (max-height: ${String(SCREEN_MAX_REM)}rem)`;
    const mobileStart = LIMITED_CSS.indexOf(mobileHeader);
    expect(mobileStart).toBeGreaterThan(-1);
    const mobileSlice = LIMITED_CSS.slice(
      mobileStart,
      LIMITED_CSS.indexOf(`@media (max-width: ${String(PHONE_MAX_REM)}rem) {`, mobileStart),
    );
    expect(mobileSlice).toContain('flex-direction: column; align-items: stretch;');
    expect(mobileSlice).toContain("[data-builder='limited'] .mtg-limited__organize");
    expect(mobileSlice).toContain("[data-builder='limited'] .mtg-limited__deck-tools");
    expect(mobileSlice).toContain("[data-builder='limited'] .mtg-limited__filters");
    expect(mobileSlice).toContain('overflow-x: auto;');
    expect(LIMITED_CSS).toContain(`min-inline-size: ${String(TOUCH_TARGET_PX)}px;`);
    expect(LIMITED_CSS).toContain(`min-block-size: ${String(TOUCH_TARGET_PX)}px;`);
  });

  it('wraps the limited builder toolbar in landscape and clears the floating d20 Home FAB', () => {
    const landscapeHeader = `@media (max-height: ${String(SCREEN_MAX_REM)}rem) {`;
    const landscapeStart = LIMITED_CSS.indexOf(landscapeHeader);
    expect(landscapeStart).toBeGreaterThan(-1);
    const landscapeSlice = LIMITED_CSS.slice(
      landscapeStart,
      LIMITED_CSS.indexOf('@media ', landscapeStart + landscapeHeader.length),
    );
    expect(landscapeSlice).toContain("[data-builder='limited'] .mtg-builder__bar");
    expect(landscapeSlice).toContain('flex-wrap: wrap;');
    expect(landscapeSlice).not.toContain('flex-wrap: nowrap;');
    expect(landscapeSlice).toContain(
      "[data-builder='limited'] .mtg-builder__bar > .mtg-toolbar__spacer { display: none; }",
    );
    expect(landscapeSlice).toContain('max-inline-size: 100%;');

    const fullCss = uiStyleSheet();
    expect(fullCss).toContain(".mtg-shell:has(.mtg-screen) [data-builder='limited'] .mtg-builder__bar");
    expect(fullCss).toContain(
      'padding-inline-end: calc(52px + max(0px, var(--shell-safe-right, env(safe-area-inset-right, 0px))));',
    );
  });
});
