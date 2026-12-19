import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '../src/index';

function hoarder(selection: Record<string, unknown>): CardInput {
  return {
    kind: 'creature',
    id: 'tst-hoarder',
    name: 'Test Hoarder',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['B'],
    manaCost: { generic: 2, B: 1 },
    subtypes: ['Human'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'selectFromTopLibrary',
            count: 3,
            filter: {},
            optional: false,
            reveal: false,
            destination: 'hand',
            rest: 'graveyard',
            ...selection,
          },
        ],
      },
    ],
  } as CardInput;
}

describe('the mandatory three-card graveyard Dig with the printed then-put form', () => {
  it('prints one sentence with ", then put" when marked', () => {
    expect(renderOracleText(parseCard(hoarder({ printedThenPut: true })))).toBe(
      'When this creature enters, look at the top three cards of your library, then put one of them into your hand and the rest into your graveyard.',
    );
  });

  it('keeps the two-sentence default when unmarked', () => {
    expect(renderOracleText(parseCard(hoarder({})))).toBe(
      'When this creature enters, look at the top three cards of your library. Put one of them into your hand and the rest into your graveyard.',
    );
  });

  it.each([
    ['two cards', { count: 2 }],
    ['four cards', { count: 4 }],
    ['a bottom rest', { rest: 'bottom' }],
    ['take two', { take: 2 }],
    ['a revealed selection', { optional: true, reveal: true, revealAll: true }],
    ['a filter', { filter: { cardTypes: ['creature'] } }],
    ['a fallback', { ifNoneTaken: 'drawCard' }],
  ])('refuses the marker with %s', (_label, overrides) => {
    expect(safeParseCard(hoarder({ printedThenPut: true, ...overrides })).ok).toBe(false);
  });
});
