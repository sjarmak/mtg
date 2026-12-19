import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

const token = {
  name: 'Elemental',
  colors: ['G', 'W'],
  subtypes: ['Elemental'],
  power: 0,
  toughness: 0,
  keywords: [],
  quoteAbilities: true,
  inlineQuotedAbilities: true,
  characteristicPowerToughness: { kind: 'creaturesYouControl' },
};
const make = { kind: 'createToken', count: 1, token };
const voice = (
  joined: boolean,
  second: unknown = { kind: 'triggered', condition: 'selfDies', effects: [make] },
) =>
  ({
    kind: 'creature',
    id: 'tst-voice',
    name: 'Voice of Resurgence',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { G: 1, W: 1 },
    colors: ['G', 'W'],
    subtypes: ['Elemental'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'casts', subject: { controller: 'opponent', filter: {} } },
        interveningIf: { kind: 'duringYourTurn' },
        ...(joined ? { printedAlsoWhenSelfDies: true } : {}),
        effects: [make],
      },
      second,
    ],
  }) as never;

describe('Voice of Resurgence', () => {
  it('prints as the single line the card has', () => {
    const card = parseCard(voice(true));
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Whenever an opponent casts a spell during your turn and when this creature dies, create a green and white Elemental creature token with "This token\'s power and toughness are each equal to the number of creatures you control."',
    );
  });

  it('refuses the joined printing without a matching death trigger', () => {
    expect(() =>
      parseCard(
        voice(true, {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        }),
      ),
    ).toThrow(/printedAlsoWhenSelfDies/);
  });

  it('prints two lines without the field', () => {
    expect(renderOracleText(parseCard(voice(false))).split('\n')).toHaveLength(2);
  });
});
