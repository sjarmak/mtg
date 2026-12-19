import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const effect = { kind: 'separateIntoPilesSacrifice', target: { kind: 'targetPlayer' } } as const;

describe('separateIntoPilesSacrifice', () => {
  it('prints the Oracle line of a pile separation that ends in a sacrifice', () => {
    const card = parseCard({
      kind: 'planeswalker',
      id: 'tst-pile-walker',
      name: 'Pile Probe',
      rarity: 'mythic',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 3 },
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Probe'],
      startingLoyalty: 3,
      printedLoyaltyUnbracketed: true,
      abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: -6, effects: [effect] }],
    });
    expect(renderOracleText(card)).toBe(
      '−6: Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of their choice.',
    );
  });

  it('is hand-authored and always names its player', () => {
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    expect(CardEffectSchema.safeParse(effect).success).toBe(true);
    expect(CardEffectSchema.safeParse({ kind: 'separateIntoPilesSacrifice' }).success).toBe(false);
  });
});
