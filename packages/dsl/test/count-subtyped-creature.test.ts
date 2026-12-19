import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText } from '../src/index';

function rider(threshold: number): CardInput {
  return {
    kind: 'creature',
    id: 'tst-count-rider',
    name: 'Count Rider',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['W'],
    manaCost: { generic: 1, W: 1 },
    subtypes: ['Human', 'Knight'],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: {
          kind: 'countComparison',
          comparison: 'GE',
          threshold,
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'you',
            filter: { cardTypes: ['creature'], subtypes: ['Griffin'] },
          },
        },
        modification: { kind: 'statBonus', power: 3, toughness: 3 },
      },
    ],
  } as unknown as CardInput;
}

describe('a count that names a card type and a subtype together', () => {
  it('prints the singular form', () => {
    expect(renderOracleText(parseCard(rider(1)))).toBe(
      'As long as you control a Griffin creature, this creature gets +3/+3.',
    );
  });

  it('prints the plural form', () => {
    expect(renderOracleText(parseCard(rider(3)))).toBe(
      'As long as you control three or more Griffin creatures, this creature gets +3/+3.',
    );
  });
});
