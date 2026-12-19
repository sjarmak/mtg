import { describe, expect, it } from 'vitest';
import {
  ModelAbilitySchema,
  ModelEffectSchema,
  STANDARD_TREASURE_TOKEN,
  parseCard,
  renderOracleText,
  safeParseCard,
  type CardInput,
  type TokenSpec,
} from '../src/index';

const ANGEL_TOKEN: TokenSpec = {
  name: 'Angel',
  subtypes: ['Angel'],
  power: 4,
  toughness: 4,
  colors: ['W'],
  keywords: ['flying'],
};

const HUMAN_TOKEN: TokenSpec = {
  name: 'Human',
  subtypes: ['Human'],
  power: 1,
  toughness: 1,
  colors: ['R'],
  keywords: ['haste'],
};

function geistInput(overrides: Record<string, unknown> = {}): CardInput {
  return {
    id: 'isd-213',
    set: { code: 'ISD', collectorNumber: 213 },
    rarity: 'mythic',
    name: 'Geist of Saint Traft',
    kind: 'creature',
    manaCost: { generic: 1, W: 1, U: 1 },
    colors: ['W', 'U'],
    supertypes: ['legendary'],
    subtypes: ['Spirit', 'Cleric'],
    power: 2,
    toughness: 2,
    keywords: [],
    keywordAbilities: [{ kind: 'hexproof' }],
    printedKeywordReminders: ['hexproof'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'cardName',
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: ANGEL_TOKEN,
            entersAttacking: true,
            delayedDeparture: { when: 'endOfCombat', action: 'exile' },
          },
        ],
      },
    ],
    ...overrides,
  } as CardInput;
}

describe('r11-geist DSL validation and rendering', () => {
  const geistOracle =
    "Hexproof (This creature can't be the target of spells or abilities your opponents control.)\nWhenever Geist of Saint Traft attacks, create a 4/4 white Angel creature token with flying that's tapped and attacking. Exile that token at end of combat.";

  it('renders Geist of Saint Traft to its exact Oracle text', () => {
    const card = parseCard(geistInput());
    expect(renderOracleText(card)).toBe(geistOracle);
  });

  it('renders plural attacking tokens and next-end-step sacrifice accurately', () => {
    const plural = parseCard(
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'thisCreature',
            effects: [
              {
                kind: 'createToken',
                count: 2,
                token: ANGEL_TOKEN,
                entersAttacking: true,
                delayedDeparture: { when: 'endOfCombat', action: 'exile' },
              },
            ],
          },
        ],
      }),
    );
    expect(renderOracleText(plural)).toBe(
      "Hexproof (This creature can't be the target of spells or abilities your opponents control.)\nWhenever this creature attacks, create two 4/4 white Angel creature tokens with flying that are tapped and attacking. Exile those tokens at end of combat.",
    );

    const revolt = parseCard({
      id: 'avr-158',
      set: { code: 'AVR', collectorNumber: 158 },
      rarity: 'common',
      name: 'Thatcher Revolt',
      kind: 'sorcery',
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      effects: [
        {
          kind: 'createToken',
          count: 3,
          token: HUMAN_TOKEN,
          delayedDeparture: { when: 'nextEndStep', action: 'sacrifice' },
        },
      ],
    });
    expect(renderOracleText(revolt)).toBe(
      'Create three 1/1 red Human creature tokens with haste. Sacrifice those tokens at the beginning of the next end step.',
    );
  });

  it('distinguishes changed wording in rendered Oracle text', () => {
    const variants: CardInput[] = [
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'thisCreature',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                entersAttacking: true,
                delayedDeparture: { when: 'endOfCombat', action: 'exile' },
              },
            ],
          },
        ],
      }),
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                entersAttacking: true,
                delayedDeparture: { when: 'nextEndStep', action: 'exile' },
              },
            ],
          },
        ],
      }),
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                entersAttacking: true,
                delayedDeparture: { when: 'endOfCombat', action: 'sacrifice' },
              },
            ],
          },
        ],
      }),
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                delayedDeparture: { when: 'endOfCombat', action: 'exile' },
              },
            ],
          },
        ],
      }),
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                entersAttacking: true,
              },
            ],
          },
        ],
      }),
    ];
    for (const variant of variants) {
      expect(renderOracleText(parseCard(variant))).not.toBe(geistOracle);
    }
  });

  it('refuses invalid entersAttacking and cardName source-reference combinations', () => {
    const noncreatureAttacking = safeParseCard(
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              { kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN, entersAttacking: true },
            ],
          },
        ],
      }),
    );
    expect(noncreatureAttacking.ok).toBe(false);
    if (!noncreatureAttacking.ok) {
      expect(noncreatureAttacking.violations).toContainEqual(
        expect.objectContaining({
          code: 'EFFECT_CONDITION_INVALID',
          path: 'abilities[0].effects[0].entersAttacking',
        }),
      );
    }

    const redundantTapped = safeParseCard(
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: { ...ANGEL_TOKEN, entersTapped: true },
                entersAttacking: true,
              },
            ],
          },
        ],
      }),
    );
    expect(redundantTapped.ok).toBe(false);
    if (!redundantTapped.ok) {
      expect(redundantTapped.violations).toContainEqual(
        expect.objectContaining({
          code: 'EFFECT_CONDITION_INVALID',
          path: 'abilities[0].effects[0].entersAttacking',
        }),
      );
    }

    const opponentRecipient = safeParseCard(
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            printedSourceReference: 'cardName',
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: ANGEL_TOKEN,
                target: { kind: 'targetOpponent' },
                entersAttacking: true,
              },
            ],
          },
        ],
      }),
    );
    expect(opponentRecipient.ok).toBe(false);
    if (!opponentRecipient.ok) {
      expect(opponentRecipient.violations).toContainEqual(
        expect.objectContaining({
          code: 'EFFECT_CONDITION_INVALID',
          path: 'abilities[0].effects[0].entersAttacking',
        }),
      );
    }

    const sourceFreeCardName = safeParseCard(
      geistInput({
        abilities: [
          {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            printedSourceReference: 'cardName',
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      }),
    );
    expect(sourceFreeCardName.ok).toBe(false);
    if (!sourceFreeCardName.ok) {
      expect(sourceFreeCardName.violations).toContainEqual(
        expect.objectContaining({
          code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
          path: 'abilities[0].printedSourceReference',
        }),
      );
    }
  });

  it('keeps cardName, entersAttacking, and delayedDeparture outside generator schemas', () => {
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'cardName',
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      }).success,
    ).toBe(false);
    expect(
      ModelEffectSchema.safeParse({
        kind: 'createToken',
        count: 1,
        token: ANGEL_TOKEN,
        entersAttacking: true,
      }).success,
    ).toBe(false);
    expect(
      ModelEffectSchema.safeParse({
        kind: 'createToken',
        count: 1,
        token: ANGEL_TOKEN,
        delayedDeparture: { when: 'endOfCombat', action: 'exile' },
      }).success,
    ).toBe(false);
  });
});
