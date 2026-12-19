import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const effect = {
  kind: 'setPlayerLifeTotal',
  amount: 1,
  target: { kind: 'targetPlayer' },
} as const;

describe('setPlayerLifeTotal', () => {
  it('prints the Oracle line of a targeted life-total setter', () => {
    const card = parseCard({
      kind: 'planeswalker',
      id: 'tst-life-walker',
      name: 'Setter Probe',
      rarity: 'mythic',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 6 },
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Probe'],
      startingLoyalty: 6,
      printedLoyaltyUnbracketed: true,
      abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: -10, effects: [effect] }],
    });
    expect(renderOracleText(card)).toBe("−10: Target player's life total becomes 1.");
  });

  it('is hand-authored: the model-facing effect schema refuses it, and the engine schema keeps its target', () => {
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    expect(CardEffectSchema.safeParse(effect).success).toBe(true);
    expect(CardEffectSchema.safeParse({ kind: 'setPlayerLifeTotal', amount: 1 }).success).toBe(false);
  });
});
