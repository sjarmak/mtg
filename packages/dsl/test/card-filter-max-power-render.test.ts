import { describe, expect, it } from 'vitest';
import type { CardFilter } from '../src/index';
import { cardFilterPhrase, renderEffect } from '../src/oracle';
import { CardEffectSchema } from '../src/effects';

const phrase = (filter: CardFilter) => cardFilterPhrase(filter);
const search = (filter: CardFilter, count?: number) =>
  renderEffect(
    CardEffectSchema.parse({
      kind: 'searchLibrary',
      filter,
      ...(count === undefined ? {} : { count }),
      destination: 'hand',
    }),
    'Probe',
  );

describe('a card filter bounded by power', () => {
  it('prints a trailing clause after the noun, singular and plural', () => {
    expect(phrase({ cardTypes: ['creature'], maxPower: 2 })).toBe('a creature card with power 2 or less');
    expect(search({ cardTypes: ['creature'], maxPower: 2 }, 2)).toBe(
      'Search your library for up to two creature cards with power 2 or less, put them into your hand, then shuffle.',
    );
  });

  it('prints power zero rather than dropping the bound', () => {
    expect(phrase({ cardTypes: ['creature'], maxPower: 0 })).toBe('a creature card with power 0 or less');
  });

  it('joins a mana-value bound with and, keeping the name and keyword clauses in place', () => {
    expect(phrase({ cardTypes: ['creature'], maxManaValue: 3, maxPower: 2 })).toBe(
      'a creature card with mana value 3 or less and power 2 or less',
    );
    expect(phrase({ cardTypes: ['creature'], manaValue: 3, maxPower: 2 })).toBe(
      'a creature card with mana value 3 and power 2 or less',
    );
    expect(
      phrase({ cardTypes: ['creature'], names: ['Probe Hawk'], maxPower: 2, keywords: ['flying'] }),
    ).toBe('a creature card named Probe Hawk with power 2 or less with flying');
  });

  it('leaves filters without the bound unchanged, and keeps whole-filter alternatives', () => {
    expect(phrase({ cardTypes: ['creature'], maxManaValue: 3 })).toBe(
      'a creature card with mana value 3 or less',
    );
    expect(phrase({ anyOf: [{ cardTypes: ['creature'], maxPower: 2 }, { cardTypes: ['land'] }] })).toBe(
      'a creature card with power 2 or less or a land card',
    );
  });
});
