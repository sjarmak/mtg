import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

export const incinerate = (rider: object = { onlyIfDealtDamage: true }, first: object = {}) =>
  ({
    kind: 'instant',
    id: 'tst-incinerate',
    name: 'Incinerate',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 7 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    effects: [
      { kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' }, ...first },
      { kind: 'cantBeRegeneratedThisTurn', target: { kind: 'thatCreature' }, ...rider },
    ],
  }) as never;

describe('Incinerate', () => {
  it('prints the damage and the rider about a creature dealt damage this way', () => {
    expect(renderOracleText(parseCard(incinerate()))).toBe(
      "Incinerate deals 3 damage to any target. A creature dealt damage this way can't be regenerated this turn.",
    );
  });

  it("prints the plain referent wording when the rider doesn't depend on damage", () => {
    expect(renderOracleText(parseCard(incinerate({})))).toBe(
      "Incinerate deals 3 damage to any target. It can't be regenerated this turn.",
    );
  });

  it('refuses the rider after a target that is only a player', () => {
    expect(safeParseCard(incinerate({}, { target: { kind: 'targetPlayer' } })).ok).toBe(false);
  });
});
