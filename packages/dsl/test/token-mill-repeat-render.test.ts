import { describe, expect, it } from 'vitest';
import { renderEffect, type Effect } from '../src/index';

const insect = {
  name: 'Insect',
  power: 1,
  toughness: 1,
  colors: ['B', 'G'],
  subtypes: ['Insect'],
  keywords: [],
};
const row = (extra: Record<string, unknown> = {}) =>
  ({ kind: 'createTokenMillRepeat', token: insect, subtype: 'Insect', ...extra }) as unknown as Effect;

describe('create a token, mill, and repeat', () => {
  it('prints Grist exactly with the planeswalker short name', () => {
    expect(renderEffect(row(), 'Grist, the Hunger Tide', undefined, 'planeswalker')).toBe(
      'Create a 1/1 black and green Insect creature token, then mill a card. If an Insect card was milled this way, put a loyalty counter on Grist and repeat this process.',
    );
  });

  it('follows the subtype and token fields, not the card name', () => {
    const goblin = { ...insect, name: 'Goblin', colors: ['R'], subtypes: ['Goblin'] };
    expect(
      renderEffect(row({ token: goblin, subtype: 'Goblin' }), 'Other Walker', undefined, 'planeswalker'),
    ).toBe(
      'Create a 1/1 red Goblin creature token, then mill a card. If a Goblin card was milled this way, put a loyalty counter on Other Walker and repeat this process.',
    );
  });

  it('names a non-planeswalker source by its kind', () => {
    expect(renderEffect(row(), 'Some, Creature', undefined, 'creature')).toContain(
      'put a loyalty counter on this creature and repeat',
    );
  });
});
