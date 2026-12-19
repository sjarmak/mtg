import { describe, expect, it } from 'vitest';
import { AbilitySchema, CardEffectSchema, renderAbility, renderEffect } from '../src';

describe('Teferi, Time Raveler lines', () => {
  it('prints the flash-for-sorceries plus ability', () => {
    expect(
      renderEffect(CardEffectSchema.parse({ kind: 'castSorceriesAsThoughFlashUntilYourNextTurn' }), 'Probe'),
    ).toBe('Until your next turn, you may cast sorcery spells as though they had flash.');
    const plus = AbilitySchema.parse({
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: 1,
      effects: [{ kind: 'castSorceriesAsThoughFlashUntilYourNextTurn' }],
    });
    expect(renderAbility(plus, 'Probe')).toBe(
      '[+1]: Until your next turn, you may cast sorcery spells as though they had flash.',
    );
  });

  it('prints the opponent sorcery-timing static rule', () => {
    const rule = AbilitySchema.parse({
      kind: 'staticPlayerRule',
      players: 'eachOpponent',
      rule: 'castSpellsOnlyAsSorcery',
    });
    expect(renderAbility(rule, 'Probe')).toBe(
      'Each opponent can cast spells only any time they could cast a sorcery.',
    );
  });
});
