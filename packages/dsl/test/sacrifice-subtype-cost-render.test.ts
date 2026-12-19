import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '@mtg/dsl';

const cost = (filter: object, count = 1, extra: object = {}) =>
  AbilitySchema.parse({
    kind: 'activated',
    cost: {
      mana: { generic: 1 },
      tapSelf: false,
      sacrificeSelf: false,
      sacrificeMatching: { count, filter, ...extra },
    },
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  });

describe('a sacrifice cost that names only a subtype', () => {
  it.each([
    [{ subtypes: ['Desert'] }, 1, '{1}, Sacrifice a Desert: Draw a card.'],
    [{ subtypes: ['Island'] }, 1, '{1}, Sacrifice an Island: Draw a card.'],
    [{ subtypes: ['Desert'] }, 2, '{1}, Sacrifice two Deserts: Draw a card.'],
  ])('prints %j x%i without the permanent noun', (filter, count, text) => {
    expect(renderAbility(cost(filter, count), 'Probe')).toBe(text);
  });

  it('keeps every other filter, including a subtype beside a card type, as before', () => {
    expect(renderAbility(cost({ cardTypes: ['creature'] }), 'Probe')).toBe(
      '{1}, Sacrifice a creature: Draw a card.',
    );
    expect(renderAbility(cost({ cardTypes: ['creature'], colors: ['B'] }), 'Probe')).toBe(
      '{1}, Sacrifice a black creature: Draw a card.',
    );
    expect(renderAbility(cost({ cardTypes: ['land'], subtypes: ['Desert'] }), 'Probe')).not.toBe(
      '{1}, Sacrifice a Desert: Draw a card.',
    );
  });
});
