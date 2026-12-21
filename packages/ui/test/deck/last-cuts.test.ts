// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import type { Card as DslCard, Color } from '@mtg/dsl';
import type { LimitedDeck } from '@mtg/limited';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import rtrCatalogJson from '../../../data/data/rtr/rtr-printed-catalog-v1.json';
import { analyzeLastCuts } from '../../src/routes/deck/last-cuts';
import type { LastCutsCard, LastCutsInput } from '../../src/routes/deck/last-cuts';
import {
  APPLY_SUGGESTED_40_LABEL,
  COMPARE_THIS_SWAP_LABEL,
  EDITS_PRESERVED_NOTE,
  LAST_CUTS_LABEL,
  dslLastCutsInput,
  physicalLastCutsInput,
} from '../../src/routes/deck/LastCutsPanel';
import { COMPARE_SWAP_LABEL, SWAP_IN_LABEL, SWAP_OUT_LABEL } from '../../src/routes/deck/SwapComparePanel';
import { SealedBuilder } from '../../src/routes/play/SealedBuilder';
import {
  applySealedSwap,
  deckFor,
  openSealed,
  resuggest,
  resuggestBasics,
  toggle,
} from '../../src/routes/play/sealed';
import type { SealedBuild, SealedSwap } from '../../src/routes/play/sealed';

afterEach(cleanup);

const BASIC_NAMES: Readonly<Record<Color, string>> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

const rtrCatalog = parsePrintedCardCatalog(rtrCatalogJson);

function spellCard(
  id: string,
  name: string,
  manaValue: number,
  colors: readonly Color[],
  options: {
    readonly creature?: boolean;
    readonly rating?: number | null;
    readonly pips?: Readonly<Partial<Record<Color, number>>>;
    readonly hybridPips?: readonly (readonly [Color, Color])[];
    readonly produces?: readonly Color[];
    readonly isManaFixer?: boolean;
  } = {},
): LastCutsCard {
  const rating = options.rating === undefined ? 2.8 : options.rating;
  return {
    id,
    name,
    manaValue,
    isLand: false,
    isCreature: options.creature ?? true,
    colors,
    ...(options.pips === undefined ? {} : { pips: options.pips }),
    ...(options.hybridPips === undefined ? {} : { hybridPips: options.hybridPips }),
    produces: options.produces ?? [],
    ...(options.isManaFixer === undefined ? {} : { isManaFixer: options.isManaFixer }),
    rating,
    ratingSource: rating === null ? null : 'simulated bot play',
    appliable: true,
  };
}

function landCard(id: string, name: string, produces: readonly Color[]): LastCutsCard {
  return {
    id,
    name,
    manaValue: 0,
    isLand: true,
    isCreature: false,
    colors: [],
    produces,
    rating: null,
    ratingSource: null,
    appliable: true,
  };
}

function makeInput(
  chosenCards: readonly LastCutsCard[],
  leftovers: readonly LastCutsCard[],
  basicsByColor: Readonly<Record<Color, number>>,
): LastCutsInput {
  return {
    chosenCards,
    leftovers,
    basicsByColor,
    basicIdOf: (color) => `basic:${color}`,
    basicNameOf: (color) => BASIC_NAMES[color],
    targetDeckSize: 40,
  };
}

describe('Last Cuts to 40 analysis', () => {
  it('flags missing early plays, shaky splash sources, and low creature count (capped at 3)', () => {
    const chosen: LastCutsCard[] = [
      // Only 2 spells <= MV 2, only 8 creatures, plus a Blue splash with 1 Island
      spellCard('pool:0', 'Early Bear', 2, ['W'], { creature: true, rating: 3.1 }),
      spellCard('pool:1', 'Shock Bolt', 1, ['R'], { creature: false, rating: 3.5 }),
      ...Array.from({ length: 7 }, (_, i) =>
        spellCard(`pool:${String(i + 2)}`, `Mid Creature ${String(i)}`, 4, i % 2 === 0 ? ['W'] : ['R'], {
          creature: true,
          rating: 2.6,
        }),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        spellCard(`pool:${String(i + 9)}`, `Expensive Spell ${String(i)}`, 5, i % 2 === 0 ? ['W'] : ['R'], {
          creature: false,
          rating: 2.2,
        }),
      ),
      spellCard('pool:21', 'Greedy Splash Drake', 4, ['U'], { creature: true, rating: 2.4 }),
      spellCard('pool:22', 'Greedy Splash Counter', 3, ['U'], { creature: false, rating: 2.1 }),
    ];
    const leftovers: LastCutsCard[] = [
      landCard('pool:30', 'Azorius Guildgate', ['W', 'U']),
      spellCard('pool:31', 'Savannah Scout', 2, ['W'], { creature: true, rating: 3.3 }),
      spellCard('pool:32', 'Red Striker', 2, ['R'], { creature: true, rating: 3.6 }),
      spellCard('pool:33', 'Off-Color Giant', 5, ['G'], { creature: true, rating: 4.5 }),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, leftovers, { W: 8, U: 1, B: 0, R: 8, G: 0 }));
    expect(analysis.cardsInDeck).toBe(40);
    expect(analysis.delta).toBe(0);
    expect(analysis.flags.length).toBeLessThanOrEqual(3);
    expect(analysis.flags.map((flag) => flag.kind)).toEqual([
      'missing-early-plays',
      'shaky-splash-sources',
      'low-creature-count',
    ]);
    // Concrete leftover swap shortlist stays strictly on-color/fixing and skips off-color Green giant.
    expect(analysis.swaps.length).toBeGreaterThanOrEqual(2);
    expect(analysis.swaps.some((swap) => swap.inId === 'pool:33')).toBe(false);
    expect(analysis.swaps.some((swap) => swap.inId === 'pool:30' && swap.tag === 'mana')).toBe(true);
    expect(analysis.swaps.some((swap) => swap.inId === 'pool:32' || swap.inId === 'pool:31')).toBe(true);
  });

  it('produces zero weakness flags on a balanced 40-card two-color deck', () => {
    const chosen: LastCutsCard[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        spellCard(`pool:${String(i)}`, `Two-Drop ${String(i)}`, 2, i % 2 === 0 ? ['W'] : ['G'], {
          creature: true,
          rating: 3.3,
        }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        spellCard(
          `pool:${String(i + 6)}`,
          `Mid Creature ${String(i)}`,
          3 + (i % 2),
          i % 2 === 0 ? ['W'] : ['G'],
          {
            creature: true,
            rating: 3.5,
          },
        ),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        spellCard(`pool:${String(i + 15)}`, `Removal ${String(i)}`, 3, i % 2 === 0 ? ['W'] : ['G'], {
          creature: false,
          rating: 3.4,
        }),
      ),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, [], { W: 9, U: 0, B: 0, R: 0, G: 8 }));
    expect(analysis.cardsInDeck).toBe(40);
    expect(analysis.flags).toEqual([]);
  });

  it('flags double-pip and triple-pip splash traps accurately and prioritizes swapping them out', () => {
    const chosen: LastCutsCard[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        spellCard(`pool:${String(i)}`, `Early Creature ${String(i)}`, 2, i % 2 === 0 ? ['R'] : ['G'], {
          creature: true,
          rating: 3.1,
        }),
      ),
      ...Array.from({ length: 15 }, (_, i) =>
        spellCard(
          `pool:${String(i + 6)}`,
          `Core Play ${String(i)}`,
          3 + (i % 2),
          i % 2 === 0 ? ['R'] : ['G'],
          {
            creature: i < 10,
            rating: 3.0,
          },
        ),
      ),
      // Single-pip White splash (castable on 3 Plains) vs double-pip White trap (uncastable on 3 Plains)
      spellCard('pool:21', 'Pacifism Splash', 2, ['W'], { creature: false, rating: 3.0, pips: { W: 1 } }),
      spellCard('pool:22', 'Serra Double Pip', 5, ['W'], { creature: true, rating: 3.6, pips: { W: 2 } }),
    ];
    const leftovers: LastCutsCard[] = [
      spellCard('pool:30', 'Goblin Trailblazer', 2, ['R'], { creature: true, rating: 2.9 }),
      spellCard('pool:31', 'Single Pip Flyer', 4, ['W'], { creature: true, rating: 2.7, pips: { W: 1 } }),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, leftovers, { W: 3, U: 0, B: 0, R: 7, G: 7 }));
    const splashFlag = analysis.flags.find((flag) => flag.kind === 'shaky-splash-sources');
    expect(splashFlag).toBeDefined();
    expect(splashFlag!.detail).toMatch(/double-pip/i);
    expect(splashFlag!.detail).not.toMatch(/easy splash/i);
    expect(analysis.swaps[0]!.outId).toBe('pool:22');
    expect(analysis.swaps[0]!.inId).toBe('pool:30');
    expect(analysis.swaps[0]!.tag).toBe('mana');
    expect(analysis.swaps[0]!.reason).toMatch(/2-White splash \(3 sources\)/);

    // Fallback when only a single-pip splash card sits in leftovers on 3 sources:
    const singlePipOnly = analyzeLastCuts(
      makeInput(chosen, [leftovers[1]!], { W: 3, U: 0, B: 0, R: 7, G: 7 }),
    );
    expect(singlePipOnly.swaps[0]!.outId).toBe('pool:22');
    expect(singlePipOnly.swaps[0]!.inId).toBe('pool:31');

    // Triple-pip splash on 4 sources (< pip count + 2 = 5) is also caught:
    const tripleChosen = [
      ...chosen.slice(0, 22),
      spellCard('pool:22', 'Triple White Angel', 7, ['W'], { creature: true, rating: 4.1, pips: { W: 3 } }),
    ];
    const tripleAnalysis = analyzeLastCuts(
      makeInput(tripleChosen, leftovers, { W: 4, U: 0, B: 0, R: 7, G: 6 }),
    );
    expect(tripleAnalysis.flags.some((flag) => flag.kind === 'shaky-splash-sources')).toBe(true);
    expect(tripleAnalysis.swaps[0]!.outId).toBe('pool:22');
  });

  it('protects mana fixers enabling a splash from being cut for a slightly higher-rated spell', () => {
    const chosen: LastCutsCard[] = [
      ...Array.from({ length: 5 }, (_, i) =>
        spellCard(`pool:${String(i)}`, `Two Drop ${String(i)}`, 2, i % 2 === 0 ? ['W'] : ['R'], {
          creature: true,
          rating: 3.1,
        }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        spellCard(`pool:${String(i + 5)}`, `Mid Creature ${String(i)}`, 3, i % 2 === 0 ? ['W'] : ['R'], {
          creature: true,
          rating: 3.0,
        }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        spellCard(`pool:${String(i + 11)}`, `Removal Spell ${String(i)}`, 3, i % 2 === 0 ? ['W'] : ['R'], {
          creature: false,
          rating: 2.8,
        }),
      ),
      // Weakest noncreature in deck is a Signet, but it enables the Blue splash (2 Islands + Signet = 3 sources).
      spellCard('pool:20', 'Azorius Signet', 2, [], {
        creature: false,
        rating: 2.2,
        produces: ['W', 'U'],
        isManaFixer: true,
      }),
      spellCard('pool:21', 'Weak Trick', 2, ['R'], { creature: false, rating: 2.4 }),
      spellCard('pool:22', 'Splash Bomb', 4, ['U'], { creature: false, rating: 4.1 }),
    ];
    const leftovers: LastCutsCard[] = [
      spellCard('pool:30', 'Solid Boros Creature', 3, ['W'], { creature: true, rating: 2.9 }),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, leftovers, { W: 8, U: 2, B: 0, R: 7, G: 0 }));
    expect(analysis.flags.some((flag) => flag.kind === 'low-creature-count')).toBe(true);
    expect(analysis.flags.some((flag) => flag.kind === 'shaky-splash-sources')).toBe(false);
    // Must cut Weak Trick instead of the Azorius Signet enabling the Blue splash.
    expect(analysis.swaps.some((swap) => swap.outId === 'pool:20')).toBe(false);
    expect(analysis.swaps[0]!.outId).toBe('pool:21');
    expect(analysis.swaps[0]!.inId).toBe('pool:30');

    // When the Signet is the sole noncreature besides the splash bomb itself, it is still protected.
    const allCreatureCore = chosen.map((card) =>
      card.id.startsWith('pool:1') && card.id !== 'pool:20' && card.id !== 'pool:21' && card.id !== 'pool:22'
        ? { ...card, isCreature: true, rating: 3.1 }
        : card.id === 'pool:21'
          ? { ...card, isCreature: true, rating: 3.1 }
          : card,
    );
    const soleFixerAnalysis = analyzeLastCuts(
      makeInput(allCreatureCore, leftovers, { W: 8, U: 2, B: 0, R: 7, G: 0 }),
    );
    expect(soleFixerAnalysis.swaps.some((swap) => swap.outId === 'pool:20')).toBe(false);
  });

  it('swaps low-rating filler for strong on-color upgrades with calibrated rating deltas', () => {
    const chosen: LastCutsCard[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        spellCard(`pool:${String(i)}`, `Two-Drop ${String(i)}`, 2, i % 2 === 0 ? ['W'] : ['U'], {
          creature: true,
          rating: 3.1,
        }),
      ),
      ...Array.from({ length: 16 }, (_, i) =>
        spellCard(`pool:${String(i + 6)}`, `Solid Card ${String(i)}`, 3, i % 2 === 0 ? ['W'] : ['U'], {
          creature: i < 10,
          rating: 3.0,
        }),
      ),
      spellCard('pool:22', "Kraken's Eye", 2, [], { creature: false, rating: 0.7 }),
    ];
    const leftovers: LastCutsCard[] = [
      spellCard('pool:30', 'Serra Bomb', 5, ['W'], { creature: true, rating: 4.1 }),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, leftovers, { W: 9, U: 8, B: 0, R: 0, G: 0 }));
    expect(analysis.swaps).toHaveLength(1);
    expect(analysis.swaps[0]!.outId).toBe('pool:22');
    expect(analysis.swaps[0]!.inId).toBe('pool:30');
    expect(analysis.swaps[0]!.reason).toContain('+3.4');
    expect(analysis.swaps[0]!.reason).toContain('4.1');
    expect(analysis.swaps[0]!.reason).toContain('0.7/5');
  });

  it('fixes missing 2-drops and low creatures without suggesting unplayable sideboard traps or fake /5 ratings', () => {
    const chosen: LastCutsCard[] = [
      spellCard('pool:0', 'Early Bear', 2, ['G'], { creature: true, rating: null }),
      ...Array.from({ length: 8 }, (_, i) =>
        spellCard(`pool:${String(i + 1)}`, `Mid Creature ${String(i)}`, 4, i % 2 === 0 ? ['G'] : ['B'], {
          creature: true,
          rating: null,
        }),
      ),
      ...Array.from({ length: 14 }, (_, i) =>
        spellCard(`pool:${String(i + 9)}`, `Expensive Spell ${String(i)}`, 5, i % 2 === 0 ? ['G'] : ['B'], {
          creature: false,
          rating: null,
        }),
      ),
    ];
    const leftovers: LastCutsCard[] = [
      spellCard('pool:30', 'Forest Bear', 2, ['G'], { creature: true, rating: null }),
      spellCard('pool:31', 'Swamp Stalker', 3, ['B'], { creature: true, rating: null }),
    ];
    const analysis = analyzeLastCuts(makeInput(chosen, leftovers, { W: 0, U: 0, B: 8, R: 0, G: 9 }));
    expect(analysis.flags.map((f) => f.kind)).toEqual(['missing-early-plays', 'low-creature-count']);
    expect(analysis.swaps.length).toBeGreaterThanOrEqual(2);
    expect(analysis.swaps[0]!.inId).toBe('pool:30');
    expect(analysis.swaps[0]!.tag).toBe('curve');
    expect(analysis.swaps[1]!.inId).toBe('pool:31');
    expect(analysis.swaps[1]!.tag).toBe('creatures');
    for (const swap of analysis.swaps) {
      expect(swap.reason).not.toMatch(/\/5/);
      expect(swap.reason).not.toMatch(/\+\d+\.\d/);
    }

    // Rated deck with only unplayable sideboard cards does not suggest clear downgrades.
    const ratedDeck = chosen.map((card) => ({ ...card, rating: 3.3 }));
    const unplayableLeftovers = [
      spellCard('pool:40', 'Awful Spell', 1, ['G'], { creature: false, rating: 0.8 }),
    ];
    const noDowngrade = analyzeLastCuts(
      makeInput(ratedDeck, unplayableLeftovers, { W: 0, U: 0, B: 8, R: 0, G: 9 }),
    );
    expect(noDowngrade.swaps).toEqual([]);
  });

  it('parses hybrid double-pips and nonland fixers accurately through physicalLastCutsInput and dslLastCutsInput', () => {
    const shredFreak = rtrCatalog.cards.find((card) => card.name === 'Rakdos Shred-Freak')!;
    const angel = rtrCatalog.cards.find((card) => card.name === 'Angel of Serenity')!;
    const keyrune = rtrCatalog.cards.find((card) => card.name === 'Azorius Keyrune')!;
    const plainsCards = rtrCatalog.cards.filter(
      (card) => !/\bLand\b/u.test(card.typeLine) && card.colors.length === 1 && card.colors[0] === 'W',
    );
    const blueCards = rtrCatalog.cards.filter(
      (card) => !/\bLand\b/u.test(card.typeLine) && card.colors.length === 1 && card.colors[0] === 'U',
    );

    const poolEntries = [
      ...plainsCards.slice(0, 10),
      ...blueCards.slice(0, 10),
      shredFreak,
      keyrune,
      angel,
    ].map((card, index) => ({
      physicalId: `${card.physicalId}-${String(index)}`,
      payload: card,
      facts: {
        name: card.name,
        colors: card.colors,
        manaValue: card.manaValue,
        type: (/\bCreature\b/iu.test(card.typeLine) ? 'creature' : 'noncreature-spell') as
          'creature' | 'noncreature-spell',
        score: 1,
      },
    }));

    // W/U deck playing Rakdos Shred-Freak ({B/R}{B/R}) and Angel of Serenity ({4}{W}{W}{W}) with Azorius Keyrune
    const deck: LimitedDeck<PrintedCardCatalogEntry> = {
      pool: poolEntries,
      selectedPhysicalIds: poolEntries.slice(0, 22).map((entry) => entry.physicalId),
      basics: { Plains: 8, Island: 7, Swamp: 1, Mountain: 1, Forest: 0 },
      minimumDeckSize: 40,
      suggestedBasicLands: 17,
    };

    const input = physicalLastCutsInput(deck, (card) => card);
    const parsedFreak = input.chosenCards.find((card) => card.name === 'Rakdos Shred-Freak')!;
    const parsedKeyrune = input.chosenCards.find((card) => card.name === 'Azorius Keyrune')!;
    const parsedAngel = input.leftovers.find((card) => card.name === 'Angel of Serenity')!;

    expect(parsedFreak.hybridPips).toEqual([
      ['B', 'R'],
      ['B', 'R'],
    ]);
    expect(parsedKeyrune.isManaFixer).toBe(true);
    expect(parsedKeyrune.produces).toEqual(['W', 'U']);
    expect(parsedAngel.pips?.W).toBe(3);

    const analysis = analyzeLastCuts(input);
    expect(analysis.mainColors).toEqual(['W', 'U']);
    // Rakdos Shred-Freak ({B/R}{B/R}) on 2 total B/R sources (< 4) is flagged as a double-pip splash trap!
    const splashFlag = analysis.flags.find((flag) => flag.kind === 'shaky-splash-sources');
    expect(splashFlag).toBeDefined();
    expect(splashFlag!.detail).toContain('Rakdos Shred-Freak');
    expect(analysis.swaps[0]!.outName).toBe('Rakdos Shred-Freak');

    // DSL input preserves hybrid pips from DslCard manaCost.
    const baseDsl = openSealed(EXAMPLE_CARDS, 'hybrid-pip-dsl-seed');
    const hybridCard: DslCard = {
      ...baseDsl.pool.find((card) => card.kind === 'creature')!,
      id: 'test-hybrid-card',
      name: 'Hybrid Knight',
      colors: ['W', 'U'],
      manaCost: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, hybrid: { 'W/U': 2 } },
    };
    const dslBuild: SealedBuild = {
      ...baseDsl,
      pool: [...baseDsl.pool, hybridCard],
      chosen: [...baseDsl.chosen.slice(0, 22), baseDsl.pool.length],
    };
    const dslInput = dslLastCutsInput(dslBuild, deckFor(dslBuild));
    const parsedHybrid = dslInput.chosenCards.find((card) => card.name === 'Hybrid Knight');
    expect(parsedHybrid?.hybridPips).toEqual([
      ['W', 'U'],
      ['W', 'U'],
    ]);
  });
});

function LiveBuilderHarness({
  initial,
  onSuggestSpy,
}: {
  readonly initial: SealedBuild;
  readonly onSuggestSpy: () => void;
}): ReturnType<typeof createElement> {
  const [build, setBuild] = useState(initial);
  const deck = deckFor(build);
  return createElement(SealedBuilder, {
    build,
    deck,
    seed: 'last-cuts-test-seed',
    source: 'sealed',
    contextNote: 'Test sealed pool.',
    onToggle: (index: number): void => setBuild((cur) => toggle(cur, index)),
    onSuggest: (): void => {
      onSuggestSpy();
      setBuild((cur) => resuggestBasics(resuggest(cur)));
    },
    onClear: (): void => setBuild((cur) => ({ ...cur, chosen: [], basics: {} })),
    onAdjustBasics: (): void => undefined,
    onSuggestBasics: (): void => setBuild(resuggestBasics),
    onApplySwap: (swap: SealedSwap): void => setBuild((cur) => applySealedSwap(cur, swap)),
    onPlay: (): void => undefined,
  });
}

describe('LastCutsPanel inside SealedBuilder', () => {
  it('preserves manual user edits until Apply is clicked and opens concrete swaps in Compare a swap', () => {
    const base = openSealed(EXAMPLE_CARDS, 'last-cuts-ui-seed');
    // Add 2 extra pool cards so the player has manual edits above 40 cards.
    const unchosen = base.pool.map((_, index) => index).filter((index) => !base.chosen.includes(index));
    const edited: SealedBuild = {
      ...base,
      chosen: [...base.chosen, unchosen[0]!, unchosen[1]!].sort((a, b) => a - b),
    };
    const onSuggestSpy = vi.fn();

    render(createElement(LiveBuilderHarness, { initial: edited, onSuggestSpy }));

    // Closed by default and user edits remain intact.
    const toggleBtn = screen.getByRole('button', { name: new RegExp(LAST_CUTS_LABEL, 'i') });
    expect((toggleBtn as { getAttribute(name: string): string | null }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(onSuggestSpy).not.toHaveBeenCalled();

    // Open Last Cuts to 40 disclosure.
    fireEvent.click(toggleBtn);
    const region = screen.getByRole('region', { name: LAST_CUTS_LABEL });
    expect(within(region).getByText(EDITS_PRESERVED_NOTE)).toBeTruthy();
    expect(within(region).getByText(/42\/40/)).toBeTruthy();

    // Click a leftover swap shortlist button -> opens Compare a swap (#699) directly with both sides pre-selected!
    const compareButtons = within(region).getAllByRole('button', {
      name: new RegExp(`^${COMPARE_THIS_SWAP_LABEL}:`, 'i'),
    });
    expect(compareButtons.length).toBeGreaterThan(0);
    fireEvent.click(compareButtons[0]!);

    const swapToggle = screen.getByRole('button', { name: COMPARE_SWAP_LABEL });
    expect((swapToggle as { getAttribute(name: string): string | null }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    const outSelect = screen.getByRole('combobox', { name: SWAP_OUT_LABEL }) as { readonly value: string };
    const inSelect = screen.getByRole('combobox', { name: SWAP_IN_LABEL }) as { readonly value: string };
    expect(outSelect.value).not.toBe('');
    expect(inSelect.value).not.toBe('');
    // Still non-destructive: user edits have not been overwritten.
    expect(onSuggestSpy).not.toHaveBeenCalled();

    // Re-open Last Cuts and explicitly apply the 40-card suggestion.
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LAST_CUTS_LABEL, 'i') }));
    fireEvent.click(screen.getByRole('button', { name: APPLY_SUGGESTED_40_LABEL }));
    expect(onSuggestSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/40\/40 legal/)).toBeTruthy();
  });
});
