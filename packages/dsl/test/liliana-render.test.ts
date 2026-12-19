import { describe, expect, it } from 'vitest';
import { AbilitySchema, CardEffectSchema, renderAbility, renderEffect } from '../src';

describe('Liliana, Dreadhorde General lines', () => {
  it('prints the each-type keep-one ultimate exactly as the pinned Oracle text', () => {
    expect(
      renderEffect(CardEffectSchema.parse({ kind: 'keepPermanentOfEachTypeThenSacrificeRest' }), 'Probe'),
    ).toBe('Each opponent chooses a permanent they control of each permanent type and sacrifices the rest.');
    const ultimate = AbilitySchema.parse({
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: -9,
      effects: [{ kind: 'keepPermanentOfEachTypeThenSacrificeRest' }],
    });
    expect(renderAbility(ultimate, 'Probe')).toBe(
      '[−9]: Each opponent chooses a permanent they control of each permanent type and sacrifices the rest.',
    );
  });

  it('prints the creature-death draw trigger', () => {
    const trigger = AbilitySchema.parse({
      kind: 'triggered',
      condition: 'controlledCreatureDies',
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    expect(renderAbility(trigger, 'Probe')).toBe('Whenever a creature you control dies, draw a card.');
  });
});
