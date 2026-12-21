/** `onlyIfPaidSacrificeHadSubtype` (Falkenrath Aristocrat): printed text and where it is legal. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const PAID = { count: 1, filter: { cardTypes: ['creature'] } };

function counter(subtype: unknown, extra: Record<string, unknown> = {}) {
  return {
    kind: 'putCounters',
    counter: 'plusOnePlusOne',
    count: 1,
    target: { kind: 'selfCreature' },
    onlyIfPaidSacrificeHadSubtype: subtype,
    ...extra,
  };
}

function aristocrat(effect: unknown, cost: Record<string, unknown> = { sacrificeMatching: PAID }): CardInput {
  return {
    kind: 'creature',
    id: 'dka-falkenrath-aristocrat',
    name: 'Falkenrath Aristocrat',
    rarity: 'mythic',
    set: { code: 'DKA', collectorNumber: 1 },
    manaCost: { generic: 2, B: 1, R: 1 },
    colors: ['B', 'R'],
    subtypes: ['Vampire', 'Noble'],
    keywords: ['flying', 'haste'],
    keywordAbilities: [],
    power: 4,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
          tapSelf: false,
          sacrificeSelf: false,
          ...cost,
        },
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'grantKeywordUntilEndOfTurn', keyword: 'indestructible', target: { kind: 'selfCreature' } },
          effect,
        ],
      },
    ],
  } as unknown as CardInput;
}

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('onlyIfPaidSacrificeHadSubtype', () => {
  it('renders the printed Oracle text exactly', () => {
    expect(renderOracleText(parseCard(aristocrat(counter('Human'))))).toBe(
      'Flying, haste\nSacrifice a creature: This creature gains indestructible until end of turn. If the sacrificed creature was a Human, put a +1/+1 counter on this creature.',
    );
  });

  it('chooses the article by the subtype', () => {
    expect(renderOracleText(parseCard(aristocrat(counter('Elf'))))).toContain('was an Elf, put');
  });

  it('is legal only where one creature is sacrificed to pay', () => {
    expect(violationsOf(aristocrat(counter('Human')))).toEqual([]);
    expect(
      violationsOf(aristocrat(counter('Human'), { sacrificeMatching: undefined, sacrificeSelf: true })),
    ).not.toEqual([]);
    expect(violationsOf(aristocrat(counter('Human'), { sacrificeMatching: undefined }))).toContainEqual(
      expect.stringContaining('ABILITY_ILLEGAL_ON_CARD_TYPE'),
    );
  });

  it('is refused on a spell and on a trigger', () => {
    const spell = {
      kind: 'sorcery',
      id: 'tst-paid-subtype-spell',
      name: 'Paid Subtype Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 2, B: 1 },
      colors: ['B'],
      effects: [{ ...counter('Human'), target: { kind: 'targetCreature' } }],
    } as unknown as CardInput;
    expect(violationsOf(spell)).not.toEqual([]);
    const trigger = {
      ...aristocrat(counter('Human')),
      abilities: [{ kind: 'triggered', condition: 'selfAttacks', effects: [counter('Human')] }],
    } as unknown as CardInput;
    expect(violationsOf(trigger)).not.toEqual([]);
  });

  it('refuses a subtype that is not one capitalized word and any scope rider', () => {
    expect(violationsOf(aristocrat(counter('human')))).toContainEqual(
      expect.stringContaining('INVALID_SUBTYPE'),
    );
    expect(
      violationsOf(
        aristocrat(counter('Human', { timing: 'nextEndStep', target: { kind: 'selfPermanent' } })),
      ),
    ).not.toEqual([]);
  });
});
