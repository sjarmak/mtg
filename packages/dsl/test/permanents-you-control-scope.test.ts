import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const card = (scope: string, filter: unknown, keyword = 'shroud') =>
  ({
    kind: 'creature',
    id: 'tst-archangel',
    name: 'Test Archangel',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, W: 2 },
    colors: ['W'],
    subtypes: ['Angel'],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'static',
        scope,
        subtype: null,
        ...(filter === undefined ? {} : { filter }),
        modification: { kind: 'grantKeyword', keyword },
      },
    ],
  }) as never;

describe('permanents you control, narrowed by card type', () => {
  it('prints one type and several types in Oracle order', () => {
    expect(renderOracleText(parseCard(card('permanentsYouControl', { cardTypes: ['artifact'] })))).toBe(
      'Artifacts you control have shroud.',
    );
    expect(
      renderOracleText(
        parseCard(
          card(
            'permanentsYouControl',
            { cardTypes: ['artifact', 'creature', 'enchantment', 'land'] },
            'indestructible',
          ),
        ),
      ),
    ).toBe('Artifacts, creatures, enchantments, and lands you control have indestructible.');
  });

  it('refuses a card-type filter on a scope that fixes its own type', () => {
    expect(safeParseCard(card('creaturesYouControl', { cardTypes: ['artifact'] })).ok).toBe(false);
  });
});
