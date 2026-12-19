import { describe, expect, it } from 'vitest';
import { parseCard, safeParseCard } from '../src/index';

const WALKER = {
  kind: 'planeswalker',
  id: 'zone-witness',
  name: 'Zone Witness',
  rarity: 'rare',
  manaCost: {},
  set: { code: 'TST', collectorNumber: 1 },
  startingLoyalty: 3,
};

describe('hand-authored off-battlefield creature characteristics', () => {
  it('accepts fixed integer stats and explicit subtypes without changing ordinary planeswalkers', () => {
    expect(parseCard(WALKER)).not.toHaveProperty('offBattlefieldCreature');
    for (const [power, toughness] of [
      [1, 1],
      [-2, 5],
      [0, 0],
      [20, -20],
    ]) {
      const characteristics = { power, toughness, subtypes: ['Insect', 'Scout'] };
      expect(parseCard({ ...WALKER, offBattlefieldCreature: characteristics })).toHaveProperty(
        'offBattlefieldCreature',
        characteristics,
      );
    }
  });

  it('refuses expressions, missing fields, duplicate subtypes and unknown fields rather than dropping them', () => {
    const valid = { power: 1, toughness: 1, subtypes: ['Insect'] };
    for (const invalid of [
      { ...valid, power: 'X' },
      { ...valid, power: { kind: 'controllerLifeTotal' } },
      { ...valid, toughness: 1.5 },
      { ...valid, subtypes: [] },
      { ...valid, subtypes: ['Insect', 'Insect'] },
      { ...valid, subtypes: [''] },
      { ...valid, subtypes: ['x'.repeat(41)] },
      { power: 1, subtypes: ['Insect'] },
      { toughness: 1, subtypes: ['Insect'] },
      { ...valid, excludeZone: 'graveyard' },
      { ...valid, effects: [{ kind: 'drawCards', count: 1 }] },
    ]) {
      const result = safeParseCard({ ...WALKER, offBattlefieldCreature: invalid });
      expect(result.ok, JSON.stringify(invalid)).toBe(false);
      if (!result.ok)
        expect(result.violations.some((violation) => violation.code === 'SCHEMA_INVALID')).toBe(true);
    }
    expect(
      safeParseCard({
        kind: 'artifact',
        id: 'zone-stone',
        name: 'Zone Stone',
        rarity: 'rare',
        manaCost: {},
        set: WALKER.set,
        offBattlefieldCreature: valid,
      }).ok,
    ).toBe(false);
  });
});
