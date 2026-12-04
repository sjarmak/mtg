/** The closed transforming double-faced creature subset (CR 712, CR 701.28). */
import {
  AbilitySchema,
  cardManaValue,
  cardShapes,
  ModelAbilitySchema,
  parseCard,
  renderOracleText,
  transformedPermanentFaceOf,
  validateCard,
} from '@mtg/dsl';
import { describe, expect, it } from 'vitest';

const ACTIVATED = {
  kind: 'activated' as const,
  cost: { mana: { generic: 4, G: 1 } },
  transformSelf: true as const,
  effects: [],
};

const PROWLER = {
  kind: 'creature' as const,
  id: 'tst-1-moss-prowler',
  name: 'Moss Prowler',
  rarity: 'common' as const,
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { G: 1 },
  colors: ['G' as const],
  subtypes: ['Werewolf', 'Horror'],
  power: 2,
  toughness: 1,
  abilities: [ACTIVATED],
  backFace: {
    kind: 'creature' as const,
    name: 'Moss Devourer',
    colors: [],
    subtypes: ['Eldrazi', 'Werewolf'],
    keywords: ['flying' as const],
    power: 4,
    toughness: 4,
  },
};

function upkeep(lastTurnSpells: 'none' | 'twoOrMoreByOnePlayer') {
  return {
    kind: 'triggered' as const,
    condition: 'beginningOfEachPlayersUpkeep' as const,
    transformSelf: true as const,
    lastTurnSpells,
    effects: [],
  };
}

const WEREWOLF = {
  kind: 'creature' as const,
  id: 'tst-2-hamlet-tanner',
  name: 'Hamlet Tanner',
  rarity: 'common' as const,
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R' as const],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [upkeep('none')],
  backFace: {
    kind: 'creature' as const,
    name: 'Tanner of the Moon',
    colors: ['R' as const],
    subtypes: ['Werewolf'],
    keywords: ['trample' as const],
    power: 4,
    toughness: 3,
    abilities: [upkeep('twoOrMoreByOnePlayer')],
  },
};

describe('transforming double-faced creatures', () => {
  it('prints both faces of an activated transform', () => {
    const card = parseCard(PROWLER);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe('{4}{G}: Transform this creature.\n//\nFlying');
    expect(cardShapes(card)).toContain('doubleFaced');
  });

  it('prints the werewolf upkeep pair on both faces', () => {
    expect(renderOracleText(parseCard(WEREWOLF))).toBe(
      [
        'At the beginning of each upkeep, if no spells were cast last turn, transform this creature.',
        '//',
        'Trample',
        'At the beginning of each upkeep, if a player cast two or more spells last turn, transform this creature.',
      ].join('\n'),
    );
  });

  it('gives the transformed permanent its own colors and the front mana value (CR 712.8e)', () => {
    const face = transformedPermanentFaceOf(
      parseCard(PROWLER) as Extract<ReturnType<typeof parseCard>, { kind: 'creature' }>,
    )!;
    expect(face.name).toBe('Moss Devourer');
    expect(face.colors).toEqual([]);
    expect(face.power).toBe(4);
    expect(cardManaValue(face)).toBe(1);
    expect(face.id).toBe(PROWLER.id);
  });

  it('keeps the transform vocabulary out of the model schemas', () => {
    expect(AbilitySchema.safeParse(ACTIVATED).success).toBe(true);
    expect(ModelAbilitySchema.safeParse(ACTIVATED).success).toBe(false);
    expect(ModelAbilitySchema.safeParse(upkeep('none')).success).toBe(false);
  });

  it.each([
    ['a transform on a single-faced creature', { ...PROWLER, backFace: undefined }],
    ['a front that cannot reach its back', { ...PROWLER, abilities: [] }],
    [
      'a transform with a second payload',
      {
        ...PROWLER,
        abilities: [
          { ...ACTIVATED, effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
        ],
      },
    ],
    [
      'a transform with a tap cost',
      { ...PROWLER, abilities: [{ ...ACTIVATED, cost: { mana: { G: 1 }, tapSelf: true } }] },
    ],
    ['an optional transform trigger', { ...WEREWOLF, abilities: [{ ...upkeep('none'), optional: true }] }],
    [
      'a transform trigger on another event',
      { ...WEREWOLF, abilities: [{ ...upkeep('none'), condition: 'beginningOfYourUpkeep' }] },
    ],
    [
      'a transform trigger without the werewolf gate',
      { ...WEREWOLF, abilities: [{ ...upkeep('none'), lastTurnSpells: undefined }] },
    ],
    [
      'a werewolf gate without the transform',
      {
        ...WEREWOLF,
        abilities: [
          {
            ...upkeep('none'),
            transformSelf: undefined,
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
          upkeep('none'),
        ],
      },
    ],
    [
      'a back-face transform ability that is not closed',
      {
        ...WEREWOLF,
        backFace: {
          ...WEREWOLF.backFace,
          abilities: [{ ...upkeep('twoOrMoreByOnePlayer'), optional: true }],
        },
      },
    ],
  ])('refuses %s', (_label, input) => {
    expect(validateCard(input).map((found) => found.code)).toContain('TRANSFORM_INVALID');
  });
});
