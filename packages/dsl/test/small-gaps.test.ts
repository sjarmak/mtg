import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

const spell = (effects: unknown[]) =>
  parseCard({
    kind: 'instant',
    id: 'tst-small',
    name: 'Test Small',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { R: 1 },
    colors: ['R'],
    effects,
  } as never);

describe('M10 small gaps', () => {
  it('prints Panic Attack', () => {
    const card = spell([{ kind: 'cantBlockThisTurn', target: { kind: 'targetCreature', count: 3 } }]);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe("Up to three target creatures can't block this turn.");
  });

  it('prints Regenerate', () => {
    const card = spell([{ kind: 'regeneratePermanent', target: { kind: 'targetCreature' } }]);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe('Regenerate target creature.');
  });
});
