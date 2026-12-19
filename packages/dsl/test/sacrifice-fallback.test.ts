/** `ifNoneSacrificed` (Xathrid Demon): printed text and where the fallback is legal. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const SACRIFICE = {
  kind: 'sacrificePermanent',
  target: { kind: 'noTarget' },
  excludeSource: true,
  filter: { cardTypes: ['creature'] },
};
const OPPONENTS_LOSE = {
  kind: 'loseLife',
  amount: { kind: 'sacrificedPermanentPowerThisResolution' },
  players: 'eachOpponent',
  target: { kind: 'noTarget' },
};

function demon(fallback: unknown, overrides: Record<string, unknown> = {}): CardInput {
  return {
    kind: 'creature',
    id: 'm10-xathrid-demon',
    name: 'Xathrid Demon',
    rarity: 'mythic',
    set: { code: 'M10', collectorNumber: 1 },
    manaCost: { generic: 3, B: 3 },
    colors: ['B'],
    subtypes: ['Demon'],
    keywords: ['flying', 'trample'],
    keywordAbilities: [],
    power: 7,
    toughness: 7,
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourUpkeep',
        printedSourceReference: 'thisCreature',
        effects: [{ ...SACRIFICE, ifNoneSacrificed: fallback, ...overrides }, OPPONENTS_LOSE],
      },
    ],
  } as unknown as CardInput;
}

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('ifNoneSacrificed', () => {
  it('renders the printed Oracle text exactly', () => {
    expect(renderOracleText(parseCard(demon({ tapSource: true, loseLife: 7 })))).toBe(
      "Flying, trample\nAt the beginning of your upkeep, sacrifice a creature other than this creature, then each opponent loses life equal to the sacrificed creature's power. If you can't sacrifice a creature, tap this creature and you lose 7 life.",
    );
  });

  it('is legal on a creature trigger and names its consequence in the text', () => {
    expect(violationsOf(demon({ tapSource: true, loseLife: 7 }))).toEqual([]);
    expect(renderOracleText(parseCard(demon({ tapSource: true, loseLife: 3 })))).toContain(
      'tap this creature and you lose 3 life.',
    );
  });

  it('refuses an empty fallback, a zero life loss, and a sacrifice that is not the controller own single one', () => {
    expect(violationsOf(demon({}))).toContainEqual(
      'EFFECT_PARAM_OUT_OF_RANGE abilities[0].effects[0].ifNoneSacrificed',
    );
    expect(violationsOf(demon({ loseLife: 0 }))).not.toEqual([]);
    expect(violationsOf(demon({ tapSource: true }, { count: 2 }))).toContainEqual(
      'EFFECT_PARAM_OUT_OF_RANGE abilities[0].effects[0].ifNoneSacrificed',
    );
    expect(violationsOf(demon({ tapSource: true }, { target: { kind: 'targetPlayer' } }))).not.toEqual([]);
  });

  it('refuses tapping the source from a spell or from a noncreature', () => {
    const spell = {
      kind: 'sorcery',
      id: 'tst-fallback-spell',
      name: 'Fallback Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 2, B: 1 },
      colors: ['B'],
      effects: [{ ...SACRIFICE, excludeSource: undefined, ifNoneSacrificed: { tapSource: true } }],
    } as unknown as CardInput;
    expect(violationsOf(spell)).toContainEqual(expect.stringContaining('EFFECT_ILLEGAL_ON_CARD_TYPE'));

    const enchantment = {
      kind: 'enchantment',
      id: 'tst-fallback-enchantment',
      name: 'Fallback Enchantment',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, B: 1 },
      colors: ['B'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ ...SACRIFICE, ifNoneSacrificed: { tapSource: true } }],
        },
      ],
    } as unknown as CardInput;
    expect(violationsOf(enchantment)).not.toEqual([]);
  });
});
