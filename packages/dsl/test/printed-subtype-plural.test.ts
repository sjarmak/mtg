import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { ModelAbilitySchema, parseCard, renderOracleText, safeParseCard } from '../src/index';

function splicer(overrides: Record<string, unknown>, modification: unknown): CardInput {
  return {
    kind: 'creature',
    id: 'tst-splicer',
    name: 'Test Splicer',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['W'],
    manaCost: { generic: 2, W: 1 },
    subtypes: ['Human'],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: 'Golem',
        printedSubtypePlural: true,
        modification,
        ...overrides,
      },
    ],
  } as CardInput;
}

const firstStrike = { kind: 'grantKeyword', keyword: 'firstStrike' };
const bonus = { kind: 'statBonus', power: 1, toughness: 1 };

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => `${found.code} ${found.path}`);
}

describe('printedSubtypePlural', () => {
  it('prints the bare plural subject for both a keyword grant and a stat bonus', () => {
    expect(renderOracleText(parseCard(splicer({}, firstStrike)))).toBe(
      'Golems you control have first strike.',
    );
    expect(renderOracleText(parseCard(splicer({}, bonus)))).toBe('Golems you control get +1/+1.');
  });

  it('keeps the default creature-group subject when the flag is absent', () => {
    expect(renderOracleText(parseCard(splicer({ printedSubtypePlural: undefined }, firstStrike)))).toBe(
      'Golem creatures you control have first strike.',
    );
  });

  it('pluralizes by the subtype, not by a fixed word', () => {
    expect(renderOracleText(parseCard(splicer({ subtype: 'Elf' }, bonus)))).toBe(
      'Elves you control get +1/+1.',
    );
  });

  it.each([
    ['another scope', { scope: 'otherCreaturesYouControl' }],
    ['a self scope', { scope: 'self', subtype: null }],
    ['no subtype', { subtype: null }],
    ['a scope filter', { filter: { colors: ['W'] } }],
    ['a temporal gate', { activeDuring: 'turnsOtherThanYours' }],
    ['a condition', { enabledWhile: { kind: 'opponentUndamagedThisTurn' } }],
    ['a false flag', { printedSubtypePlural: false }],
  ])('refuses the flag on %s', (_label, overrides) => {
    expect(codes(splicer(overrides, firstStrike))).not.toEqual([]);
  });

  it('names the flag path for the illegal-scope refusal', () => {
    expect(codes(splicer({ scope: 'otherCreaturesYouControl' }, firstStrike))).toContain(
      'ABILITY_ILLEGAL_ON_CARD_TYPE abilities[0].printedSubtypePlural',
    );
  });

  it('keeps the field out of the generator-facing ability schema', () => {
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: 'Golem',
        printedSubtypePlural: true,
        modification: bonus,
      }).success,
    ).toBe(false);
  });
});
