/** Dearly Departed's graveyard-active entry replacement: shape, legality and printed text. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { STATIC_MODIFICATION_KINDS, parseCard, renderOracleText, safeParseCard } from '../src/index';
import { ModelStaticModificationSchema } from '../src/ability-shape';

const PRINTED =
  'Flying\nAs long as this creature is in your graveyard, each Human creature you control enters with an additional +1/+1 counter on it.';

function departed(overrides: Record<string, unknown> = {}, subtype = 'Human'): CardInput {
  return {
    kind: 'creature',
    id: 'isd-dearly-departed',
    name: 'Dearly Departed',
    rarity: 'rare',
    set: { code: 'ISD', collectorNumber: 16 },
    manaCost: { generic: 4, W: 2 },
    colors: ['W'],
    subtypes: ['Spirit'],
    keywordAbilities: [],
    keywords: ['flying'],
    power: 5,
    toughness: 5,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard', subtype },
        ...overrides,
      },
    ],
  } as CardInput;
}

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('Dearly Departed DSL', () => {
  it('renders the printed Oracle text exactly', () => {
    expect(renderOracleText(parseCard(departed()))).toBe(PRINTED);
  });

  it('is a hand-authored modification, absent from the generator schema', () => {
    expect(STATIC_MODIFICATION_KINDS).toContain(
      'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard',
    );
    expect(
      ModelStaticModificationSchema.safeParse({
        kind: 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard',
        subtype: 'Human',
      }).success,
    ).toBe(false);
  });

  it('names the subtype it reaches in the printed sentence', () => {
    expect(renderOracleText(parseCard(departed({}, 'Zombie')))).toContain('each Zombie creature you control');
  });

  it('is legal only as an unconditional self static printed "this creature" on a creature', () => {
    expect(violationsOf(departed())).toEqual([]);
    expect(violationsOf(departed({ scope: 'creaturesYouControl' }))).not.toEqual([]);
    expect(violationsOf(departed({ printedSubjectReference: undefined }))).toContainEqual(
      'ABILITY_ILLEGAL_ON_CARD_TYPE abilities[0].modification',
    );
    expect(
      violationsOf(departed({ enabledWhile: { kind: 'controlsSubtype', subtype: 'Human', atLeast: 1 } })),
    ).not.toEqual([]);
  });

  it('refuses a subtype that is not one capitalized word', () => {
    expect(violationsOf(departed({}, 'human'))).toContainEqual(
      'INVALID_SUBTYPE abilities[0].modification.subtype',
    );
    expect(violationsOf(departed({}, 'Human creature'))).not.toEqual([]);
  });
});
