import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, safeParseCard } from '../src/index';

const EFFECT = {
  kind: 'createTokenMillRepeat',
  token: { name: 'Insect', power: 1, toughness: 1, colors: ['B', 'G'], subtypes: ['Insect'] },
  subtype: 'Insect',
};

describe('hand-authored token mill repeat schema', () => {
  it('admits the closed primitive without exposing it to generator schemas', () => {
    expect(CardEffectSchema.safeParse(EFFECT).success).toBe(true);
    expect(ModelEffectSchema.safeParse(EFFECT).success).toBe(false);
    for (const changed of [
      { ...EFFECT, count: 2 },
      { ...EFFECT, millCount: 'X' },
      { ...EFFECT, maxRepeats: 20 },
      { ...EFFECT, subtype: '' },
      { ...EFFECT, subtype: { kind: 'chosenSubtype' } },
      { ...EFFECT, target: { kind: 'targetOpponent' } },
      { ...EFFECT, counter: 'plusOnePlusOne' },
    ])
      expect(CardEffectSchema.safeParse(changed).success).toBe(false);
  });

  it('reuses token legality validation rather than admitting a body with only one stat', () => {
    const card = {
      kind: 'instant',
      id: 'repeat-proof',
      name: 'Repeat Proof',
      rarity: 'rare',
      manaCost: {},
      set: { code: 'TST', collectorNumber: 1 },
      effects: [EFFECT],
    };
    expect(safeParseCard(card).ok).toBe(true);
    const { toughness: _removed, ...token } = EFFECT.token;
    expect(safeParseCard({ ...card, effects: [{ ...EFFECT, token }] }).ok).toBe(false);
  });
});
