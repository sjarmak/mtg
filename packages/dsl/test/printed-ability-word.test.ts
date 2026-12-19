import { describe, expect, it } from 'vitest';
import { ModelAbilitySchema, parseCard, renderOracleText, safeParseCard, type CardInput } from '../src/index';

function stinger(word: unknown): CardInput {
  return {
    kind: 'creature',
    id: 'tst-stinger',
    name: 'Test Stinger',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['B'],
    manaCost: { generic: 3, B: 1 },
    subtypes: ['Manticore'],
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        ...(word === undefined ? {} : { printedAbilityWord: word }),
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ],
  } as CardInput;
}

describe('a printed ability word on a triggered ability', () => {
  it('prefixes the trigger with the word and an em dash', () => {
    expect(renderOracleText(parseCard(stinger('Tail Spikes')))).toBe(
      'Tail Spikes — When this creature enters, you gain 2 life.',
    );
  });

  it('prints the plain trigger without it', () => {
    expect(renderOracleText(parseCard(stinger(undefined)))).toBe(
      'When this creature enters, you gain 2 life.',
    );
  });

  it.each(['tail spikes', 'Tail Spikes — ', 'Tail\nSpikes', '', 'A B C D E F', 'Spikes: 1'])(
    'refuses the word %j',
    (word) => {
      expect(safeParseCard(stinger(word)).ok).toBe(false);
    },
  );

  it('stays out of the generator-facing ability schema', () => {
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'triggered',
        condition: 'selfEnters',
        printedAbilityWord: 'Tail Spikes',
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      }).success,
    ).toBe(false);
  });
});

const hellbentHandEmpty = {
  kind: 'countComparison',
  comparison: 'EQ',
  threshold: 0,
  count: { kind: 'filteredCount', zone: 'hand', whose: 'you', filter: {} },
};

function jester(word: unknown): CardInput {
  return {
    kind: 'creature',
    id: 'tst-jester',
    name: 'Test Jester',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 2 },
    colors: ['B'],
    manaCost: { generic: 1, B: 1 },
    subtypes: ['Jester'],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        modification: { kind: 'statBonus', power: 2, toughness: 1 },
        enabledWhile: hellbentHandEmpty,
        printedSubjectReference: 'thisCreature',
        ...(word === undefined ? {} : { printedAbilityWord: word }),
      },
    ],
  } as CardInput;
}

describe('a printed ability word on a self static', () => {
  it('trails the sentence with the word, an em dash, and the condition', () => {
    expect(renderOracleText(parseCard(jester('Hellbent')))).toBe(
      'Hellbent — This creature gets +2/+1 as long as you have no cards in hand.',
    );
  });

  it('prints the plain conditioned static without it', () => {
    expect(renderOracleText(parseCard(jester(undefined)))).toBe(
      'As long as you have no cards in hand, this creature gets +2/+1.',
    );
  });

  it('refuses the word on a static that is not a creature self static', () => {
    const abilities = [
      {
        kind: 'static',
        scope: 'otherCreaturesYouControl',
        subtype: 'Jester',
        modification: { kind: 'statBonus', power: 1, toughness: 1 },
      },
    ];
    expect(safeParseCard({ ...jester(undefined), abilities } as CardInput).ok).toBe(true);
    expect(
      safeParseCard({
        ...jester(undefined),
        abilities: [{ ...abilities[0], printedAbilityWord: 'Hellbent' }],
      } as CardInput).ok,
    ).toBe(false);
  });

  it('stays out of the generator-facing static schema', () => {
    const modification = { kind: 'statBonus', power: 2, toughness: 1 };
    expect(ModelAbilitySchema.safeParse({ kind: 'static', scope: 'self', modification }).success).toBe(
      true,
    );
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'static',
        scope: 'self',
        modification,
        printedAbilityWord: 'Hellbent',
      }).success,
    ).toBe(false);
  });
});

describe('a printed ability word on an activated ability', () => {
  const glee = (word: unknown): CardInput =>
    ({
      kind: 'enchantment',
      id: 'tst-glee',
      name: 'Test Glee',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      colors: ['B'],
      manaCost: { generic: 2, B: 1 },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1 }, payLife: 2 },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          printedSourceReference: 'thisEnchantment',
          activateOnlyIfHandSizeAtMost: 0,
          ...(word === undefined ? {} : { printedAbilityWord: word }),
        },
      ],
    }) as unknown as CardInput;

  it('prefixes the activation with the word and an em dash', () => {
    expect(renderOracleText(parseCard(glee('Hellbent')))).toBe(
      'Hellbent — {1}, Pay 2 life: Draw a card. Activate only if you have no cards in hand.',
    );
  });

  it('prints the plain activation without it', () => {
    expect(renderOracleText(parseCard(glee(undefined)))).toBe(
      '{1}, Pay 2 life: Draw a card. Activate only if you have no cards in hand.',
    );
  });

  it('stays out of the generator-facing activated schema', () => {
    const base = {
      kind: 'activated',
      cost: { mana: { generic: 1 } },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    };
    expect(ModelAbilitySchema.safeParse(base).success).toBe(true);
    expect(ModelAbilitySchema.safeParse({ ...base, printedAbilityWord: 'Hellbent' }).success).toBe(false);
  });
});
