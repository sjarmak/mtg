import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

export const rage = (
  second: unknown = { kind: 'cantBeRegeneratedThisTurn', target: { kind: 'thatCreature' } },
) =>
  ({
    kind: 'sorcery',
    id: 'tst-rage',
    name: 'Rage of Purphoros',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4, R: 1 },
    colors: ['R'],
    effects: [
      { kind: 'dealDamage', amount: 4, target: { kind: 'targetCreature' } },
      second,
      { kind: 'scry', count: 1, printedReminder: true },
    ],
  }) as never;

describe('Rage of Purphoros', () => {
  it('prints damage, the regeneration rider and the scry', () => {
    const card = parseCard(rage());
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      "Rage of Purphoros deals 4 damage to target creature. It can't be regenerated this turn. Scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
    );
  });

  it('refuses the rider with nothing earlier to refer to', () => {
    expect(() =>
      parseCard({
        ...(rage() as object),
        effects: [{ kind: 'cantBeRegeneratedThisTurn', target: { kind: 'thatCreature' } }],
      } as never),
    ).toThrow();
  });
});
