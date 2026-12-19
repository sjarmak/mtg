import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '@mtg/dsl';

describe('the own-token doubling player rule', () => {
  it('prints the replacement sentence', () => {
    const ability = AbilitySchema.parse({
      kind: 'staticPlayerRule',
      players: 'controller',
      rule: 'doubleCreatedTokens',
    });
    expect(renderAbility(ability, 'Elspeth, Storm Slayer')).toBe(
      'If one or more tokens would be created under your control, twice that many of those tokens are created instead.',
    );
  });
});
