import { parseCard, renderOracleText } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';

function sword(extra: Record<string, unknown> = {}) {
  return parseCard({
    kind: 'artifact',
    id: 'equip-sword-fixture',
    name: 'Fixture Sword',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3 },
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 2 } },
        attach: {
          modifications: [
            { kind: 'statBonus', power: 2, toughness: 2 },
            {
              kind: 'grantKeywordAbilities',
              grants: [
                { kind: 'protection', quality: { kind: 'color', color: 'B' } },
                { kind: 'protection', quality: { kind: 'color', color: 'G' } },
              ],
            },
          ],
        },
        effects: [],
      },
      {
        kind: 'triggered',
        condition: 'equippedCreatureDealsCombatDamageToPlayer',
        effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      },
    ],
    ...extra,
  } as never);
}

describe('Equipment that grants protection and watches combat damage', () => {
  it('prints the Oracle lines in order', () => {
    expect(renderOracleText(sword()).split('\n')).toEqual([
      'Equipped creature gets +2/+2 and has protection from black and from green.',
      'Whenever equipped creature deals combat damage to a player, you gain 3 life.',
      'Equip {2}',
    ]);
  });

  it('allows explicit Equip {0}, refuses omitted equip fees, and still refuses a free ability that is not an equip', () => {
    const free = {
      kind: 'artifact',
      id: 'equip-free-fixture',
      name: 'Free Boots',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2 },
      subtypes: ['Equipment'],
    };
    const equip = {
      kind: 'activated',
      cost: { mana: { generic: 0 } },
      attach: { explicitZeroCost: true, modifications: [] },
      effects: [],
    };
    expect(renderOracleText(parseCard({ ...free, abilities: [equip] } as never))).toBe('Equip {0}');
    expect(() =>
      parseCard({
        ...free,
        abilities: [{ kind: 'activated', cost: { mana: {} }, attach: { modifications: [] }, effects: [] }],
      } as never),
    ).toThrow(/explicitZeroCost/);
    expect(() =>
      parseCard({
        ...free,
        abilities: [
          equip,
          {
            kind: 'activated',
            cost: { mana: {} },
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      } as never),
    ).toThrow(/activated again/);
  });
});
