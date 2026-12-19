import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '../src';

const tapFor = (produces: readonly string[], amount: number, distribution?: string) =>
  AbilitySchema.parse({
    kind: 'activated',
    cost: { mana: {}, tapSelf: true },
    effects: [{ kind: 'addMana', produces, amount, ...(distribution === undefined ? {} : { distribution }) }],
  });

describe('two-color pair mana distribution render', () => {
  it('prints the three pairs in produces order', () => {
    expect(renderAbility(tapFor(['U', 'R'], 2, 'anyCombinationOfColors'), 'Cascade Bluffs')).toBe(
      '{T}: Add {U}{U}, {U}{R}, or {R}{R}.',
    );
    expect(renderAbility(tapFor(['R', 'U'], 2, 'anyCombinationOfColors'), 'Cascade Bluffs')).toBe(
      '{T}: Add {R}{R}, {R}{U}, or {U}{U}.',
    );
  });

  it('leaves every other shape on its existing line', () => {
    expect(renderAbility(tapFor(['U', 'R'], 1), 'Land')).toBe('{T}: Add {U} or {R}.');
    expect(renderAbility(tapFor(['U', 'R'], 2), 'Land')).toBe('{T}: Add {U} or {R}.');
    expect(renderAbility(tapFor(['U', 'R'], 3, 'anyCombinationOfColors'), 'Land')).toBe(
      '{T}: Add {U} or {R}.',
    );
    expect(renderAbility(tapFor(['U', 'R', 'G'], 2, 'anyCombinationOfColors'), 'Land')).toBe(
      '{T}: Add {U} or {R} or {G}.',
    );
    expect(renderAbility(tapFor(['U', 'C'], 2, 'anyCombinationOfColors'), 'Land')).toBe(
      '{T}: Add {U} or {C}.',
    );
    expect(renderAbility(tapFor(['U', 'R'], 2, 'fixed'), 'Land')).toBe('{T}: Add {U}{R}.');
  });
});
