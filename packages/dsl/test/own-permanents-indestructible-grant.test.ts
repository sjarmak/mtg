import { describe, expect, it } from 'vitest';
import { safeParseCard, validateCard, type CardInput } from '@mtg/dsl';

const grant = (extra: Record<string, unknown> = {}) => ({
  kind: 'grantKeywordUntilEndOfTurn',
  keyword: 'indestructible',
  target: { kind: 'noTarget' },
  scope: 'permanentsYouControl',
  ...extra,
});

const spellWith = (effect: object): CardInput =>
  ({
    kind: 'instant',
    id: 'own-indestructible-grant',
    name: 'Shelter',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { W: 1 },
    colors: ['W'],
    effects: [effect],
  }) as unknown as CardInput;

describe('an unfiltered indestructible grant over the permanents you control', () => {
  it('validates as the printed sentence', () => {
    const parsed = safeParseCard(spellWith(grant()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(validateCard(parsed.card)).toEqual([]);
  });

  it.each([
    ['hexproof alone', { keyword: 'hexproof' }],
    ['flying alone', { keyword: 'flying' }],
    ['haste alone', { keyword: 'haste' }],
    ['a second keyword with indestructible first', { additionalKeywords: ['hexproof'] }],
    ['the pair with indestructible first', { additionalKeywords: ['indestructible'] }],
    ['an excluded source', { excludeSource: true }],
  ])('keeps refusing %s', (_label, extra) => {
    expect(safeParseCard(spellWith(grant(extra))).ok).toBe(false);
  });

  it('accepts the unfiltered indestructible grant inside a charm mode', () => {
    const charm = {
      ...spellWith(grant()),
      effects: [],
      modes: [
        { effects: [grant()] },
        { effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }] },
      ],
    };
    const parsed = safeParseCard(charm);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(validateCard(parsed.card)).toEqual([]);
  });

  it('keeps the hexproof and indestructible pair valid', () => {
    expect(
      safeParseCard(spellWith(grant({ keyword: 'hexproof', additionalKeywords: ['indestructible'] }))).ok,
    ).toBe(true);
  });
});
