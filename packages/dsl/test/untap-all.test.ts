import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '../src';

const toArms = (effect: Record<string, unknown>): CardInput =>
  ({
    kind: 'instant',
    id: 'to-arms-probe',
    name: 'To Arms!',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    effects: [{ kind: 'untapPermanent', target: { kind: 'noTarget' }, ...effect }],
  }) as unknown as CardInput;

describe('Untap all creatures you control', () => {
  it('prints To Arms! first sentence', () => {
    const card = parseCard(
      toArms({ scope: 'permanentsYouControl', scopeFilter: { cardTypes: ['creature'] } }),
    );
    expect(renderOracleText(card)).toBe('Untap all creatures you control.');
  });

  it('refuses a region of the board with no filter saying which permanents', () => {
    expect(safeParseCard(toArms({ scope: 'permanentsYouControl' })).ok).toBe(false);
  });

  it('refuses a scope other than your own permanents', () => {
    expect(
      safeParseCard(toArms({ scope: 'permanentsOpponentsControl', scopeFilter: { cardTypes: ['creature'] } }))
        .ok,
    ).toBe(false);
  });

  it('refuses a slot that names nobody when no group sits beside it', () => {
    expect(safeParseCard(toArms({})).ok).toBe(false);
  });
});
