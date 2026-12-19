import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

const obelisk = (extra: object = {}) =>
  parseCard({
    kind: 'artifact',
    id: 'tst-obelisk-d',
    name: 'Test Obelisk',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: [],
    manaCost: { generic: 6 },
    entryReplacement: { kind: 'chooseCreatureType' },
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        subtypeChosen: true,
        modification: { kind: 'statBonus', power: 2, toughness: 2 },
        ...extra,
      },
    ],
  } as never);

describe('Obelisk of Urd', () => {
  it('prints the choice and the chosen-type bonus', () => {
    const card = obelisk();
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +2/+2.',
    );
  });

  it('refuses the chosen type without a creature-type choice on entry', () => {
    expect(() =>
      parseCard({
        kind: 'artifact',
        id: 'tst-obelisk-e',
        name: 'Bad Obelisk',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 2 },
        colors: [],
        manaCost: { generic: 6 },
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            subtype: null,
            subtypeChosen: true,
            modification: { kind: 'statBonus', power: 2, toughness: 2 },
          },
        ],
      } as never),
    ).toThrow(/subtypeChosen/);
  });
});
