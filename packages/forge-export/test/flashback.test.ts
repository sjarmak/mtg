import { describe, expect, it } from 'vitest';
import { colorsFromCost, mana, parseCard } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';

describe('flashback export', () => {
  it('refuses a flashback card instead of writing a script without the ability', () => {
    const manaCost = mana({ R: 1 });
    const card = parseCard({
      kind: 'sorcery',
      id: 'tst-fb',
      name: 'FB',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost,
      colors: colorsFromCost(manaCost),
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      flashback: mana({ generic: 2, R: 1 }),
    } as never);
    const result = transpileCard(card);
    expect(result.ok).toBe(false);
  });
});
