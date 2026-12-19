import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, validateCard, type CardInput } from '@mtg/dsl';

const trigger = (condition: string) => ({
  kind: 'triggered',
  condition,
  tappedLandIsNonbasic: true,
  printedSourceReference: 'thisEnchantment',
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'triggeringPlayer' } }],
});

const enchantment = (abilities: unknown[]): CardInput =>
  ({
    kind: 'enchantment',
    id: 'tst-burning-earth',
    name: 'Burning Earth',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, R: 1 },
    colors: ['R'],
    subtypes: [],
    abilities,
  }) as unknown as CardInput;

describe('the nonbasic-land refinement of a player tapping a land for mana', () => {
  it('renders Burning Earth to its printed Oracle text', () => {
    const card = parseCard(enchantment([trigger('aPlayerTapsLandForMana')]));
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Whenever a player taps a nonbasic land for mana, this enchantment deals 1 damage to that player.',
    );
  });

  it('refuses the refinement on any other trigger', () => {
    expect(safeParseCard(enchantment([trigger('opponentDrawsCard')])).ok).toBe(false);
  });
});
