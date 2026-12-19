import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '../src/index';

function wanderer(selection: Record<string, unknown>): CardInput {
  return {
    kind: 'creature',
    id: 'tst-wanderer',
    name: 'Test Wanderer',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['G'],
    manaCost: { generic: 1, G: 1 },
    subtypes: ['Satyr'],
    power: 1,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'selectFromTopLibrary',
            count: 3,
            filter: { cardTypes: ['land'] },
            optional: true,
            reveal: true,
            destination: 'hand',
            rest: 'randomBottom',
            ...selection,
          },
        ],
      },
    ],
  } as CardInput;
}

const prefix =
  'When this creature enters, look at the top three cards of your library. You may reveal a land card from among them and put';
const suffix = 'into your hand. Put the rest on the bottom of your library in a random order.';

describe('the optional revealed Dig with the printed "that card" pronoun', () => {
  it('prints "that card" when marked', () => {
    expect(renderOracleText(parseCard(wanderer({ printedThatCard: true })))).toBe(
      `${prefix} that card ${suffix}`,
    );
  });

  it('keeps "it" by default', () => {
    expect(renderOracleText(parseCard(wanderer({})))).toBe(`${prefix} it ${suffix}`);
  });

  it.each([
    ['a mandatory selection', { optional: false, reveal: false }],
    ['a graveyard rest', { rest: 'graveyard', revealAll: true }],
    ['take two', { take: 2 }],
    ['a false marker', { printedThatCard: false }],
  ])('refuses the marker with %s', (_label, overrides) => {
    expect(safeParseCard(wanderer({ printedThatCard: true, ...overrides })).ok).toBe(false);
  });
});
