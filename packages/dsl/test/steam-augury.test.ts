import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

export const augury = (effect: Record<string, unknown> = { separator: 'you' }) =>
  ({
    kind: 'sorcery',
    id: 'tst-augury',
    name: 'Steam Augury',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, U: 1, R: 1 },
    colors: ['U', 'R'],
    effects: [{ kind: 'separateTopLibraryIntoPiles', count: 5, ...effect }],
  }) as never;

describe('Steam Augury', () => {
  it('prints the controller separating and an opponent choosing', () => {
    const card = parseCard(augury());
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.',
    );
  });

  it('keeps the opponent-separates wording when the controller does not separate', () => {
    expect(renderOracleText(parseCard(augury({})))).toBe(
      'Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.',
    );
  });
});
