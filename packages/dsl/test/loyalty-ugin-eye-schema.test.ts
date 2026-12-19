import { describe, expect, it } from 'vitest';
import { safeParseCard } from '../src/index';

const BASE = {
  kind: 'instant',
  id: 'eye-schema',
  name: 'Eye Schema',
  rarity: 'common',
  manaCost: {},
  set: { code: 'TST', collectorNumber: 999 },
};

describe('optional permanent exile cardinality', () => {
  it('accepts zero-or-one permanent exile without admitting multiple permanents or unrelated effects', () => {
    const exile = { kind: 'exileTarget', target: { kind: 'targetPermanent', count: 1 } };
    expect(safeParseCard({ ...BASE, effects: [exile] }).ok).toBe(true);
    for (const effect of [
      { ...exile, target: { ...exile.target, count: 2 } },
      { kind: 'destroyPermanent', target: exile.target },
      { kind: 'tapPermanent', target: exile.target },
      { kind: 'untapPermanent', target: exile.target },
    ]) {
      const parsed = safeParseCard({ ...BASE, effects: [effect] });
      expect(parsed.ok).toBe(false);
      if (!parsed.ok)
        expect(
          parsed.violations.some((v) => v.code === 'ILLEGAL_TARGET_COUNT'),
          JSON.stringify(parsed.violations),
        ).toBe(true);
    }
  });

  it('keeps any-number searches outside count, quota, destination and searching-seat combinations', () => {
    const search = {
      kind: 'searchLibrary',
      filter: {},
      destination: 'exile',
      anyNumber: true,
      castFoundWithoutManaUntilEndOfTurn: true,
    };
    expect(safeParseCard({ ...BASE, effects: [search] }).ok).toBe(true);
    for (const change of [
      { count: 2 },
      { destination: 'sourceLinkedExile' },
      { destination: 'libraryTop' },
      { destination: 'hand' },
      { searcher: 'eachPlayer' },
      {
        filterQuotas: [
          { filter: {}, count: 1 },
          { filter: {}, count: 1 },
        ],
      },
    ])
      expect(safeParseCard({ ...BASE, effects: [{ ...search, ...change }] }).ok).toBe(false);
  });
});
