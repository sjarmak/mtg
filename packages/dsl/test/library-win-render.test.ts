import { describe, expect, it } from 'vitest';
import { AbilitySchema, CardEffectSchema, renderAbility, renderEffect } from '../src';

const win = (extra: object = {}) =>
  renderEffect(CardEffectSchema.parse({ kind: 'winGame', ...extra }), 'Probe');

describe('library-empty win clauses', () => {
  it('prints the trailing conditional win and leaves the plain win unchanged', () => {
    expect(win({ onlyIfLibraryEmpty: true })).toBe(
      'Then if your library has no cards in it, you win the game.',
    );
    expect(win()).toBe('You win the game.');
  });

  it('prints the controller-only replacement rule', () => {
    const rule = AbilitySchema.parse({
      kind: 'staticPlayerRule',
      players: 'controller',
      rule: 'winInsteadOfEmptyLibraryDraw',
    });
    expect(renderAbility(rule, 'Probe')).toBe(
      'If you would draw a card while your library has no cards in it, you win the game instead.',
    );
  });

  it('joins the ultimate as one printed line after drawing seven', () => {
    const ultimate = AbilitySchema.parse({
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: -8,
      effects: [
        { kind: 'drawCards', count: 7, target: { kind: 'noTarget' } },
        { kind: 'winGame', onlyIfLibraryEmpty: true },
      ],
    });
    expect(renderAbility(ultimate, 'Probe')).toBe(
      '[−8]: Draw seven cards. Then if your library has no cards in it, you win the game.',
    );
  });
});
