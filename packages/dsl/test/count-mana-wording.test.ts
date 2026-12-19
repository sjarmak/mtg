import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src';

const land = (name: string, produces: string[], count: object, generic = 0) =>
  parseCard({
    kind: 'land',
    id: name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name,
    rarity: 'rare',
    set: { code: 'REF', collectorNumber: 1 },
    colors: [],
    producesMana: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic, hasX: false }, tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'addMana', produces, amount: count }],
      },
    ],
  });
const tally = (filter: object, whose: 'you' | 'each', printed?: 'forEach') => ({
  kind: 'filteredCount',
  zone: 'battlefield',
  whose,
  filter,
  ...(printed === undefined ? {} : { printed }),
});

describe('counted mana printed as "for each"', () => {
  it('preserves tapped battlefield counts without admitting tapped cards in other zones', () => {
    const count = { ...tally({ cardTypes: ['land'], tapped: true }, 'you', 'forEach'), whose: 'opponent' };
    expect(renderOracleText(land('Probe Land', ['R'], count))).toBe(
      '{T}: Add {R} for each tapped land your opponents control.',
    );
    for (const zone of ['hand', 'graveyard']) {
      expect(() => land('Probe Land', ['R'], { ...count, zone })).toThrow();
    }
  });

  it('admits positive life rates only in hand-authored life amounts', () => {
    const amount = {
      kind: 'ratePer',
      rate: 2,
      each: { kind: 'landsWithSubtype', subtype: 'Plains', whose: 'you' },
    };
    const effect = { kind: 'gainLife', amount, target: { kind: 'noTarget' } };
    expect(CardEffectSchema.parse(effect)).toEqual(effect);
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    expect(
      CardEffectSchema.safeParse({ kind: 'drawCards', count: amount, target: effect.target }).success,
    ).toBe(false);
    expect(CardEffectSchema.safeParse({ kind: 'dealDamage', amount, target: effect.target }).success).toBe(
      false,
    );
    for (const rate of [-2, 0]) {
      expect(CardEffectSchema.safeParse({ ...effect, amount: { ...amount, rate } }).success).toBe(false);
    }
    const card = parseCard({
      kind: 'sorcery',
      id: 'tst-counted-life',
      name: 'Probe Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      colors: ['W'],
      manaCost: { W: 1 },
      effects: [effect],
    });
    expect(renderOracleText(card)).toBe('You gain 2 life for each Plains you control.');
  });

  it.each([
    [{ subtypes: ['Elf'] }, 'Elves you control', 'Elf you control'],
    [
      { cardTypes: ['creature'], keywordAbilities: ['defender'] },
      'creatures you control with defender',
      'creature you control with defender',
    ],
  ])('preserves a native battlefield tally and its printed form: %j', (filter, plural, singular) => {
    const count = { kind: 'countMatching', filter };
    expect(renderOracleText(land('Probe Land', ['G'], count))).toBe(
      `{T}: Add an amount of {G} equal to the number of ${plural}.`,
    );
    expect(renderOracleText(land('Probe Land', ['G'], { ...count, printed: 'forEach' }))).toBe(
      `{T}: Add {G} for each ${singular}.`,
    );
    expect(() => land('Probe Land', ['G', 'R'], { ...count, printed: 'forEach' })).toThrow();
  });

  it.each([
    ['G', { cardTypes: ['creature'] }, 'you', 0, '{T}: Add {G} for each creature you control.'],
    ['U', { cardTypes: ['artifact'] }, 'you', 0, '{T}: Add {U} for each artifact you control.'],
    ['W', { cardTypes: ['enchantment'] }, 'you', 0, '{T}: Add {W} for each enchantment you control.'],
    ['B', { subtypes: ['Swamp'] }, 'you', 2, '{2}, {T}: Add {B} for each Swamp you control.'],
    ['C', { subtypes: ['Locus'] }, 'each', 0, '{T}: Add {C} for each Locus on the battlefield.'],
  ] as const)('prints %s counted by %j', (color, filter, whose, generic, expected) => {
    expect(renderOracleText(land('Probe Land', [color], tally(filter, whose, 'forEach'), generic))).toBe(
      expected,
    );
  });

  it('keeps the equal-to templating when the card does not print "for each"', () => {
    expect(renderOracleText(land('Probe Land', ['G'], tally({ cardTypes: ['creature'] }, 'you')))).toBe(
      '{T}: Add an amount of {G} equal to the number of creatures you control.',
    );
  });

  describe('any one color counted as X', () => {
    const anyColor = ['W', 'U', 'B', 'R', 'G'];
    const gates = (extra: object = {}, printed: 'X' | 'forEach' | null = 'X') => ({
      ...tally({ subtypes: ['Gate'] }, 'you'),
      ...extra,
      ...(printed === null ? {} : { printed }),
    });
    it.each([
      [
        { excludeSource: true },
        '{2}, {T}: Add X mana of any one color, where X is the number of other Gates you control.',
      ],
      [{}, '{2}, {T}: Add X mana of any one color, where X is the number of Gates you control.'],
    ])('prints %j', (extra, expected) => {
      expect(renderOracleText(land('Probe Gate', anyColor, gates(extra), 2))).toBe(expected);
    });

    it('keeps the equal-to templating without the X presentation', () => {
      expect(renderOracleText(land('Probe Gate', anyColor, gates({}, null), 2))).toBe(
        '{2}, {T}: Add an amount of {W} or {U} or {B} or {R} or {G} equal to the number of Gates you control.',
      );
    });

    it('refuses a presentation its effect would ignore', () => {
      expect(() => land('Probe Gate', ['G'], gates({}, 'X'), 2)).toThrow(/no "X" form/);
      expect(() => land('Probe Gate', anyColor, gates({}, 'forEach'), 2)).toThrow(/no "forEach" form/);
    });
  });

  it('refuses a counted quantity beside a choice of colors', () => {
    expect(() =>
      land('Probe Land', ['G', 'R'], tally({ cardTypes: ['creature'] }, 'you', 'forEach')),
    ).toThrow(/choice of colors/);
  });
});
