/**
 * `Condition`: the predicate a CR 611.2c conditional continuous effect asks.
 *
 * `condition.ts` argues the shape; these tests are the three claims that
 * matter for a value that has to survive a worker boundary and drive a
 * kernel evaluator it never imports: it parses representative members of the
 * vocabulary, round-trips through the serialization boundary the design docblock
 * promises, and it carries no function anywhere in its shape.
 */
import { describe, expect, it } from 'vitest';
import {
  AnyCreatureHasCounterConditionSchema,
  ConditionSchema,
  ControllerLifeAtLeastConditionSchema,
  ControllerLifeBelowConditionSchema,
  ControlsSubtypeConditionSchema,
  EnchantedCreaturePowerAtLeastConditionSchema,
  OpponentGraveyardAtLeastConditionSchema,
  renderOracleText,
  validateCard,
} from '../src/index';
import type { CardInput, Condition } from '../src/index';
import { parseCard, safeParseCard } from '../src/parse';

describe('ControlsSubtypeConditionSchema', () => {
  it('parses a threshold over a named subtype', () => {
    const parsed = ControlsSubtypeConditionSchema.parse({
      kind: 'controlsSubtype',
      subtype: 'Merfolk',
      atLeast: 3,
    });
    expect(parsed).toEqual({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 3 });
  });

  it('refuses a threshold below one, since a floor of zero is unconditional', () => {
    expect(
      ControlsSubtypeConditionSchema.safeParse({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 0 })
        .success,
    ).toBe(false);
  });

  it('refuses a non-integer threshold', () => {
    expect(
      ControlsSubtypeConditionSchema.safeParse({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 1.5 })
        .success,
    ).toBe(false);
  });
});

describe('AnyCreatureHasCounterConditionSchema', () => {
  it('parses a board-wide presence check over a named counter kind', () => {
    const parsed = AnyCreatureHasCounterConditionSchema.parse({
      kind: 'anyCreatureHasCounter',
      counter: 'gloom',
    });
    expect(parsed).toEqual({ kind: 'anyCreatureHasCounter', counter: 'gloom' });
  });

  it('carries no atLeast field: presence, not a threshold', () => {
    const parsed = AnyCreatureHasCounterConditionSchema.parse({
      kind: 'anyCreatureHasCounter',
      counter: 'gloom',
    });
    expect('atLeast' in parsed).toBe(false);
  });

  it('refuses a counter kind outside CounterKindSchema', () => {
    expect(
      AnyCreatureHasCounterConditionSchema.safeParse({ kind: 'anyCreatureHasCounter', counter: 'nope' })
        .success,
    ).toBe(false);
  });
});

describe('OpponentGraveyardAtLeastConditionSchema', () => {
  it('parses a threshold over the other seat graveyard', () => {
    const parsed = OpponentGraveyardAtLeastConditionSchema.parse({
      kind: 'opponentGraveyardAtLeast',
      atLeast: 10,
    });
    expect(parsed).toEqual({ kind: 'opponentGraveyardAtLeast', atLeast: 10 });
  });

  it('refuses a floor of zero, which is unconditional rather than conditional', () => {
    expect(
      OpponentGraveyardAtLeastConditionSchema.safeParse({ kind: 'opponentGraveyardAtLeast', atLeast: 0 })
        .success,
    ).toBe(false);
  });

  it('names no player and no filter: the seat and the whole graveyard are both fixed', () => {
    const parsed = OpponentGraveyardAtLeastConditionSchema.parse({
      kind: 'opponentGraveyardAtLeast',
      atLeast: 10,
    });
    expect(Object.keys(parsed).sort()).toEqual(['atLeast', 'kind']);
  });
});

describe('ControllerLifeAtLeastConditionSchema', () => {
  it('parses a live controller-life floor', () => {
    const parsed = ControllerLifeAtLeastConditionSchema.parse({
      kind: 'controllerLifeAtLeast',
      atLeast: 30,
    });
    expect(parsed).toEqual({ kind: 'controllerLifeAtLeast', atLeast: 30 });
  });

  it('refuses a floor of zero, which is unconditional rather than conditional', () => {
    expect(
      ControllerLifeAtLeastConditionSchema.safeParse({ kind: 'controllerLifeAtLeast', atLeast: 0 }).success,
    ).toBe(false);
  });

  it('does not impose an arbitrary ceiling on Magic life totals', () => {
    expect(
      ControllerLifeAtLeastConditionSchema.safeParse({
        kind: 'controllerLifeAtLeast',
        atLeast: Number.MAX_SAFE_INTEGER,
      }).success,
    ).toBe(true);
  });
});

describe('ControllerLifeBelowConditionSchema', () => {
  it('parses a live controller-life ceiling', () => {
    const parsed = ControllerLifeBelowConditionSchema.parse({
      kind: 'controllerLifeBelow',
      fewerThan: 7,
    });
    expect(parsed).toEqual({ kind: 'controllerLifeBelow', fewerThan: 7 });
  });

  it('refuses a ceiling of zero, which can never be satisfied', () => {
    expect(
      ControllerLifeBelowConditionSchema.safeParse({ kind: 'controllerLifeBelow', fewerThan: 0 }).success,
    ).toBe(false);
  });
});

describe('ConditionSchema', () => {
  it('discriminates on kind, so an unrecognized member is rejected rather than coerced', () => {
    expect(ConditionSchema.safeParse({ kind: 'inGraveyard', subtype: 'Merfolk' }).success).toBe(false);
  });

  it('has exactly the reviewed members this schema has shipped, in declaration order', () => {
    expect(ConditionSchema.options.map((option) => [...option.shape.kind.values])).toEqual([
      ['countComparison'],
      ['controlsSubtype'],
      ['anyCreatureHasCounter'],
      ['controlsCreatureWithCounter'],
      ['selfIsMonstrous'],
      ['selfIsRenowned'],
      ['selfIsEquipped'],
      ['opponentGraveyardAtLeast'],
      ['opponentUndamagedThisTurn'],
      ['controllerLifeAtLeast'],
      ['controllerLifeBelow'],
      ['controllerLifeAtMost'],
      ['opponentLifeAtMost'],
      ['controllerLibraryAtLeast'],
      ['controllerTopLibraryHasColor'],
      ['battlefieldCountBelow'],
      ['controlsNoneOfSubtypes'],
      ['selfCounterCountBelow'],
      ['selfCounterCountAtLeast'],
      ['sourceKicked'],
      ['tributeNotPaid'],
      ['manaColorSpent'],
      ['enchantedCreaturePowerAtLeast'],
      ['enchantedCreatureUntapped'],
      ['selfUntapped'],
      ['controllerAttackedThisTurn'],
      ['creatureDiedThisTurn'],
      ['controllerPermanentLeftThisTurn'],
      ['landEnteredThisTurn'],
      ['duringYourTurn'],
      ['selfNotPairedWithSoulbond'],
      ['controlsCreatureWithCounters'],
      ['devotionLessThan'],
    ]);
  });

  it('parses a board-wide counter condition through the union, not just the member schema', () => {
    const condition: Condition = ConditionSchema.parse({
      kind: 'anyCreatureHasCounter',
      counter: 'gloom',
    });
    expect(condition).toEqual({ kind: 'anyCreatureHasCounter', counter: 'gloom' });
  });

  it('is serializable: no closures anywhere in the parsed shape', () => {
    const condition: Condition = ConditionSchema.parse({
      kind: 'controlsSubtype',
      subtype: 'Merfolk',
      atLeast: 3,
    });
    // The determinism constraint `condition.ts` argues, checked on the value
    // rather than assumed from the schema: JSON round-trips a function as
    // `undefined` or drops the key, so a survived closure would show up as a
    // shape mismatch here.
    const roundTripped = JSON.parse(JSON.stringify(condition)) as Condition;
    expect(roundTripped).toEqual(condition);

    for (const value of Object.values(condition)) {
      expect(typeof value).not.toBe('function');
    }
  });

  it('survives structuredClone unchanged, the same boundary GameState crosses', () => {
    const condition: Condition = ConditionSchema.parse({
      kind: 'controlsSubtype',
      subtype: 'Merfolk',
      atLeast: 3,
    });
    expect(structuredClone(condition)).toEqual(condition);
  });
});

/**
 * The printed half. A conditional static whose text omits the condition
 * describes a strictly better card than the one the kernel runs, and the
 * kernel's half of this field has been enforced since it existed: `oracle.ts`
 * dropped `enabledWhile` on the floor, so "Creatures you control get +1/+1."
 * was the whole printed sentence of an ability that applied only sometimes.
 */
describe('a conditional static, printed', () => {
  function lord(condition: Condition): CardInput {
    return {
      kind: 'creature',
      id: 'tst-conditional-lord',
      name: 'Tidecaller Elder',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 9 },
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      subtypes: ['Merfolk'],
      supertypes: [],
      keywords: [],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
          enabledWhile: condition,
        },
      ],
    } as unknown as CardInput;
  }

  it('says the condition in front of the sentence it governs', () => {
    const card = parseCard(lord({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 1 }));
    expect(renderOracleText(card)).toContain(
      'As long as you control a Merfolk, creatures you control get +1/+1.',
    );
  });

  it('prints a floor above one as the floor it is', () => {
    const card = parseCard(lord({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 3 }));
    expect(renderOracleText(card)).toContain(
      'As long as you control three or more Merfolk, creatures you control get +1/+1.',
    );
  });

  it('leaves an unconditional static exactly as it was', () => {
    const input = lord({ kind: 'controlsSubtype', subtype: 'Merfolk', atLeast: 1 });
    const abilities = (input as unknown as { abilities: Record<string, unknown>[] }).abilities;
    const first = abilities[0];
    if (first === undefined) throw new Error('no ability');
    delete first.enabledWhile;
    expect(renderOracleText(parseCard(input))).toContain('Creatures you control get +1/+1.');
    expect(renderOracleText(parseCard(input))).not.toContain('As long as');
  });

  it('prints a board-wide counter condition as presence, not a floor', () => {
    const card = parseCard(lord({ kind: 'anyCreatureHasCounter', counter: 'gloom' }));
    expect(renderOracleText(card)).toContain(
      'As long as any creature has a gloom counter, creatures you control get +1/+1.',
    );
  });

  it("prints a graveyard threshold in Jace's Phantasm's own words", () => {
    const card = parseCard(lord({ kind: 'opponentGraveyardAtLeast', atLeast: 10 }));
    expect(renderOracleText(card)).toContain(
      'As long as an opponent has ten or more cards in their graveyard, creatures you control get +1/+1.',
    );
  });

  it('prints your own hand counts as the second-person hand Magic prints', () => {
    const hand = (comparison: 'EQ' | 'GE' | 'LE' | 'LT', threshold: number): Condition => ({
      kind: 'countComparison',
      count: { kind: 'filteredCount', zone: 'hand', whose: 'you', filter: {} },
      comparison,
      threshold,
    });
    const rendered = (comparison: 'EQ' | 'GE' | 'LE' | 'LT', threshold: number) =>
      renderOracleText(parseCard(lord(hand(comparison, threshold))));
    expect(rendered('EQ', 0)).toContain(
      'As long as you have no cards in hand, creatures you control get +1/+1.',
    );
    expect(rendered('GE', 7)).toContain(
      'As long as you have seven or more cards in hand, creatures you control get +1/+1.',
    );
    expect(rendered('LE', 1)).toContain(
      'As long as you have one or fewer cards in hand, creatures you control get +1/+1.',
    );
    expect(rendered('LT', 7)).toContain(
      'As long as you have fewer than seven cards in hand, creatures you control get +1/+1.',
    );
  });

  it('keeps the third-person rendering for every zone and seat that is not your hand', () => {
    const elsewhere = (count: { zone: 'hand' | 'graveyard'; whose: 'you' | 'opponent' }) =>
      renderOracleText(
        parseCard(
          lord({
            kind: 'countComparison',
            count: { kind: 'filteredCount', ...count, filter: {} },
            comparison: 'EQ',
            threshold: 0,
          }),
        ),
      );
    expect(elsewhere({ zone: 'hand', whose: 'opponent' })).toContain(
      "there are no cards in an opponent's hand",
    );
    expect(elsewhere({ zone: 'graveyard', whose: 'you' })).toContain('there are no cards in your graveyard');
  });
});

describe('turn-history conditions (Raid, Morbid, Revolt)', () => {
  const trigger = (interveningIf: Condition) =>
    parseCard({
      kind: 'enchantment',
      id: 'tst-history-trigger',
      name: 'History Trigger',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 902 },
      manaCost: { generic: 1 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          interveningIf,
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });

  it.each([
    [{ kind: 'controllerAttackedThisTurn' }, 'if you attacked this turn'],
    [{ kind: 'creatureDiedThisTurn' }, 'if a creature died this turn'],
    [
      { kind: 'controllerPermanentLeftThisTurn' },
      'if a permanent left the battlefield under your control this turn',
    ],
  ] as const)('prints %j as an intervening if', (condition, phrase) => {
    const card = trigger(condition);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toContain(`At the beginning of your end step, ${phrase}`);
  });

  it('prints Revolt exactly as the pinned Aether Revolt Oracle line', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'tst-revolt-pin',
      name: 'Revolt Pin',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 7 },
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      subtypes: ['Elf'],
      supertypes: [],
      keywords: [],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          printedAbilityWord: 'Revolt',
          printedSourceReference: 'thisCreature',
          interveningIf: { kind: 'controllerPermanentLeftThisTurn' },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfPermanent' } },
          ],
        },
      ],
    } as unknown as CardInput);
    expect(renderOracleText(card)).toBe(
      'Revolt — At the beginning of your end step, if a permanent left the battlefield under your control this turn, put a +1/+1 counter on this creature.',
    );
  });
});

describe('Revolt entry counter printing', () => {
  it('prints the pinned Aether Revolt line', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'tst-revolt-counter',
      name: 'Revolt Liberator',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 5 },
      manaCost: { W: 1 },
      colors: ['W'],
      power: 1,
      toughness: 1,
      printedEntryReference: 'thisCreature',
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: 1,
        onlyIfPermanentLeftThisTurn: true,
        printedAbilityWord: 'Revolt',
      },
    } as unknown as CardInput);
    expect(renderOracleText(card)).toBe(
      'Revolt — This creature enters with a +1/+1 counter on it if a permanent left the battlefield under your control this turn.',
    );
  });
});

describe('EnchantedCreaturePowerAtLeastConditionSchema (#461)', () => {
  it('parses a positive integer threshold and survives serialization boundaries', () => {
    const parsed = EnchantedCreaturePowerAtLeastConditionSchema.parse({
      kind: 'enchantedCreaturePowerAtLeast',
      atLeast: 4,
    });
    expect(parsed).toEqual({ kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 });
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
    expect(structuredClone(parsed)).toEqual(parsed);
  });

  it('refuses zero, negative, non-integer, and extra fields', () => {
    expect(
      EnchantedCreaturePowerAtLeastConditionSchema.safeParse({
        kind: 'enchantedCreaturePowerAtLeast',
        atLeast: 0,
      }).success,
    ).toBe(false);
    expect(
      EnchantedCreaturePowerAtLeastConditionSchema.safeParse({
        kind: 'enchantedCreaturePowerAtLeast',
        atLeast: -1,
      }).success,
    ).toBe(false);
    expect(
      EnchantedCreaturePowerAtLeastConditionSchema.safeParse({
        kind: 'enchantedCreaturePowerAtLeast',
        atLeast: 3.5,
      }).success,
    ).toBe(false);
    expect(
      EnchantedCreaturePowerAtLeastConditionSchema.safeParse({
        kind: 'enchantedCreaturePowerAtLeast',
        atLeast: 4,
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('validates and renders Arachnus Web and Domestication exactly', () => {
    const arachnusWeb = parseCard({
      kind: 'enchantment',
      id: 'tst-arachnus-web',
      name: 'Arachnus Web',
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 163 },
      manaCost: { generic: 2, G: 1 },
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        printedModificationsBeforeAbilities: true,
        modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }, { kind: 'cantActivateAbilities' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
          printedSourceReference: 'thisAura',
        },
      ],
    } as unknown as CardInput);
    expect(validateCard(arachnusWeb)).toEqual([]);
    expect(renderOracleText(arachnusWeb)).toBe(
      "Enchant creature\nEnchanted creature can't attack or block, and its activated abilities can't be activated.\nAt the beginning of the end step, if enchanted creature's power is 4 or greater, destroy this Aura.",
    );

    const domestication = parseCard({
      kind: 'enchantment',
      id: 'tst-domestication',
      name: 'Domestication',
      rarity: 'rare',
      set: { code: 'M14', collectorNumber: 53 },
      manaCost: { generic: 2, U: 2 },
      colors: ['U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        printedModificationsBeforeAbilities: true,
        modifications: [{ kind: 'gainControl' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
          printedSourceReference: 'thisAura',
        },
      ],
    } as unknown as CardInput);
    expect(validateCard(domestication)).toEqual([]);
    expect(renderOracleText(domestication)).toBe(
      "Enchant creature\nYou control enchanted creature.\nAt the beginning of your end step, if enchanted creature's power is 4 or greater, sacrifice this Aura.",
    );
  });

  it('accepts enchantedCreaturePowerAtLeast on a permanent Aura', () => {
    const card = parseCard({
      kind: 'enchantment',
      id: 'tst-permanent-aura',
      name: 'Arachnus Web',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 10 },
      manaCost: { generic: 2, G: 1 },
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'permanent',
        modifications: [{ kind: 'cantAttack' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
          printedSourceReference: 'thisAura',
        },
      ],
    } as unknown as CardInput);
    expect(validateCard(card)).toEqual([]);
  });

  it('rejects enchantedCreaturePowerAtLeast and enchantedCreatureUntapped on non-Auras and land Auras', () => {
    const nonAuraEnchantment = safeParseCard({
      kind: 'enchantment',
      id: 'tst-non-aura-power-cond',
      name: 'History Trigger',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 11 },
      manaCost: { generic: 1 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    expect(nonAuraEnchantment.ok).toBe(false);
    if (!nonAuraEnchantment.ok) {
      expect(nonAuraEnchantment.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
            path: 'abilities[0].interveningIf',
          }),
        ]),
      );
    }

    const creatureWithStatic = safeParseCard({
      kind: 'creature',
      id: 'tst-creature-power-cond',
      name: 'Tidecaller Elder',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 12 },
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      subtypes: ['Merfolk'],
      supertypes: [],
      keywords: [],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
          enabledWhile: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
        },
      ],
    });
    expect(creatureWithStatic.ok).toBe(false);
    if (!creatureWithStatic.ok) {
      expect(creatureWithStatic.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
            path: 'abilities[0].enabledWhile',
          }),
        ]),
      );
    }

    const landAura = safeParseCard({
      kind: 'enchantment',
      id: 'tst-land-aura-power-cond',
      name: 'History Trigger',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 13 },
      manaCost: { G: 1 },
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'land',
        modifications: [{ kind: 'doesNotUntap' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
          printedSourceReference: 'thisAura',
        },
      ],
    });
    expect(landAura.ok).toBe(false);
    if (!landAura.ok) {
      expect(landAura.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
            path: 'abilities[0].interveningIf',
          }),
        ]),
      );
    }

    const nonAuraUntapped = safeParseCard({
      kind: 'enchantment',
      id: 'tst-non-aura-untapped-cond',
      name: 'History Trigger',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 14 },
      manaCost: { generic: 1 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          interveningIf: { kind: 'enchantedCreatureUntapped' },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    expect(nonAuraUntapped.ok).toBe(false);
    if (!nonAuraUntapped.ok) {
      expect(nonAuraUntapped.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
            path: 'abilities[0].interveningIf',
          }),
        ]),
      );
    }
  });
});
