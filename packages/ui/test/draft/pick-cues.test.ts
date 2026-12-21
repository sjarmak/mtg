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
  PICK_RECOMMENDATION_LABEL,
  pickRecommendationCue,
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

  it('distinguishes unsplashable heavy off-color costs as Pivot instead of Pivot / splash', () => {
    const rgPool: readonly GroupingFacts[] = [
      fact({ name: 'Red 1', colorIdentity: 'R', manaValue: 2 }),
      fact({ name: 'Red 2', colorIdentity: 'R', manaValue: 3 }),
      fact({ name: 'Red 3', colorIdentity: 'R', manaValue: 2 }),
      fact({ name: 'Green 1', colorIdentity: 'G', manaValue: 3 }),
      fact({ name: 'Green 2', colorIdentity: 'G', manaValue: 4 }),
      fact({ name: 'Green 3', colorIdentity: 'G', manaValue: 2 }),
    ];

    const singleSplash = poolFitCue(
      { ...fact({ name: 'Blue Splash', colorIdentity: 'U', manaValue: 4 }), manaCost: '{3}{U}' },
      rgPool,
    );
    expect(singleSplash.level).toBe('stretch');
    expect(singleSplash.badge).toBe('Pivot / splash');

    const doubleOffColor = poolFitCue(
      { ...fact({ name: 'Double Blue', colorIdentity: 'U', manaValue: 4 }), manaCost: '{2}{U}{U}' },
      rgPool,
    );
    expect(doubleOffColor.level).toBe('stretch');
    expect(doubleOffColor.badge).toBe('Pivot');
    expect(doubleOffColor.reason).toContain('requires pivoting, not a splash');

    const sharedDoubleOffColor = poolFitCue(
      { ...fact({ name: 'Boros Double White', colorIdentity: 'RW', manaValue: 3 }), manaCost: '{R}{W}{W}' },
      rgPool,
    );
    expect(sharedDoubleOffColor.level).toBe('stretch');
    expect(sharedDoubleOffColor.badge).toBe('Pivot');
    expect(sharedDoubleOffColor.reason).toContain('requires pivoting rather than splashing');

    const twoDistinctOffColors = poolFitCue(
      { ...fact({ name: 'Dimir Two-Color', colorIdentity: 'UB', manaValue: 2 }), manaCost: '{U}{B}' },
      rgPool,
    );
    expect(twoDistinctOffColors.level).toBe('stretch');
    expect(twoDistinctOffColors.badge).toBe('Pivot');

    const hybridWithMainColor = poolFitCue(
      { ...fact({ name: 'Izzet Hybrid', colorIdentity: 'UR', manaValue: 4 }), manaCost: '{2}{U/R}{U/R}' },
      rgPool,
    );
    expect(hybridWithMainColor.badge).toBe('Flexible');
  });
});

interface AttrLike {
  getAttribute(name: string): string | null;
}

const attr = (node: unknown, name: string): string | null => (node as AttrLike).getAttribute(name);

interface MockCard {
  readonly id: string;
  readonly name: string;
  readonly colorIdentity: string;
  readonly manaValue: number;
  readonly manaCost?: string;
  readonly typeLine: string;
}

describe('pickRecommendationCue', () => {
  it('stays open in early picks without distorting global ratings', () => {
    const rating: DraftCardRating = {
      value: 4.75,
      source: 'Draftmancer / CubeCobra Elo (Limited-calibrated)',
    };
    const candidate = {
      ...fact({ name: 'Inferno Titan', colorIdentity: 'R', manaValue: 6 }),
      manaCost: '{4}{R}{R}',
    };
    const rec = pickRecommendationCue(rating, candidate, [
      fact({ name: 'W1', colorIdentity: 'W', manaValue: 2 }),
    ]);
    expect(rec.delta).toBe(0);
    expect(rec.score).toBe(4.75);
    expect(rec.globalValue).toBe(4.75);
    expect(rec.badge).toBe('Rec 4.8');
    expect(rec.fit.badge).toBe('Open');
  });

  it('adjusts recommendations for pool fit while keeping global ratings separate and unmasked', () => {
    const wuPool: readonly GroupingFacts[] = [
      fact({ name: 'W1', colorIdentity: 'W', manaValue: 2 }),
      fact({ name: 'W2', colorIdentity: 'W', manaValue: 3 }),
      fact({ name: 'W3', colorIdentity: 'W', manaValue: 4 }),
      fact({ name: 'U1', colorIdentity: 'U', manaValue: 2 }),
      fact({ name: 'U2', colorIdentity: 'U', manaValue: 3 }),
      fact({ name: 'U3', colorIdentity: 'U', manaValue: 4 }),
    ];

    const titanRating: DraftCardRating = {
      value: 4.75,
      source: 'Draftmancer / CubeCobra Elo (Limited-calibrated)',
    };
    const titanRec = pickRecommendationCue(
      titanRating,
      { ...fact({ name: 'Inferno Titan', colorIdentity: 'R', manaValue: 6 }), manaCost: '{4}{R}{R}' },
      wuPool,
    );
    expect(titanRec.globalValue).toBe(4.75);
    expect(titanRec.score).toBeLessThan(4.75);
    expect(titanRec.fit.badge).toBe('Pivot');
    expect(titanRec.reason).toContain('4.8/5');

    const leakRating: DraftCardRating = {
      value: 2.64,
      source: 'Draftmancer / CubeCobra Elo (Limited-calibrated)',
    };
    const leakRec = pickRecommendationCue(
      leakRating,
      {
        ...fact({ name: 'Mana Leak', colorIdentity: 'U', manaValue: 2, typeLine: 'Instant' }),
        manaCost: '{1}{U}',
      },
      wuPool,
    );
    expect(leakRec.globalValue).toBe(2.64);
    expect(leakRec.score).toBeGreaterThan(2.64);
    expect(leakRec.fit.badge).toBe('Strong fit');
  });

  it('keeps unranked cards unranked instead of inventing a recommendation score', () => {
    const candidate = fact({ name: 'Mystery Relic', colorIdentity: '', manaValue: 3, typeLine: 'Artifact' });
    expect(pickRecommendationCue(null, candidate, []).score).toBeNull();
    expect(pickRecommendationCue({ value: null, source: 'Forge Limited ranking' }, candidate, []).badge).toBe(
      'Unranked',
    );
  });
});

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
      manaCost: card.manaCost ?? '{2}',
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

    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    ratingOf.mockClear();

    const pack = screen.getByRole('group', { name: 'Draft pack 1, pick 1' });
    fireEvent.click(within(pack).getByRole('button', { name: 'White Flyer' }));
    expect(ratingOf).not.toHaveBeenCalled();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Open`)).toBeTruthy();
  });

  it('switches cleanly between Global, Recs, and Off without distorting global ratings', () => {
    const pool: readonly MockCard[] = [
      { id: 'p1', name: 'P1', colorIdentity: 'W', manaValue: 2, typeLine: 'Creature' },
      { id: 'p2', name: 'P2', colorIdentity: 'W', manaValue: 3, typeLine: 'Creature' },
      { id: 'p3', name: 'P3', colorIdentity: 'W', manaValue: 4, typeLine: 'Creature' },
      { id: 'p4', name: 'P4', colorIdentity: 'U', manaValue: 2, typeLine: 'Creature' },
      { id: 'p5', name: 'P5', colorIdentity: 'U', manaValue: 3, typeLine: 'Instant' },
      { id: 'p6', name: 'P6', colorIdentity: 'U', manaValue: 4, typeLine: 'Creature' },
    ];
    const packCards: readonly MockCard[] = [
      {
        id: 'titan',
        name: 'Inferno Titan',
        colorIdentity: 'R',
        manaValue: 6,
        manaCost: '{4}{R}{R}',
        typeLine: 'Creature — Giant',
      },
      {
        id: 'leak',
        name: 'Mana Leak',
        colorIdentity: 'U',
        manaValue: 2,
        manaCost: '{1}{U}',
        typeLine: 'Instant',
      },
    ];
    const ratingOf = (card: MockCard): DraftCardRating => ({
      value: card.id === 'titan' ? 4.75 : 2.64,
      source: 'Draftmancer / CubeCobra Elo (Limited-calibrated)',
    });

    render(
      h(DraftPackSurface<MockCard>, {
        draft: { picks: { length: pool.length } },
        next: { round: 2, pickNumber: 1, packSize: packCards.length, cards: packCards },
        pool,
        onPick: (): void => undefined,
        onNewDraft: (): void => undefined,
        presentation: mockPresentation(ratingOf),
      }),
    );

    const modeGroup = screen.getByRole('group', { name: 'Ratings mode' });
    expect(attr(within(modeGroup).getByRole('button', { name: 'Global' }), 'aria-pressed')).toBe('true');

    const pack = screen.getByRole('group', { name: 'Draft pack 2, pick 1' });
    // Global shows true 0-5 global power ratings
    expect(within(pack).getByText('4.8/5')).toBeTruthy();
    expect(within(pack).getByText('2.6/5')).toBeTruthy();

    fireEvent.click(within(pack).getByRole('button', { name: 'Inferno Titan' }));
    expect(screen.getByText('Draftmancer / CubeCobra Elo (Limited-calibrated): 4.8/5')).toBeTruthy();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Pivot`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(`^${PICK_RECOMMENDATION_LABEL}:`))).toBeNull();

    // Switch to Recs: pack displays pool-adjusted recommendations separately, global rating stays 4.8/5 on tap
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'Recs' }));
    expect(attr(within(modeGroup).getByRole('button', { name: 'Recs' }), 'aria-pressed')).toBe('true');
    expect(within(pack).getByText('Rec 3.9')).toBeTruthy();
    expect(within(pack).getByText('Rec 3.0')).toBeTruthy();
    expect(screen.getByText('Draftmancer / CubeCobra Elo (Limited-calibrated): 4.8/5')).toBeTruthy();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Pivot`)).toBeTruthy();
    expect(screen.getByText(`${PICK_RECOMMENDATION_LABEL}: 3.9/5`)).toBeTruthy();

    // Pack sort in Recs puts higher pool-adjusted recommendation first without changing Global order
    const recButtons = within(pack)
      .getAllByRole('button')
      .map((btn) => (btn as unknown as { readonly textContent: string | null }).textContent);
    expect(recButtons).toEqual(['Inferno Titan', 'Mana Leak']);

    // Switch to Off: hides rating numbers and recommendations cleanly, keeping Fit with your picks
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'Off' }));
    expect(within(pack).queryByText(/\/5$/)).toBeNull();
    expect(within(pack).queryByText(/^Rec /)).toBeNull();
    expect(screen.queryByText(FORMAT_STRENGTH_LABEL)).toBeNull();
    expect(screen.queryByText(new RegExp(`^${PICK_RECOMMENDATION_LABEL}:`))).toBeNull();
    expect(screen.getByText(`${POOL_FIT_LABEL}: Pivot`)).toBeTruthy();
  });

  it('sorts pack cards by pool-adjusted score in Recs mode while Global sorts by raw global strength', () => {
    const pool: readonly MockCard[] = [
      { id: 'p1', name: 'P1', colorIdentity: 'W', manaValue: 2, typeLine: 'Creature' },
      { id: 'p2', name: 'P2', colorIdentity: 'W', manaValue: 3, typeLine: 'Creature' },
      { id: 'p3', name: 'P3', colorIdentity: 'W', manaValue: 4, typeLine: 'Creature' },
      { id: 'p4', name: 'P4', colorIdentity: 'U', manaValue: 2, typeLine: 'Creature' },
      { id: 'p5', name: 'P5', colorIdentity: 'U', manaValue: 3, typeLine: 'Instant' },
      { id: 'p6', name: 'P6', colorIdentity: 'U', manaValue: 4, typeLine: 'Creature' },
    ];
    const packCards: readonly MockCard[] = [
      {
        id: 'off-color',
        name: 'Double Red Rare',
        colorIdentity: 'R',
        manaValue: 4,
        manaCost: '{2}{R}{R}',
        typeLine: 'Creature',
      },
      {
        id: 'on-color',
        name: 'White Solid',
        colorIdentity: 'W',
        manaValue: 3,
        manaCost: '{2}{W}',
        typeLine: 'Creature',
      },
    ];
    const ratingOf = (card: MockCard): DraftCardRating => ({
      value: card.id === 'off-color' ? 3.8 : 3.5,
      source: 'our evaluator',
    });
    const sortedPresentation: DraftCardPresentation<MockCard> = {
      ...mockPresentation(ratingOf),
      orderPack: (cards, { ratingsShown }) => {
        if (!ratingsShown) return cards.map((card, index) => ({ card, index }));
        return cards
          .map((card, index) => ({ card, index }))
          .sort((a, b) => ratingOf(b.card).value! - ratingOf(a.card).value!);
      },
    };

    render(
      h(DraftPackSurface<MockCard>, {
        draft: { picks: { length: pool.length } },
        next: { round: 2, pickNumber: 2, packSize: packCards.length, cards: packCards },
        pool,
        onPick: (): void => undefined,
        onNewDraft: (): void => undefined,
        presentation: sortedPresentation,
      }),
    );

    const pack = screen.getByRole('group', { name: 'Draft pack 2, pick 2' });
    const namesInPack = (): readonly (string | null)[] =>
      within(pack)
        .getAllByRole('button')
        .map((btn) => (btn as unknown as { readonly textContent: string | null }).textContent);

    // Global: 3.8 Double Red Rare leads 3.5 White Solid
    expect(namesInPack()).toEqual(['Double Red Rare', 'White Solid']);

    // Recs: 3.5 + 0.4 = 3.9 White Solid leads 3.8 - 0.9 = 2.9 Double Red Rare
    fireEvent.click(screen.getByRole('button', { name: 'Recs' }));
    expect(namesInPack()).toEqual(['White Solid', 'Double Red Rare']);
  });
});
