import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, validateCard, type CardInput } from '@mtg/dsl';

const CAPTAIN = {
  kind: 'creature',
  id: 'tst-captain-of-the-mists',
  name: 'Captain of the Mists',
  rarity: 'rare',
  set: { code: 'AVR', collectorNumber: 56 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Human', 'Wizard'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'anotherControlledCreatureSubtypeEnters',
      creatureSubtype: 'Human',
      effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }],
    },
  ],
} as unknown as CardInput;

describe('anotherControlledCreatureSubtypeEnters', () => {
  it('validates and renders the printed trigger', () => {
    const result = safeParseCard(CAPTAIN);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateCard(result.card)).toEqual([]);
    expect(renderOracleText(result.card)).toBe(
      'Whenever another Human you control enters, untap this creature.',
    );
  });

  it('refuses a missing subtype, a lowercase subtype and a stray subtype on another condition', () => {
    const ability = (extra: Record<string, unknown>) => ({
      ...(CAPTAIN as unknown as Record<string, unknown>),
      abilities: [
        {
          kind: 'triggered',
          effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }],
          ...extra,
        },
      ],
    });
    expect(
      safeParseCard(ability({ condition: 'anotherControlledCreatureSubtypeEnters' }) as CardInput).ok,
    ).toBe(false);
    expect(
      safeParseCard(
        ability({
          condition: 'anotherControlledCreatureSubtypeEnters',
          creatureSubtype: 'human',
        }) as CardInput,
      ).ok,
    ).toBe(false);
    expect(
      safeParseCard(
        ability({ condition: 'anotherControlledCreatureEnters', creatureSubtype: 'Human' }) as CardInput,
      ).ok,
    ).toBe(false);
  });
});
