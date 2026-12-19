import { describe, expect, it } from 'vitest';
import { AbilitySchema, ModelAbilitySchema, parseCard, renderOracleText } from '@mtg/dsl';

const OPPONENTS_MINUS_TWO = {
  kind: 'static' as const,
  scope: 'creaturesOpponentsControl' as const,
  subtype: null,
  modification: { kind: 'statBonus' as const, power: -2, toughness: -2 },
};

const OPPONENTS_MINUS_ONE_ZERO = {
  kind: 'static' as const,
  scope: 'creaturesOpponentsControl' as const,
  subtype: null,
  modification: { kind: 'statBonus' as const, power: -1, toughness: 0 },
};

const ELESH_NORN = {
  kind: 'creature' as const,
  id: 'nph-009-elesh-norn-dsl',
  name: 'Elesh Norn, Grand Cenobite',
  rarity: 'mythic' as const,
  set: { code: 'NPH', collectorNumber: 9 },
  supertypes: ['legendary'] as const,
  colors: ['W'] as const,
  manaCost: { generic: 5, W: 2 },
  power: 4,
  toughness: 7,
  subtypes: ['Phyrexian', 'Praetor'],
  keywords: ['vigilance'] as const,
  abilities: [
    {
      kind: 'static' as const,
      scope: 'otherCreaturesYouControl' as const,
      subtype: null,
      modification: { kind: 'statBonus' as const, power: 2, toughness: 2 },
    },
    OPPONENTS_MINUS_TWO,
  ],
};

const HAUNTER_OF_NIGHTVEIL = {
  kind: 'creature' as const,
  id: 'dgm-076-haunter-of-nightveil-dsl',
  name: 'Haunter of Nightveil',
  rarity: 'uncommon' as const,
  set: { code: 'DGM', collectorNumber: 76 },
  colors: ['U', 'B'] as const,
  manaCost: { generic: 3, U: 1, B: 1 },
  power: 3,
  toughness: 4,
  subtypes: ['Spirit'],
  abilities: [OPPONENTS_MINUS_ONE_ZERO],
};

const ONE_EYED_SCARECROW = {
  kind: 'creature' as const,
  id: 'isd-230-one-eyed-scarecrow-dsl',
  name: 'One-Eyed Scarecrow',
  rarity: 'common' as const,
  set: { code: 'ISD', collectorNumber: 230 },
  artifact: true,
  colors: [] as const,
  manaCost: { generic: 3 },
  power: 2,
  toughness: 3,
  subtypes: ['Scarecrow'],
  keywordAbilities: [{ kind: 'defender' as const }],
  abilities: [
    {
      ...OPPONENTS_MINUS_ONE_ZERO,
      filter: { keywords: ['flying' as const] },
    },
  ],
};

const SMOG_ELEMENTAL = {
  kind: 'creature' as const,
  id: 'gtc-079-smog-elemental-dsl',
  name: 'Smog Elemental',
  rarity: 'uncommon' as const,
  set: { code: 'GTC', collectorNumber: 79 },
  colors: ['B'] as const,
  manaCost: { generic: 4, B: 2 },
  power: 3,
  toughness: 3,
  subtypes: ['Elemental'],
  keywords: ['flying'] as const,
  abilities: [
    {
      kind: 'static' as const,
      scope: 'creaturesOpponentsControl' as const,
      subtype: null,
      filter: { keywords: ['flying' as const] },
      modification: { kind: 'statBonus' as const, power: -1, toughness: -1 },
    },
  ],
};

describe('creaturesOpponentsControl static scope', () => {
  it('parses and renders Elesh Norn, Haunter of Nightveil, One-Eyed Scarecrow, and Smog Elemental exactly', () => {
    expect(AbilitySchema.safeParse(OPPONENTS_MINUS_TWO).success).toBe(true);
    expect(AbilitySchema.safeParse(OPPONENTS_MINUS_ONE_ZERO).success).toBe(true);
    expect(renderOracleText(parseCard(ELESH_NORN))).toBe(
      'Vigilance\nOther creatures you control get +2/+2.\nCreatures your opponents control get -2/-2.',
    );
    expect(renderOracleText(parseCard(HAUNTER_OF_NIGHTVEIL))).toBe(
      'Creatures your opponents control get -1/-0.',
    );
    expect(renderOracleText(parseCard(ONE_EYED_SCARECROW))).toBe(
      'Defender\nCreatures with flying your opponents control get -1/-0.',
    );
    expect(renderOracleText(parseCard(SMOG_ELEMENTAL))).toBe(
      'Flying\nCreatures with flying your opponents control get -1/-1.',
    );
  });

  it('keeps creaturesOpponentsControl engine-only and outside ModelAbilitySchema', () => {
    expect(ModelAbilitySchema.safeParse(OPPONENTS_MINUS_TWO).success).toBe(false);
    expect(ModelAbilitySchema.safeParse(OPPONENTS_MINUS_ONE_ZERO).success).toBe(false);
  });

  it('rejects invalid deltas, incompatible filters, and scope-locked modifications', () => {
    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesOpponentsControl',
            subtype: null,
            modification: { kind: 'statBonus', power: 0, toughness: 0 },
          },
        ],
      }),
    ).toThrow(/no-op|STATIC_MODIFICATION_OUT_OF_RANGE/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesOpponentsControl',
            subtype: null,
            modification: { kind: 'statBonus', power: -100, toughness: -1 },
          },
        ],
      }),
    ).toThrow(/STATIC_MODIFICATION_OUT_OF_RANGE|power delta/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [{ ...OPPONENTS_MINUS_ONE_ZERO, filter: { orSelf: true } }],
      }),
    ).toThrow(/STATIC_FILTER_ILLEGAL_ON_SCOPE|other creatures you control/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [{ ...OPPONENTS_MINUS_ONE_ZERO, filter: { cardTypes: ['creature'] } }],
      }),
    ).toThrow(/STATIC_FILTER_ILLEGAL_ON_SCOPE|permanentsYouControl/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [{ ...OPPONENTS_MINUS_ONE_ZERO, filter: { plusOneCounter: true } }],
      }),
    ).toThrow(/STATIC_FILTER_ILLEGAL_ON_SCOPE|creaturesOpponentsControl/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [{ ...OPPONENTS_MINUS_ONE_ZERO, printedSubjectReference: 'thisCreature' }],
      }),
    ).toThrow(/printedSubjectReference/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesOpponentsControl',
            subtype: null,
            modification: { kind: 'addSubtype', subtype: 'Island' },
          },
        ],
      }),
    ).toThrow(/addSubtype|allLands/i);

    expect(() =>
      parseCard({
        ...HAUNTER_OF_NIGHTVEIL,
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesOpponentsControl',
            subtype: null,
            modification: { kind: 'doubleDamage' },
          },
        ],
      }),
    ).toThrow(/replacement|self/i);
  });
});
