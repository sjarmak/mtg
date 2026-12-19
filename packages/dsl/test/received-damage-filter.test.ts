import { describe, expect, it } from 'vitest';
import { parseCard, validateCard } from '@mtg/dsl';

const spell = (effect: object) =>
  parseCard({
    kind: 'instant',
    id: 'received-filter',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['W'],
    manaCost: { generic: 2, W: 1 },
    effects: [effect],
  });
const target = (filter: object) => ({
  kind: 'destroyPermanent',
  target: { kind: 'targetCreature', filter },
});

describe('wasDealtDamageThisTurn filter', () => {
  it('validates on a creature target', () => {
    expect(validateCard(spell(target({ wasDealtDamageThisTurn: true })))).toEqual([]);
  });

  it('refuses it on a group scopeFilter', () => {
    expect(() =>
      validateCard(
        spell({
          kind: 'destroyPermanent',
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'], wasDealtDamageThisTurn: true },
        }),
      ),
    ).toThrow(/ILLEGAL_EFFECT_SCOPE/);
  });

  it.each([
    [{ wasDealtDamageThisTurn: false }],
    [{ wasDealtDamageThisTurn: true, dealtDamageThisTurn: true }],
  ])('refuses %j', (filter) => {
    expect(() => validateCard(spell(target(filter)))).toThrow();
  });

  it('refuses it on a spell filter', () => {
    expect(() =>
      validateCard(spell({ kind: 'counterSpell', spellFilter: { wasDealtDamageThisTurn: true } })),
    ).toThrow(/ILLEGAL_TARGET_FILTER/);
  });
});
