import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src/index';

const walker = (extra: object = {}) =>
  parseCard({
    kind: 'planeswalker',
    id: 'zone-witness',
    name: 'Zone Witness, the Patient',
    rarity: 'rare',
    manaCost: {},
    set: { code: 'TST', collectorNumber: 1 },
    startingLoyalty: 3,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: -1,
        cost: { mana: {} },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
    ...extra,
  });

const paragraph = (printed: string) =>
  `As long as Zone Witness isn't on the battlefield, it's ${printed} creature in addition to its other types.`;
const draw = '[−1]: Draw a card.';

describe('off-battlefield creature characteristics print as the first paragraph', () => {
  it.each([
    [{ power: 1, toughness: 1, subtypes: ['Insect'] }, 'a 1/1 Insect'],
    [{ power: 2, toughness: 3, subtypes: ['Elf', 'Warrior'] }, 'a 2/3 Elf Warrior'],
    [{ power: 8, toughness: 8, subtypes: ['Wurm'] }, 'an 8/8 Wurm'],
    [{ power: 11, toughness: 11, subtypes: ['Wurm'] }, 'an 11/11 Wurm'],
    [{ power: 9, toughness: 9, subtypes: ['Wurm'] }, 'a 9/9 Wurm'],
  ])('prints the article, stats, subtypes and card name for %j', (offBattlefieldCreature, printed) => {
    expect(renderOracleText(walker({ offBattlefieldCreature }))).toBe(`${paragraph(printed)}\n${draw}`);
  });

  it('prints the whole name when it has no epithet', () => {
    expect(
      renderOracleText(
        walker({
          name: 'Zone Witness',
          offBattlefieldCreature: { power: 1, toughness: 1, subtypes: ['Insect'] },
        }),
      ),
    ).toBe(`${paragraph('a 1/1 Insect')}\n${draw}`);
  });

  it('prints nothing extra for an ordinary planeswalker', () => {
    expect(renderOracleText(walker())).toBe(draw);
  });
});
