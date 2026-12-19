import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

export const CAGEBREAKERS = {
  kind: 'creature',
  id: 'tst-cagebreakers',
  name: 'Kessig Cagebreakers',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 4, G: 1 },
  colors: ['G'],
  subtypes: ['Human', 'Rogue'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'createToken',
          count: {
            kind: 'filteredCount',
            zone: 'graveyard',
            whose: 'you',
            filter: { cardTypes: ['creature'] },
            printed: 'forEach',
          },
          token: {
            name: 'Wolf',
            power: 2,
            toughness: 2,
            colors: ['G'],
            subtypes: ['Wolf'],
            keywords: [],
            abilities: [],
          },
          entersAttacking: true,
        },
      ],
    },
  ],
} as never;

describe('Kessig Cagebreakers', () => {
  it('prints tapped and attacking before the per-card count', () => {
    const card = parseCard(CAGEBREAKERS);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      "Whenever this creature attacks, create a 2/2 green Wolf creature token that's tapped and attacking for each creature card in your graveyard.",
    );
  });
});
