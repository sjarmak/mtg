import { describe, expect, it } from 'vitest';
import type { CardInput, Effect } from '../src/index';
import { validateCard } from '../src/index';
import { CardFilterSchema } from '../src/effects';

function sorceryInput(effects: readonly Effect[]): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-max-power-probe',
    name: 'Max Power Probe',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 9 },
    manaCost: { G: 1 },
    colors: ['G'],
    subtypes: [],
    supertypes: [],
    keywords: [],
    abilities: [],
    effects: [...effects],
  } as CardInput;
}

function searchFor(filter: Record<string, unknown>): CardInput {
  return sorceryInput([
    { kind: 'searchLibrary', filter, count: 1, reveal: true, destination: 'hand' } as Effect,
  ]);
}

describe('CardFilter.maxPower schema', () => {
  it('takes an integer ceiling from zero to sixteen, at the top level and inside anyOf', () => {
    for (const maxPower of [0, 1, 2, 3, 16]) {
      expect(CardFilterSchema.safeParse({ cardTypes: ['creature'], maxPower }).success).toBe(true);
    }
    expect(
      CardFilterSchema.safeParse({ anyOf: [{ maxPower: 2, subtypes: ['Elf'] }, { names: ['Bear'] }] })
        .success,
    ).toBe(true);
  });

  it.each([2.5, -1, 17, Number.NaN, Number.POSITIVE_INFINITY, '2', null, [2], { value: 2 }])(
    'refuses %j as a ceiling',
    (maxPower) => {
      expect(CardFilterSchema.safeParse({ cardTypes: ['creature'], maxPower }).success).toBe(false);
      expect(CardFilterSchema.safeParse({ anyOf: [{ maxPower }, { names: ['Bear'] }] }).success).toBe(false);
    },
  );

  it('still refuses an alternative that carries no quality and a sibling beside anyOf', () => {
    expect(CardFilterSchema.safeParse({ anyOf: [{}, { maxPower: 2 }] }).success).toBe(false);
    expect(
      CardFilterSchema.safeParse({ maxPower: 2, anyOf: [{ names: ['A'] }, { names: ['B'] }] }).success,
    ).toBe(false);
  });
});

describe('CardFilter.maxPower validation', () => {
  it('accepts a creature filter, an unstated type filter and a creature among several types', () => {
    expect(validateCard(searchFor({ cardTypes: ['creature'], maxPower: 2 }))).toEqual([]);
    expect(validateCard(searchFor({ maxPower: 2 }))).toEqual([]);
    expect(validateCard(searchFor({ cardTypes: ['creature', 'artifact'], maxPower: 2 }))).toEqual([]);
    expect(validateCard(searchFor({ excludeCardTypes: ['land'], maxPower: 2 }))).toEqual([]);
  });

  it.each([
    { cardTypes: ['land'], maxPower: 2 },
    { cardTypes: ['instant', 'sorcery'], maxPower: 0 },
    { excludeCardTypes: ['creature'], maxPower: 2 },
    { anyOf: [{ maxPower: 2, cardTypes: ['land'] }, { names: ['Bear'] }] },
    { anyOf: [{ names: ['Bear'] }, { maxPower: 2, excludeCardTypes: ['creature', 'land'] }] },
  ])('refuses a ceiling that rules creatures out: %j', (filter) => {
    const found = validateCard(searchFor(filter));
    expect(found.some((violation) => violation.code === 'ILLEGAL_CARD_FILTER')).toBe(true);
  });
});
