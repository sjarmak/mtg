import { describe, expect, it } from 'vitest';
import { renderAbility, type Ability } from '../src/index';

function entryDamage(target: Record<string, unknown>, extra: Record<string, unknown> = {}): Ability {
  return {
    kind: 'triggered',
    condition: 'selfEnters',
    printedSourceReference: 'thisCreature',
    effects: [{ kind: 'dealDamage', amount: 5, target, ...extra }],
  } as unknown as Ability;
}

const slot = {
  kind: 'targetCreatureOpponentControls',
  filter: { wasDealtDamageThisTurn: true },
};

describe('the entry damage trigger pronoun for an opponent-controlled creature target', () => {
  it('prints "it deals" like the other single-target entry damage triggers', () => {
    expect(renderAbility(entryDamage(slot), 'Test Boltcaster', 'creature')).toBe(
      'When this creature enters, it deals 5 damage to target creature an opponent controls that was dealt damage this turn.',
    );
    expect(renderAbility(entryDamage({ kind: 'targetCreature' }), 'Test Boltcaster', 'creature')).toBe(
      'When this creature enters, it deals 5 damage to target creature.',
    );
  });

  it('keeps the source name for targets outside the single-target profile', () => {
    expect(
      renderAbility(entryDamage({ kind: 'targetCreatureYouControl' }), 'Test Boltcaster', 'creature'),
    ).toContain('this creature deals 5 damage');
  });

  it('keeps the source name without the this-creature reference or off an entry trigger', () => {
    const plain = { ...entryDamage(slot), printedSourceReference: undefined } as unknown as Ability;
    expect(renderAbility(plain, 'Test Boltcaster', 'creature')).toContain('Test Boltcaster deals 5 damage');
    const attacks = { ...entryDamage(slot), condition: 'selfAttacks' } as unknown as Ability;
    expect(renderAbility(attacks, 'Test Boltcaster', 'creature')).toContain('this creature deals 5 damage');
  });
});
