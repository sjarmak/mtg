import { describe, expect, it } from 'vitest';
import { CardFilterSchema, parseCard, validateCard } from '@mtg/dsl';

describe('exact printed colorlessness', () => {
  it('is an explicit true literal, independent of other printed qualities', () => {
    for (const filter of [
      { colorless: true },
      { colorless: true, cardTypes: ['artifact'] },
      { anyOf: [{ colorless: true }, { colors: ['G'] }] },
    ])
      expect(CardFilterSchema.safeParse(filter).success).toBe(true);
    for (const filter of [
      { colors: [] },
      { colorless: false },
      { colorless: 'true' },
      { colorless: true, colors: ['G'] },
      { anyOf: [{ colorless: true, colors: ['G'] }, { cardTypes: ['land'] }] },
      { colorless: true, excludeColors: ['G'] },
      { colorLess: true },
    ])
      expect(CardFilterSchema.safeParse(filter).success).toBe(false);
    expect(CardFilterSchema.safeParse({}).success).toBe(true);
    expect(CardFilterSchema.safeParse({ colors: ['G', 'U'] }).success).toBe(true);
  });

  it('permits explicit Then only on the optional reveal ordered-bottom single-card profile', () => {
    const effect = {
      kind: 'selectFromTopLibrary',
      count: 5,
      filter: { colorless: true },
      optional: true,
      reveal: true,
      destination: 'hand',
      rest: 'bottom',
      printedThenPut: true,
    };
    const card = (patch: Record<string, unknown>) =>
      parseCard({
        kind: 'sorcery',
        id: 'colorless-probe',
        name: 'Colorless Probe',
        rarity: 'common',
        set: { code: 'REF', collectorNumber: 1 },
        colors: ['G'],
        manaCost: { G: 1 },
        effects: [{ ...effect, ...patch }],
      });
    expect(validateCard(card({}))).toEqual([]);
    expect(() => card({ printedThenPut: false })).toThrow();
    for (const patch of [
      { take: 2 },
      { ifNoneTaken: 'drawCard' },
      { rest: 'graveyard' },
      { rest: 'randomBottom' },
      { revealAll: true },
      { grislySalvageProfile: true },
      { optional: false, reveal: false, filter: {} },
      { filter: {} },
    ])
      expect(() => card(patch)).toThrow(/EFFECT_CONDITION_INVALID/u);
  });
});
