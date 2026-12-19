import { describe, expect, it } from 'vitest';
import { CardFilterSchema } from '@mtg/dsl';
import { forgeFilteredTargets, forgeSearchType, forgeSearchTypeUnion } from '../src/vocabulary-map';

describe('closed printed historic filter export', () => {
  it('preserves the exact Historic spelling in printed search positions', () => {
    const filter = CardFilterSchema.parse({ historic: true });
    expect(forgeSearchType(filter)).toBe('Card.Historic');
    expect(forgeSearchTypeUnion(filter)).toBe('Card.Historic');
    expect(forgeSearchType(filter, 'YouOwn')).toBe('Card.Historic+YouOwn');
    expect(forgeSearchTypeUnion(filter, 'YouOwn')).toBe('Card.Historic+YouOwn');
  });

  it('refuses unsupported Historic compounds rather than discarding their constraints', () => {
    for (const fields of [
      { cardTypes: ['artifact'] },
      { excludeCardTypes: ['land'] },
      { supertypes: ['legendary'] },
      { subtypes: ['Saga'] },
      { colors: ['U'] },
      { colorless: true },
      { keywords: ['flying'] },
      { names: ['Other Selection'] },
      { maxManaValue: 3 },
      { manaValue: 3 },
    ]) {
      const filter = CardFilterSchema.parse({ historic: true, ...fields });
      expect(forgeSearchType(filter)).toBeNull();
      expect(forgeSearchTypeUnion(filter, 'YouOwn')).toBeNull();
    }
  });

  it('refuses the printed predicate at every live target export mode', () => {
    const filter = CardFilterSchema.parse({ historic: true });
    for (const base of ['Card', 'Creature', 'Permanent'])
      for (const mode of ['base', 'qualifier'] as const)
        expect(forgeFilteredTargets(base, { ...filter, keywords: undefined }, mode)).toBeNull();
    expect(forgeFilteredTargets('Card', { colors: ['U'] }, 'qualifier')).toEqual(['Card.Blue']);
    expect(forgeSearchType({ cardTypes: ['artifact'] })).toBe('Artifact');
  });
});
