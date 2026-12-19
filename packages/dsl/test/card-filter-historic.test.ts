import { describe, expect, it } from 'vitest';
import { CardFilterSchema, TargetFilterSchema } from '@mtg/dsl';

describe('historic is an exact printed-card quality', () => {
  it('admits only the true literal and leaves live targets unchanged', () => {
    for (const filter of [
      { historic: true },
      { historic: true, cardTypes: ['land'] },
      { anyOf: [{ historic: true }, { colors: ['G'] }] },
    ])
      expect(CardFilterSchema.safeParse(filter).success).toBe(true);
    for (const filter of [
      { historic: false },
      { historic: 'true' },
      { Historic: true },
      { historic: true, anyOf: [{ colors: ['G'] }, { cardTypes: ['land'] }] },
    ])
      expect(CardFilterSchema.safeParse(filter).success).toBe(false);
    expect(TargetFilterSchema.safeParse({ historic: true }).success).toBe(false);
  });
});
