import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '@mtg/dsl';

describe('the one-draw-each-turn player rule', () => {
  it('prints the opponent restriction', () => {
    const ability = AbilitySchema.parse({
      kind: 'staticPlayerRule',
      players: 'eachOpponent',
      rule: 'cantDrawMoreThanOneCardEachTurn',
    });
    expect(renderAbility(ability, 'Narset, Parter of Veils')).toBe(
      "Each opponent can't draw more than one card each turn.",
    );
  });
});
