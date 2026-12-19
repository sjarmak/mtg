import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

function walker(loyaltyCost: number, emblem: unknown) {
  return parseCard({
    kind: 'planeswalker',
    id: 'tst-emblem-walker',
    name: 'Emblem Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 4,
    printedLoyaltyUnbracketed: true,
    abilities: [
      { kind: 'activated', cost: { mana: {} }, loyaltyCost, effects: [{ kind: 'createEmblem', emblem }] },
    ],
  });
}

describe('emblem static abilities', () => {
  it.each([
    [
      -8,
      {
        name: 'Probe Emblem',
        abilities: [
          {
            kind: 'static',
            scope: 'permanentsYouControl',
            filter: { cardTypes: ['artifact', 'creature', 'enchantment', 'land'] },
            modifications: [{ kind: 'grantKeyword', keyword: 'indestructible' }],
          },
        ],
      },
      '−8: You get an emblem with "Artifacts, creatures, enchantments, and lands you control have indestructible."',
    ],
    [
      -7,
      {
        name: 'Probe Emblem',
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            modifications: [
              { kind: 'statBonus', power: 2, toughness: 2 },
              { kind: 'grantKeyword', keyword: 'flying' },
            ],
          },
        ],
      },
      '−7: You get an emblem with "Creatures you control get +2/+2 and have flying."',
    ],
    [
      -4,
      {
        name: 'Probe Emblem',
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
          },
        ],
      },
      '−4: You get an emblem with "Creatures you control get +1/+1."',
    ],
  ])('renders loyalty %i as the Oracle line', (loyaltyCost, emblem, oracle) => {
    expect(renderOracleText(walker(loyaltyCost, emblem))).toBe(oracle);
  });

  it('refuses a card type on a scope that fixes its own type and an empty ability list', () => {
    const bad = (abilities: unknown[]) =>
      CardEffectSchema.safeParse({ kind: 'createEmblem', emblem: { name: 'x', abilities } }).success;
    const anthem = {
      kind: 'static',
      scope: 'creaturesYouControl',
      modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
    };
    expect(bad([anthem])).toBe(true);
    expect(bad([{ ...anthem, filter: { cardTypes: ['land'] } }])).toBe(false);
    expect(bad([])).toBe(false);
  });

  it('stays out of ModelEffectSchema', () => {
    const effect = {
      kind: 'createEmblem',
      emblem: {
        name: 'x',
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
          },
        ],
      },
    };
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
  });
});
