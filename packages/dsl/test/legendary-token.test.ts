import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const ASHAYA = {
  name: 'Ashaya, the Awoken World',
  power: 4,
  toughness: 4,
  colors: ['G'],
  subtypes: ['Elemental'],
  legendary: true,
} as const;

function walker(effects: readonly unknown[]) {
  return {
    kind: 'planeswalker',
    id: 'tst-legendary-token',
    name: 'Token Walker',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Nissa'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: -2, effects }],
  };
}

describe('a legendary creature token', () => {
  it('prints the name before the legendary type line', () => {
    const card = parseCard(walker([{ kind: 'createToken', count: 1, token: ASHAYA }]));
    expect(renderOracleText(card)).toContain(
      '−2: Create Ashaya, the Awoken World, a legendary 4/4 green Elemental creature token.',
    );
  });

  it('prints its keywords the way an ordinary token does', () => {
    const card = parseCard(
      walker([
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Tarrasque',
            power: 6,
            toughness: 6,
            colors: ['G'],
            subtypes: ['Beast'],
            keywords: ['trample', 'reach'],
            legendary: true,
          },
        },
      ]),
    );
    expect(renderOracleText(card)).toContain(
      '−2: Create Tarrasque, a legendary 6/6 green Beast creature token with trample and reach.',
    );
  });

  it('is one token, never a stack of copies', () => {
    expect(safeParseCard(walker([{ kind: 'createToken', count: 2, token: ASHAYA }])).ok).toBe(false);
  });
});
