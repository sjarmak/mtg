import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderAbility, renderEffect } from '@mtg/dsl';

const reflexive = CardEffectSchema.parse({ kind: 'sacrificeCreatureForReflexiveDestroy' });
const sentence = 'You may sacrifice a creature. When you do, destroy target creature or planeswalker.';

describe('optional sacrifice with a reflexive destroy prints as two printed sentences', () => {
  it('prints both sentences from the one untargeted effect', () => {
    expect(renderEffect(reflexive, 'Probe')).toBe(sentence);
  });

  it('prints the effect on a loyalty ability line', () => {
    const ability = {
      kind: 'activated',
      loyaltyCost: -2,
      cost: { mana: {} },
      effects: [reflexive],
    } as never;
    expect(renderAbility(ability, 'Probe', 'planeswalker')).toBe(`[−2]: ${sentence}`);
  });

  it('leaves the ordinary sacrifice and destroy renders unchanged', () => {
    const sacrifice = CardEffectSchema.parse({
      kind: 'sacrificePermanent',
      target: { kind: 'noTarget' },
      filter: { cardTypes: ['creature'] },
    });
    const destroy = CardEffectSchema.parse({
      kind: 'destroyPermanent',
      target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
    });
    expect(renderEffect(sacrifice, 'Probe')).toBe('Sacrifice a creature.');
    expect(renderEffect(destroy, 'Probe')).toBe('Destroy target creature or planeswalker.');
  });
});
