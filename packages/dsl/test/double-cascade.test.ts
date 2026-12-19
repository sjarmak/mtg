import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';

function creature(keywordAbilities: readonly object[]): CardInput {
  return {
    kind: 'creature',
    id: 'tst-double-cascade',
    name: 'Twin Scout',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 3 },
    manaCost: { generic: 5 },
    colors: [],
    power: 2,
    toughness: 2,
    keywords: ['haste'],
    keywordAbilities,
  } as unknown as CardInput;
}

describe('two cascade abilities on one card', () => {
  it('accepts a second cascade and prints both on one line', () => {
    const parsed = safeParseCard(creature([{ kind: 'cascade' }, { kind: 'cascade' }]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(renderOracleText(parsed.card)).toBe('Haste\nCascade, cascade');
  });

  it('still rejects a repeated keyword that is not cascade', () => {
    expect(safeParseCard(creature([{ kind: 'persist' }, { kind: 'persist' }])).ok).toBe(false);
  });

  it('rejects cascade on a land', () => {
    const land = {
      kind: 'land',
      id: 'tst-cascade-land',
      name: 'Odd Land',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 4 },
      producesMana: ['G'],
      keywordAbilities: [{ kind: 'cascade' }],
    } as unknown as CardInput;
    expect(safeParseCard(land).ok).toBe(false);
  });
});
