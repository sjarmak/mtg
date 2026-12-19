import { describe, expect, it } from 'vitest';
import { AbilitySchema, ModelAbilitySchema, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const NONCREATURE_TAX = {
  kind: 'staticPlayerRule' as const,
  players: 'eachPlayer' as const,
  rule: 'spellsCostMoreToCast' as const,
  spellFilter: { excludeCardTypes: ['creature' as const] },
  costIncrease: 1,
};

const THALIA = {
  kind: 'creature' as const,
  id: 'dka-024-thalia-guardian-of-thraben',
  name: 'Thalia, Guardian of Thraben',
  rarity: 'rare' as const,
  set: { code: 'DKA', collectorNumber: 24 },
  supertypes: ['legendary' as const],
  subtypes: ['Human', 'Soldier'],
  colors: ['W' as const],
  manaCost: { generic: 1, W: 1 },
  power: 2,
  toughness: 1,
  keywords: ['firstStrike' as const],
  abilities: [NONCREATURE_TAX],
};

const THORN_OF_AMETHYST = {
  kind: 'artifact' as const,
  id: 'lrw-262-thorn-of-amethyst',
  name: 'Thorn of Amethyst',
  rarity: 'rare' as const,
  set: { code: 'LRW', collectorNumber: 262 },
  manaCost: { generic: 2 },
  abilities: [NONCREATURE_TAX],
};

const SPHERE_OF_RESISTANCE = {
  kind: 'artifact' as const,
  id: 'exo-139-sphere-of-resistance',
  name: 'Sphere of Resistance',
  rarity: 'rare' as const,
  set: { code: 'EXO', collectorNumber: 139 },
  manaCost: { generic: 2 },
  abilities: [
    {
      kind: 'staticPlayerRule' as const,
      players: 'eachPlayer' as const,
      rule: 'spellsCostMoreToCast' as const,
      costIncrease: 1,
    },
  ],
};

const LODESTONE_GOLEM = {
  kind: 'creature' as const,
  id: 'wwk-127-lodestone-golem',
  name: 'Lodestone Golem',
  rarity: 'rare' as const,
  set: { code: 'WWK', collectorNumber: 127 },
  artifact: true,
  subtypes: ['Golem'],
  manaCost: { generic: 4 },
  power: 5,
  toughness: 3,
  abilities: [
    {
      kind: 'staticPlayerRule' as const,
      players: 'eachPlayer' as const,
      rule: 'spellsCostMoreToCast' as const,
      spellFilter: { excludeCardTypes: ['artifact' as const] },
      costIncrease: 1,
    },
  ],
};

describe('static spell cost increase DSL', () => {
  it('renders Thalia, Thorn of Amethyst, Sphere of Resistance, and Lodestone Golem exactly', () => {
    const thalia = parseCard(THALIA);
    expect(renderOracleText(thalia)).toBe('First strike\nNoncreature spells cost {1} more to cast.');
    expect(renderOracleText(parseCard(THORN_OF_AMETHYST))).toBe('Noncreature spells cost {1} more to cast.');
    expect(renderOracleText(parseCard(SPHERE_OF_RESISTANCE))).toBe('Spells cost {1} more to cast.');
    expect(renderOracleText(parseCard(LODESTONE_GOLEM))).toBe('Nonartifact spells cost {1} more to cast.');
    expect(AbilitySchema.safeParse(NONCREATURE_TAX).success).toBe(true);
    expect(ModelAbilitySchema.safeParse(NONCREATURE_TAX).success).toBe(false);
  });

  it('renders opponent, controller, typed, and higher-amount variants exactly', () => {
    const opponentTax = parseCard({
      ...SPHERE_OF_RESISTANCE,
      id: 'tax-opp',
      name: 'Opponent Tax',
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'spellsCostMoreToCast',
          costIncrease: 2,
        },
      ],
    });
    expect(renderOracleText(opponentTax)).toBe('Spells your opponents cast cost {2} more to cast.');

    const creatureTax = parseCard({
      ...SPHERE_OF_RESISTANCE,
      id: 'tax-creature',
      name: 'Creature Tax',
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachPlayer',
          rule: 'spellsCostMoreToCast',
          spellFilter: { cardTypes: ['creature'] },
          costIncrease: 2,
        },
      ],
    });
    expect(renderOracleText(creatureTax)).toBe('Creature spells cost {2} more to cast.');

    const selfTax = parseCard({
      ...SPHERE_OF_RESISTANCE,
      id: 'tax-self',
      name: 'Self Tax',
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'spellsCostMoreToCast',
          spellFilter: { excludeCardTypes: ['creature'] },
          costIncrease: 1,
        },
      ],
    });
    expect(renderOracleText(selfTax)).toBe('Noncreature spells you cast cost {1} more to cast.');
  });

  it('rejects invalid costIncrease, mismatched fields, and non-permanent placement', () => {
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'spellsCostMoreToCast' }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ ...NONCREATURE_TAX, costIncrease: 0 }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ ...NONCREATURE_TAX, costIncrease: -1 }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ ...NONCREATURE_TAX, costIncrease: 1.5 }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ ...NONCREATURE_TAX, spellFilter: {} }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [{ ...NONCREATURE_TAX, flashTimingReminder: true }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        ...THALIA,
        abilities: [
          {
            kind: 'staticPlayerRule',
            players: 'controller',
            rule: 'noMaximumHandSize',
            costIncrease: 1,
          },
        ],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        kind: 'instant',
        id: 'tax-instant',
        name: 'Illegal Tax Instant',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 1 },
        colors: ['W'],
        manaCost: { W: 1 },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        abilities: [NONCREATURE_TAX],
      }).ok,
    ).toBe(false);
  });
});
