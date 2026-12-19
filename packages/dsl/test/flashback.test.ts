import { describe, expect, it } from 'vitest';
import { colorsFromCost, mana, parseCard, renderOracleText, validateCard } from '@mtg/dsl';

const card = (flashback: Parameters<typeof mana>[0]) => {
  const manaCost = mana({ generic: 1, R: 1 });
  return parseCard({
    kind: 'sorcery',
    id: 'tst-flash',
    name: 'Test Flashback',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost,
    colors: colorsFromCost(manaCost),
    effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    flashback: mana(flashback),
  });
};

describe('flashback', () => {
  it('prints the flashback cost on its own line after the spell text', () => {
    expect(validateCard(card({ generic: 4, R: 2 }))).toEqual([]);
    expect(renderOracleText(card({ generic: 4, R: 2 }))).toContain('You gain 2 life.\nFlashback {4}{R}{R}');
  });

  it('prints an X flashback cost with the X first', () => {
    expect(renderOracleText(card({ hasX: true, R: 3 }))).toContain('Flashback {X}{R}{R}{R}');
  });
});
