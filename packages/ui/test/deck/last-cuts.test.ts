// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import type { Color } from '@mtg/dsl';
import { analyzeLastCuts } from '../../src/routes/deck/last-cuts';
import type { LastCutsCard, LastCutsInput } from '../../src/routes/deck/last-cuts';
import {
  APPLY_SUGGESTED_40_LABEL,
  COMPARE_THIS_SWAP_LABEL,
  EDITS_PRESERVED_NOTE,
  LAST_CUTS_LABEL,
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

function spellCard(
  id: string,
  name: string,
  manaValue: number,
  colors: readonly Color[],
  options: { readonly creature?: boolean; readonly rating?: number | null } = {},
): LastCutsCard {
  return {
    id,
    name,
    manaValue,
    isLand: false,
    isCreature: options.creature ?? true,
    colors,
    produces: [],
    rating: options.rating ?? 2.8,
    ratingSource: 'simulated bot play',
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
