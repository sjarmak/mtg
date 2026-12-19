import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '../src';

const spawn = {
  name: 'Eldrazi Spawn',
  power: 0,
  toughness: 1,
  colors: [],
  subtypes: ['Eldrazi', 'Spawn'],
  keywords: [],
  quoteAbilities: true,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    },
  ],
};

describe('creature tokens counted by the damage that triggered the ability', () => {
  it('prints "that many" with the token rules as a separate sentence', () => {
    const effect = CardEffectSchema.parse({
      kind: 'createToken',
      count: { kind: 'triggeringDamageAmount' },
      token: spawn,
    });
    expect(renderEffect(effect, 'Probe')).toBe(
      'Create that many 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."',
    );
  });
});
