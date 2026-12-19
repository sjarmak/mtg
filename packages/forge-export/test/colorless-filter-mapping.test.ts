import { describe, expect, it } from 'vitest';
import { CardFilterSchema } from '@mtg/dsl';
import { forgeFilteredTargets, forgeSearchType, forgeSearchTypeUnion } from '../src/vocabulary-map';

describe('printed colorless filter export', () => {
  it('preserves the predicate in single, union and qualified positions', () => {
    const filter = CardFilterSchema.parse({ colorless: true });
    expect(forgeSearchType(filter)).toBe('Card.Colorless');
    expect(forgeSearchTypeUnion(filter, 'YouOwn')).toBe('Card.Colorless+YouOwn');
    expect(forgeSearchTypeUnion({ cardTypes: ['artifact', 'creature'], colorless: true })).toBe(
      'Artifact.Colorless,Creature.Colorless',
    );
    expect(forgeSearchType({ cardTypes: ['artifact', 'creature'], colorless: true })).toBeNull();
    expect(forgeSearchTypeUnion({ anyOf: [{ colorless: true }, { colors: ['G'] }] })).toBe(
      'Card.Colorless,Card.Green',
    );
    expect(
      forgeSearchTypeUnion({ anyOf: [{ colorless: true, subtypes: ['Elf'] }, { cardTypes: ['land'] }] }),
    ).toBe('Card.Elf+Colorless,Land');
    expect(forgeSearchType({ colorless: true, maxManaValue: 3, excludeCardTypes: ['land'] })).toBe(
      'Card.Colorless+cmcLE3+nonLand',
    );
    expect(forgeSearchType({})).toBe('Card');
    expect(forgeSearchType({ colors: ['U'] })).toBe('Card.Blue');
  });

  it('refuses an unrepresentable branch rather than dropping it from the union', () => {
    for (const filter of [
      { colorless: true as const, manaValue: 3 },
      { colorless: true as const, names: ['Name, With Comma'] },
    ]) {
      expect(forgeSearchType(filter)).toBeNull();
      expect(forgeSearchTypeUnion(filter)).toBeNull();
      expect(forgeSearchTypeUnion({ anyOf: [filter, { cardTypes: ['artifact'] }] })).toBeNull();
    }
  });

  it('refuses the printed-only predicate at target-filter consumers instead of widening them', () => {
    for (const filter of [
      CardFilterSchema.parse({ colorless: true }),
      CardFilterSchema.parse({ colorless: true, cardTypes: ['artifact'] }),
      CardFilterSchema.parse({ anyOf: [{ colorless: true }, { colors: ['G'] }] }),
    ])
      for (const base of ['Card', 'Creature', 'Permanent'])
        for (const mode of ['base', 'qualifier'] as const)
          expect(forgeFilteredTargets(base, { ...filter, keywords: undefined }, mode)).toBeNull();
    expect(forgeFilteredTargets('Card', { colors: ['U'] }, 'qualifier')).toEqual(['Card.Blue']);
  });
});
