import { describe, expect, it } from 'vitest';
import {
  CANONICAL_BASIC_NAMES,
  LimitedDeckError,
  PACK_WARS_BASICS,
  PACK_WARS_BASICS_PER_COLOR,
  PACK_WARS_BOOSTER_SIZE,
  PACK_WARS_DECK_SIZE,
  PACK_WARS_TOTAL_BASICS,
  preparePackWarsDeck,
  toDeckRef,
  validateLimitedDeck,
} from '../src/index';
import type { LimitedCardFacts, PhysicalPoolCard } from '../src/index';

function booster(count: number): readonly PhysicalPoolCard<{ readonly name: string }>[] {
  return Array.from({ length: count }, (_unused, index) => ({
    physicalId: `pw-${String(index + 1)}`,
    payload: { name: `Booster Card ${String(index + 1)}` },
  }));
}

function factsFor(card: PhysicalPoolCard<{ readonly name: string }>): LimitedCardFacts {
  return {
    name: card.payload.name,
    colors: ['G'],
    manaValue: 2,
    type: 'creature',
    score: 3,
  };
}

describe('@mtg/limited Pack Wars', () => {
  it('prepares a legal 30-card deck from 15 booster cards and 3 of each basic land', () => {
    expect(PACK_WARS_BOOSTER_SIZE).toBe(15);
    expect(PACK_WARS_BASICS_PER_COLOR).toBe(3);
    expect(PACK_WARS_TOTAL_BASICS).toBe(15);
    expect(PACK_WARS_DECK_SIZE).toBe(30);

    const deck = preparePackWarsDeck(booster(15), factsFor);
    const report = validateLimitedDeck(deck);

    expect(report.legal).toBe(true);
    expect(report.cards).toBe(30);
    expect(report.draftedCards).toBe(15);
    expect(report.basicLands).toBe(15);
    expect(deck.basics).toEqual(PACK_WARS_BASICS);
    for (const basic of CANONICAL_BASIC_NAMES) {
      expect(deck.basics[basic]).toBe(3);
    }

    const ref = toDeckRef(deck, 'Pack Wars');
    const totalCount = ref.cards.reduce((sum, slot) => sum + slot.count, 0);
    expect(totalCount).toBe(30);
    for (const basic of CANONICAL_BASIC_NAMES) {
      expect(ref.cards.find((slot) => slot.name === basic)?.count).toBe(3);
    }
  });

  it('rejects a booster that does not contain 15 cards', () => {
    expect(() => preparePackWarsDeck(booster(14), factsFor)).toThrow(LimitedDeckError);
    expect(() => preparePackWarsDeck(booster(16), factsFor)).toThrow(LimitedDeckError);
  });
});
