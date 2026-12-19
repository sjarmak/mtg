import { describe, expect, it } from 'vitest';
import { safeParseCard, validateCard, type CardInput } from '../src';

const counter = (unlessCost: object, manaCost: object = { U: 1 }): CardInput =>
  ({
    kind: 'instant',
    id: 'negative-pip-probe',
    name: 'Negative Pip Probe',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost,
    colors: ['U'],
    effects: [{ kind: 'counterSpell', unlessCost }],
  }) as unknown as CardInput;

describe('colored mana symbols are non-negative (CR 107.4)', () => {
  it('accepts the baseline card, so a rejection below is about the pip', () => {
    expect(safeParseCard(counter({ generic: 2 })).ok).toBe(true);
    expect(safeParseCard(counter({ generic: 2, W: 0 })).ok).toBe(true);
  });
  it.each(['W', 'U', 'B', 'R', 'G'])('rejects %s = -1 in a spell cost and in an unless cost', (pip) => {
    expect(safeParseCard(counter({ generic: 2, [pip]: -1 })).ok).toBe(false);
    expect(safeParseCard(counter({ generic: 2 }, { U: 1, [pip]: -1 })).ok).toBe(false);
    expect(validateCard(counter({ generic: 2, [pip]: -1 })).map((found) => found.code)).toContain(
      'MANA_COST_NEGATIVE',
    );
  });
});
