import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '../src';

const stone = {
  name: 'Probe Stone',
  subtypes: ['Probe'],
  quoteAbilities: true,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    },
  ],
};

const make = (count: number, token: Record<string, unknown>) =>
  renderEffect(CardEffectSchema.parse({ kind: 'createToken', count, token }), 'Probe');

describe('noncreature tokens that enter tapped', () => {
  it('prints tapped before the token name, once, for one or several', () => {
    expect(make(1, { ...stone, entersTapped: true })).toBe(
      'Create a tapped Probe Stone token. It\'s an artifact. It has "{T}: Add {C}."',
    );
    expect(make(2, { ...stone, entersTapped: true })).toBe(
      'Create two tapped Probe Stone tokens. They\'re artifacts. They have "{T}: Add {C}."',
    );
  });

  it('prints nothing extra for a token that does not enter tapped', () => {
    expect(make(1, stone)).toBe('Create a Probe Stone token. It\'s an artifact. It has "{T}: Add {C}."');
  });

  it('keeps the article for a vowel-leading name when untapped, and says a tapped one', () => {
    expect(make(1, { ...stone, name: 'Ember Stone' })).toBe(
      'Create an Ember Stone token. It\'s an artifact. It has "{T}: Add {C}."',
    );
    expect(make(1, { ...stone, name: 'Ember Stone', entersTapped: true })).toBe(
      'Create a tapped Ember Stone token. It\'s an artifact. It has "{T}: Add {C}."',
    );
  });

  it('prints tapped for a computed count too', () => {
    const effect = CardEffectSchema.parse({
      kind: 'createToken',
      count: { kind: 'controllerLifeTotal' },
      token: { ...stone, entersTapped: true },
    });
    expect(renderEffect(effect, 'Probe')).toContain('Create a number of tapped Probe Stone tokens');
  });
});
