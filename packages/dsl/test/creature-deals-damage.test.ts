import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const FIRST = {
  kind: 'dealDamage',
  amount: 3,
  target: { kind: 'targetCreature' },
  printedSourceReference: 'cardNameFirstWord',
} as const;
const BITE = {
  kind: 'dealDamage',
  amount: { kind: 'thatCreaturePower' },
  target: { kind: 'selfPermanent' },
  source: 'thatCreature',
  printedPronoun: 'him',
} as const;

function walker(effects: readonly unknown[]) {
  return {
    kind: 'planeswalker',
    id: 'tst-bite',
    name: 'Garruk Relentless',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Garruk'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 0, effects }],
  };
}

describe('a damage effect dealt by the creature an earlier effect chose', () => {
  it("prints Garruk Relentless's first ability exactly", () => {
    expect(renderOracleText(parseCard(walker([FIRST, BITE])))).toContain(
      '0: Garruk deals 3 damage to target creature. That creature deals damage equal to its power to him.',
    );
  });

  it('needs an earlier effect that chose the creature', () => {
    expect(safeParseCard(walker([BITE])).ok).toBe(false);
  });

  it('refuses a fixed amount, which would not be the creature power', () => {
    expect(safeParseCard(walker([FIRST, { ...BITE, amount: 3 }])).ok).toBe(false);
  });

  it('keeps thatCreaturePower illegal on a damage effect the walker itself deals', () => {
    expect(safeParseCard(walker([FIRST, { ...BITE, source: undefined }])).ok).toBe(false);
  });
});
