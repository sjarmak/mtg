import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '../src';

const destroy = (filter: object) =>
  renderEffect(
    CardEffectSchema.parse({ kind: 'destroyPermanent', target: { kind: 'targetCreature', filter } }),
    'Probe',
  );

describe('creature that was dealt damage this turn', () => {
  it('prints the received-damage clause on a target slot', () => {
    expect(destroy({ wasDealtDamageThisTurn: true })).toBe(
      'Destroy target creature that was dealt damage this turn.',
    );
  });

  it('keeps the dealer clause unchanged', () => {
    expect(destroy({ dealtDamageThisTurn: true })).toBe(
      'Destroy target creature that dealt damage this turn.',
    );
  });
});
