// @vitest-environment jsdom
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { GroupingFacts } from '../../src/routes/deck/grouping';
import { DraftPackSurface } from '../../src/routes/draft/DraftPack';
import type { DraftCardPresentation, DraftCardRating } from '../../src/routes/draft/DraftPack';
import {
  FORMAT_STRENGTH_LABEL,
  formatStrengthCue,
  POOL_FIT_LABEL,
  poolFitCue,
} from '../../src/routes/draft/pick-cues';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function fact(overrides: Partial<GroupingFacts> & { readonly name: string }): GroupingFacts {
  return {
    manaValue: 3,
    colorIdentity: 'W',
    typeLine: 'Creature — Soldier',
    rarity: 'common',
    ...overrides,
  };
}

describe('formatStrengthCue', () => {
  it('labels ranked cards with their source and build-around gap honestly', () => {
    const cue = formatStrengthCue({ value: 3.1, source: 'our evaluator', buildAround: 3.8 });
    expect(cue.badge).toBe('3.1/5');
    expect(cue.tier).toBe('solid');
    expect(cue.reason).toContain('3.8/5 built around');
    expect(cue.reason).toContain('our evaluator');
  });

  it('distinguishes unranked set from card missing from a staged source', () => {
    const missingCard = formatStrengthCue({ value: null, source: 'Forge Limited ranking' });
    expect(missingCard.tier).toBe('unranked');
    expect(missingCard.reason).toContain('Not ranked for this card');

    const unrankedSet = formatStrengthCue(null);
    expect(unrankedSet.tier).toBe('unranked');
    expect(unrankedSet.reason).toContain('No ranking staged');
  });
});

describe('poolFitCue', () => {
  it('stays neutral (Open) during early picks so it never forces color lock-in', () => {
    const candidate = fact({ name: 'Red Dragon', colorIdentity: 'R', manaValue: 5 });
    const earlyPool = [
      fact({ name: 'White Knight', colorIdentity: 'W', manaValue: 2 }),
      fact({ name: 'White Cleric', colorIdentity: 'W', manaValue: 2 }),
    ];
    const cue = poolFitCue(candidate, earlyPool);
    expect(cue.level).toBe('neutral');
    expect(cue.badge).toBe('Open');
    expect(cue.reason).toContain('stay open');
  });

  it('treats a 2nd color as Flexible when the pool only has one main color so far', () => {
    const candidate = fact({ name: 'Blue Drake', colorIdentity: 'U', manaValue: 3 });
    const monoWhitePool = [
      fact({ name: 'W1', colorIdentity: 'W', manaValue: 2 }),
      fact({ name: 'W2', colorIdentity: 'W', manaValue: 3 }),
      fact({ name: 'W3', colorIdentity: 'W', manaValue: 4 }),
    ];
    const cue = poolFitCue(candidate, monoWhitePool);
    expect(cue.level).toBe('flexible');
    expect(cue.badge).toBe('Flexible');
    expect(cue.reason).toContain('Blue');
  });

  it('rewards on-color curve/creature gap-fillers and frames off-color cards as pivots/splashes', () => {
    const wuPool = [
      fact({ name: 'W1', colorIdentity: 'W', manaValue: 4, typeLine: 'Instant' }),
      fact({ name: 'W2', colorIdentity: 'W', manaValue: 5, typeLine: 'Sorcery' }),
      fact({ name: 'W3', colorIdentity: 'W', manaValue: 4, typeLine: 'Enchantment' }),
      fact({ name: 'U1', colorIdentity: 'U', manaValue: 4, typeLine: 'Instant' }),
      fact({ name: 'U2', colorIdentity: 'U', manaValue: 5, typeLine: 'Creature — Sphinx' }),
      fact({ name: 'U3', colorIdentity: 'U', manaValue: 4, typeLine: 'Sorcery' }),
    ];

    const earlyDrop = poolFitCue(fact({ name: 'Two Drop', colorIdentity: 'W', manaValue: 2 }), wuPool);
    expect(earlyDrop.level).toBe('high');
    expect(earlyDrop.badge).toBe('Strong fit');
    expect(earlyDrop.reason).toContain('early-curve gap');

    const offColorBomb = poolFitCue(fact({ name: 'Green Hydra', colorIdentity: 'G', manaValue: 5 }), wuPool);
    expect(offColorBomb.level).toBe('stretch');
    expect(offColorBomb.badge).toBe('Pivot / splash');
    expect(offColorBomb.reason).toContain('pivot');

    const colorless = poolFitCue(fact({ name: 'Relic Golem', colorIdentity: '', manaValue: 3 }), wuPool);
    expect(colorless.level).toBe('high');
    expect(colorless.reason).toContain('Colorless');
  });
});

interface MockCard {
  readonly id: string;
  readonly name: string;
  readonly colorIdentity: string;
  readonly manaValue: number;
  readonly typeLine: string;
}

function mockPresentation(
  ratingOf?: (card: MockCard) => DraftCardRating | null,
): DraftCardPresentation<MockCard> {
  return {
    keyOf: (card) => card.id,
    nameOf: (card) => card.name,
    groupingFactsOf: (card) => ({
      name: card.name,
      manaValue: card.manaValue,
      colorIdentity: card.colorIdentity,
      typeLine: card.typeLine,
      rarity: 'common',
    }),
    stripFactsOf: (card, key) => ({
      key,
      name: card.name,
      manaCost: '{2}',
      colorIdentity: card.colorIdentity,
      copies: 1,
    }),
    orderPack: (cards) => cards.map((card, index) => ({ card, index })),
    renderFace: (card, options): ReactElement =>
      h('button', { key: options.key ?? card.id, onClick: options.onSelect, type: 'button' }, card.name),
    ...(ratingOf === undefined ? {} : { ratingOf }),
  };
}

describe('DraftPackSurface separated Strength vs Fit cues', () => {
  it('shows Strength in this format and Fit with your picks separately in pack slots and rail', () => {
    const pool: readonly MockCard[] = [
      { id: 'p1', name: 'P1', colorIdentity: 'W', manaValue: 3, typeLine: 'Creature' },
      { id: 'p2', name: 'P2', colorIdentity: 'W', manaValue: 4, typeLine: 'Creature' },
      { id: 'p3', name: 'P3', colorIdentity: 'U', manaValue: 3, typeLine: 'Instant' },
      { id: 'p4', name: 'P4', colorIdentity: 'U', manaValue: 4, typeLine: 'Creature' },
    ];
    const packCards: readonly MockCard[] = [
      { id: 'c1', name: 'White Flyer', colorIdentity: 'W', manaValue: 2, typeLine: 'Creature' },
      { id: 'c2', name: 'Red Bomb', colorIdentity: 'R', manaValue: 5, typeLine: 'Creature' },
    ];
    const ratingOf = (card: MockCard): DraftCardRating => ({
      value: card.id === 'c2' ? 4.6 : 3.2,
      source: '17lands measured human play',
    });

    render(
      h(DraftPackSurface<MockCard>, {
        draft: { picks: { length: pool.length } },
        next: { round: 1, pickNumber: 5, packSize: packCards.length, cards: packCards },
        pool,
        onPick: (): void => undefined,
        onNewDraft: (): void => undefined,
        presentation: mockPresentation(ratingOf),
      }),
    );

    const pack = screen.getByRole('group', { name: 'Draft pack 1, pick 5' });
    expect(within(pack).getByText('3.2/5')).toBeTruthy();
    expect(within(pack).getByText('4.6/5')).toBeTruthy();
    expect(within(pack).getByText('Strong fit')).toBeTruthy();
    expect(within(pack).getByText('Pivot / splash')).toBeTruthy();

    // Selecting Red Bomb displays both separated cues with reasons in the rail
    fireEvent.click(within(pack).getByRole('button', { name: 'Red Bomb' }));
    expect(screen.getByText(FORMAT_STRENGTH_LABEL)).toBeTruthy();
    expect(screen.getByText('17lands measured human play: 4.6/5')).toBeTruthy();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Pivot / splash`)).toBeTruthy();
  });

  it('keeps Fit with your picks available without calling ratingOf when ratings are hidden', () => {
    const ratingOf = vi.fn((): DraftCardRating => ({ value: 3.5, source: 'Forge Limited ranking' }));
    const packCards: readonly MockCard[] = [
      { id: 'c1', name: 'White Flyer', colorIdentity: 'W', manaValue: 2, typeLine: 'Creature' },
    ];
    render(
      h(DraftPackSurface<MockCard>, {
        draft: { picks: { length: 0 } },
        next: { round: 1, pickNumber: 1, packSize: 1, cards: packCards },
        pool: [],
        onPick: (): void => undefined,
        onNewDraft: (): void => undefined,
        presentation: mockPresentation(ratingOf),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Hide ratings' }));
    ratingOf.mockClear();

    const pack = screen.getByRole('group', { name: 'Draft pack 1, pick 1' });
    fireEvent.click(within(pack).getByRole('button', { name: 'White Flyer' }));
    expect(ratingOf).not.toHaveBeenCalled();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Open`)).toBeTruthy();
  });
});
