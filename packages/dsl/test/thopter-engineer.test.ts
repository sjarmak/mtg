import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { ModelAbilitySchema, parseCard, renderOracleText, safeParseCard } from '../src/index';

const THOPTER_ENGINEER_ORACLE =
  'When this creature enters, create a 1/1 colorless Thopter artifact creature token with flying.\n' +
  'Artifact creatures you control have haste. (They can attack and {T} as soon as they come under your control.)';

function engineer(filter: unknown, scope = 'creaturesYouControl', extra: object = {}): CardInput {
  return {
    kind: 'creature',
    id: 'ori-thopter-engineer',
    name: 'Thopter Engineer',
    rarity: 'uncommon',
    set: { code: 'ORI', collectorNumber: 165 },
    colors: ['R'],
    manaCost: { generic: 2, R: 1 },
    subtypes: ['Human', 'Artificer'],
    power: 1,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Thopter',
              power: 1,
              toughness: 1,
              subtypes: ['Thopter'],
              keywords: ['flying'],
              artifact: true,
            },
          },
        ],
      },
      {
        kind: 'static',
        scope,
        subtype: null,
        filter,
        printedReminder: true,
        modification: { kind: 'grantKeyword', keyword: 'haste' },
        ...extra,
      },
    ],
  } as unknown as CardInput;
}

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => found.code);
}

describe('a static scope narrowed by a conjunctive card type', () => {
  it('prints Thopter Engineer exactly', () => {
    const card = parseCard(engineer({ allCardTypes: ['artifact', 'creature'] }));
    expect(renderOracleText(card)).toBe(THOPTER_ENGINEER_ORACLE);
  });

  it('prints the same narrowing on an "other" scope with a subtype-free anthem', () => {
    const card = parseCard({
      ...engineer({ allCardTypes: ['artifact', 'creature'] }),
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          filter: { allCardTypes: ['artifact', 'creature'] },
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        },
      ],
    } as unknown as CardInput);
    expect(renderOracleText(card)).toBe('Other artifact creatures you control get +1/+1.');
  });

  it('refuses a conjunction that does not name creature, or sits on a scope with no creature noun', () => {
    expect(codes(engineer({ allCardTypes: ['artifact', 'enchantment'] }))).toContain(
      'STATIC_FILTER_ILLEGAL_ON_SCOPE',
    );
    expect(codes(engineer({ allCardTypes: ['artifact', 'creature'] }, 'allPermanents'))).toContain(
      'STATIC_FILTER_ILLEGAL_ON_SCOPE',
    );
  });

  it('keeps the filter outside the generator-facing ability schema', () => {
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        filter: { allCardTypes: ['artifact', 'creature'] },
        modification: { kind: 'grantKeyword', keyword: 'haste' },
      }).success,
    ).toBe(false);
  });
});
