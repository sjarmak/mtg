import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '../src';

describe('exile-top-with-linked-Spirit render', () => {
  it('prints the exact Ugin sentence on a loyalty ability', () => {
    const ability = AbilitySchema.parse({
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'exileTopWithLinkedSpirit' }],
    });
    expect(renderAbility(ability, 'Ugin')).toContain(
      'Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the battlefield, put the exiled card into your hand.',
    );
  });
});
