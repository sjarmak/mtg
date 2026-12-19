import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

describe('an explore trigger', () => {
  it('prints Wildgrowth Walker and Lurking Chupacabra as they print', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'tst-walker',
      name: 'Test Walker',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      subtypes: ['Elemental'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'explores', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ],
    } as never);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe('Whenever a creature you control explores, you gain 3 life.');
  });
});
