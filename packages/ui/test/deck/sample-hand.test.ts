// @vitest-environment jsdom
/**
 * The builders' sample hand and role counts (mtg-lab issue 329).
 *
 * The deal is a function of the seed and the mulligan count; a mulligan owes
 * exactly as many cards to the bottom as mulligans taken, and the castability
 * sentence waits until they are chosen. The printed reading is checked on hands
 * whose answer is written out by hand here, including a two-color hybrid cost
 * that only one of its halves can pay. Role counts are compared with counts
 * read off the committed M11 role file by eye, and a builder handed no file
 * draws no role line at all.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { validatePrintedCardRoles } from '@mtg/draft-export';
import { validateLimitedDeck } from '@mtg/limited';
import type { LimitedDeck } from '@mtg/limited';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import m11CatalogJson from '../../../data/data/m11/m11-printed-catalog-v1.json';
import m11RolesJson from '../../../data/data/m11/card-roles-v1.json';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import { dslSampleHand } from '../../src/routes/deck/builder-sample-hand';
import { ROLE_COUNTS_LABEL } from '../../src/routes/deck/RoleCounts';
import {
  MULLIGAN_LABEL,
  NEW_HAND_LABEL,
  SAMPLE_HAND_LABEL,
  SAMPLE_HAND_CARDS_LABEL,
  HAND_SEED_LABEL,
} from '../../src/routes/deck/SampleHandPanel';
import {
  dealSample,
  nextHandSeed,
  printedCastingFacts,
  readPrintedHand,
} from '../../src/routes/deck/sample-hand';
import type { CastingFacts } from '../../src/routes/deck/sample-hand';
import { PhysicalLimitedBuilder } from '../../src/routes/play/SealedBuilder';
import type { LimitedCardPresentation } from '../../src/routes/play/SealedBuilder';

afterEach(cleanup);

/** The two DOM members these assertions read; the repo has no global DOM lib. */
interface Node {
  readonly textContent: string | null;
  readonly getAttribute: (name: string) => string | null;
}
const node = (value: unknown): Node => value as Node;

/** The castability sentence under the kept hand, or null when none is drawn. */
function reading(): Node | null {
  const found = (
    globalThis as unknown as { document: { querySelector(selector: string): unknown } }
  ).document.querySelector('.mtg-sample__reading');
  return found === null ? null : node(found);
}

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
  const raw = JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { cards: unknown[] };
  return raw.cards.map((card) => parseCard(card));
}

describe('the deal', () => {
  it('deals the same seven for the same seed, and a different seven for the next one', () => {
    const first = dealSample(40, 'quote-me/hand/1', 0);
    expect(dealSample(40, 'quote-me/hand/1', 0)).toEqual(first);
    expect(new Set(first.hand).size).toBe(7);
    expect(first.hand).not.toContain(first.draw);
    expect(dealSample(40, nextHandSeed('quote-me/hand/1'), 0).hand).not.toEqual(first.hand);
    expect(dealSample(40, 'quote-me/hand/1', 1).hand).not.toEqual(first.hand);
  });

  it('counts a trailing hand number up, and starts one on a seed without it', () => {
    expect(nextHandSeed('abc/hand/9')).toBe('abc/hand/10');
    expect(nextHandSeed('typed by hand')).toBe('typed by hand/2');
  });
});

const land = (...colors: ('W' | 'U' | 'B' | 'R' | 'G')[]): CastingFacts => ({
  kind: 'land',
  produces: new Set(colors),
});
const spell = (cost: string): CastingFacts => printedCastingFacts({ typeLine: 'Instant', manaCost: cost });

describe('the printed reading', () => {
  it('calls two Islands under a red one-drop color-blocked, and a Mountain castable', () => {
    expect(readPrintedHand([land('U'), land('U'), spell('{R}')])).toEqual({
      lands: 2,
      castable: false,
      colorBlocked: true,
    });
    expect(readPrintedHand([land('U'), land('R'), spell('{R}')]).castable).toBe(true);
  });

  it('pays a two-color hybrid with either half, and not with neither', () => {
    expect(readPrintedHand([land('G'), spell('{R/G}')]).castable).toBe(true);
    expect(readPrintedHand([land('R'), spell('{R/G}')]).castable).toBe(true);
    expect(readPrintedHand([land('U'), spell('{R/G}')]).castable).toBe(false);
  });

  it('reads a land by its type line, so a land with no cost is not a spell', () => {
    expect(printedCastingFacts({ typeLine: 'Land', manaCost: null, producedMana: ['W', 'U'] })).toEqual({
      kind: 'land',
      produces: new Set(['W', 'U']),
    });
  });
});

describe('the sample hand panel', () => {
  it('owes one card to the bottom after a mulligan, and reads the hand only once it is chosen', () => {
    const cards = loadSet().slice(0, 30);
    render(dslSampleHand(cards, 'panel-test'));
    const open = screen.getByRole('button', { name: SAMPLE_HAND_LABEL });
    expect(
      screen.queryByRole('list', { name: SAMPLE_HAND_CARDS_LABEL }),
      'a closed panel drew its hand',
    ).toBeNull();
    fireEvent.click(open);
    expect(node(open).getAttribute('aria-expanded')).toBe('true');
    expect((screen.getByLabelText(HAND_SEED_LABEL) as unknown as { value: string }).value).toBe(
      'panel-test/hand/1',
    );
    expect(reading()?.textContent).toMatch(/^\d+ lands?\./u);

    fireEvent.click(screen.getByRole('button', { name: MULLIGAN_LABEL }));
    expect(reading(), 'the hand was read before its bottom card was chosen').toBeNull();
    const hand = screen.getByRole('list', { name: SAMPLE_HAND_CARDS_LABEL });
    const choices = within(hand).getAllByRole('button');
    expect(choices).toHaveLength(7);
    fireEvent.click(choices[0]!);
    fireEvent.click(choices[1]!);
    const pressed = within(hand)
      .getAllByRole('button')
      .filter((button) => node(button).getAttribute('aria-pressed') === 'true');
    expect(pressed, 'a second card went to the bottom after one mulligan').toHaveLength(1);
    expect(reading()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: NEW_HAND_LABEL }));
    expect((screen.getByLabelText(HAND_SEED_LABEL) as unknown as { value: string }).value).toBe(
      'panel-test/hand/2',
    );
    expect(
      within(screen.getByRole('list', { name: SAMPLE_HAND_CARDS_LABEL })).queryAllByRole('button'),
    ).toHaveLength(0);
  });
});

const m11 = parsePrintedCardCatalog(m11CatalogJson);
const roles = validatePrintedCardRoles(m11RolesJson, [{ code: 'M11', catalog: m11 }]);

const PRESENTATION: LimitedCardPresentation<PrintedCardCatalogEntry> = {
  nameOf: (card) => card.name,
  groupingFactsOf: (card) => ({
    name: card.name,
    manaValue: card.manaValue,
    colorIdentity: card.colorIdentity.join(''),
    typeLine: card.typeLine,
    rarity: null,
  }),
  manaCostOf: (card) => card.manaCost,
  renderFace: (card, options) => h(PrintedCardFace, { ...options, card }),
};

/** The first 36 M11 printings, every one in the deck, with 17 Plains. */
function whiteDeck(): LimitedDeck<PrintedCardCatalogEntry> {
  const pool = m11.cards.slice(0, 36).map((card) => ({
    physicalId: card.physicalId,
    payload: card,
    facts: {
      name: card.name,
      colors: card.colors,
      manaValue: card.manaValue,
      type: 'creature' as const,
      score: 1,
    },
  }));
  return {
    pool,
    selectedPhysicalIds: pool.map((card) => card.physicalId),
    basics: { Plains: 17, Island: 0, Swamp: 0, Mountain: 0, Forest: 0 },
    minimumDeckSize: 40,
    suggestedBasicLands: 17,
  };
}

function Rig(props: { readonly withRoles: boolean }): ReturnType<typeof PhysicalLimitedBuilder> {
  const [deck] = useState(whiteDeck);
  return h(PhysicalLimitedBuilder<PrintedCardCatalogEntry>, {
    physicalDeck: deck,
    report: validateLimitedDeck(deck),
    presentation: PRESENTATION,
    printingOf: (card) => card,
    ...(props.withRoles ? { cardRoles: roles } : {}),
    onToggle: () => undefined,
    onSuggest: () => undefined,
    onClear: () => undefined,
    onAdjustBasic: () => undefined,
    onSuggestBasics: () => undefined,
    onPlay: () => undefined,
    seed: 'roles-test',
    contextNote: 'M11 white',
    title: 'Roles',
  });
}

describe('role counts in the physical builder', () => {
  it('counts each role in the file over the deck: 8 interaction, 2 draw, 0 fixing', () => {
    render(h(Rig, { withRoles: true }));
    const group = screen.getByRole('group', { name: ROLE_COUNTS_LABEL });
    const counts = within(group)
      .getAllByRole('listitem')
      .map((item) => [node(item).getAttribute('data-role'), node(item).textContent]);
    expect(counts).toEqual([
      ['interaction', 'Interaction8'],
      ['draw', 'Card draw2'],
      ['fixing', 'Mana fixing0'],
    ]);
    expect(node(group).textContent).toContain('AI-estimated roles');
    expect(node(group).textContent).not.toContain(roles.source.model);
    expect(node(group).textContent).toContain('36 deck cards');
  });

  it('draws no role line, not zeros, for a format with no role file', () => {
    render(h(Rig, { withRoles: false }));
    expect(screen.queryByRole('group', { name: ROLE_COUNTS_LABEL })).toBeNull();
    expect(screen.queryByText('Interaction')).toBeNull();
  });
});
