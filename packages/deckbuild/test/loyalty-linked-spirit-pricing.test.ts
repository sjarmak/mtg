import { describe, expect, it } from 'vitest';
import { ALL_EFFECT_KINDS, CardEffectSchema } from '@mtg/dsl';
import { DEFAULT_SCORE_WEIGHTS } from '@mtg/deckbuild';
import { DEFAULT_EFFECT_VALUE, effectMagnitude } from '../src/evaluate';

describe('linked Spirit pricing', () => {
  it('initializes a total table and prices the same body as an ordinary 2/2 Spirit without a delayed-card premium', () => {
    expect(Object.keys(DEFAULT_EFFECT_VALUE).sort()).toEqual([...ALL_EFFECT_KINDS].sort());
    const linked = CardEffectSchema.parse({ kind: 'exileTopWithLinkedSpirit' });
    const ordinary = CardEffectSchema.parse({
      kind: 'createToken',
      count: 1,
      token: { name: 'Spirit', power: 2, toughness: 2, colors: [], subtypes: ['Spirit'], keywords: [] },
    });
    for (const weights of [DEFAULT_SCORE_WEIGHTS, { ...DEFAULT_SCORE_WEIGHTS, creaturePowerWeight: 3 }]) {
      expect(effectMagnitude(linked, weights)).toBe(effectMagnitude(ordinary, weights));
      expect(DEFAULT_EFFECT_VALUE[linked.kind]).toEqual(DEFAULT_EFFECT_VALUE[ordinary.kind]);
    }
  });
});
