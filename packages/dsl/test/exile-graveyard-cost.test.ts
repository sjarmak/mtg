import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import {
  CardEffectSchema,
  EffectSchema,
  MechanicModelAbilitySchema,
  ModelAbilitySchema,
  ModelEffectSchema,
  mana,
  parseCard,
  renderOracleText,
  safeParseCard,
  validateCard,
} from '../src/index';

function landInput(abilities: readonly unknown[]): CardInput {
  return {
    kind: 'land',
    id: 'tst-land',
    name: 'Test Land',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    producesMana: ['C'],
    subtypes: [],
    abilities: [...abilities],
  } as unknown as CardInput;
}

function creatureInput(abilities: readonly unknown[], keywords: readonly string[] = []): CardInput {
  return {
    kind: 'creature',
    id: 'tst-spirit',
    name: 'Test Spirit',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { generic: 2, U: 2 },
    colors: ['U'],
    power: 3,
    toughness: 3,
    subtypes: ['Spirit'],
    keywords: [...keywords],
    abilities: [...abilities],
  } as unknown as CardInput;
}

function violationsOf(input: CardInput): readonly { readonly code: string; readonly path: string }[] {
  const parsed = safeParseCard(input);
  const violations = parsed.ok ? validateCard(parsed.card) : parsed.violations;
  return violations.map(({ code, path }) => ({ code, path }));
}

describe('exileFromGraveyard activation cost', () => {
  it('validates and renders Moorland Haunt exactly', () => {
    const card = parseCard(
      landInput([
        {
          kind: 'activated',
          cost: {
            mana: mana({ W: 1, U: 1 }),
            tapSelf: true,
            sacrificeSelf: false,
            exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Spirit',
                power: 1,
                toughness: 1,
                colors: ['W'],
                subtypes: ['Spirit'],
                keywords: ['flying'],
              },
            },
          ],
        },
      ]),
    );
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      '{T}: Add {C}.\n{W}{U}, {T}, Exile a creature card from your graveyard: Create a 1/1 white Spirit creature token with flying.',
    );
  });

  it('renders unfiltered, filtered, singular, and plural graveyard exile costs', () => {
    const cases: readonly [Record<string, unknown>, string][] = [
      [{ count: 1 }, 'Exile a card from your graveyard: Regenerate this creature.'],
      [{ count: 2 }, 'Exile two cards from your graveyard: Regenerate this creature.'],
      [{ count: 3 }, 'Exile three cards from your graveyard: Regenerate this creature.'],
      [
        { count: 1, filter: { subtypes: ['Elf'] } },
        'Exile an Elf card from your graveyard: Regenerate this creature.',
      ],
      [
        { count: 1, filter: { cardTypes: ['instant', 'sorcery'] } },
        'Exile an instant or sorcery card from your graveyard: Regenerate this creature.',
      ],
      [
        { count: 2, filter: { cardTypes: ['creature'] } },
        'Exile two creature cards from your graveyard: Regenerate this creature.',
      ],
    ];
    for (const [exileFromGraveyard, expected] of cases) {
      const card = parseCard(
        creatureInput([
          {
            kind: 'activated',
            cost: { mana: mana(), tapSelf: false, sacrificeSelf: false, exileFromGraveyard },
            regenerateSelf: true,
            printedSourceReference: 'thisCreature',
            effects: [],
          },
        ]),
      );
      expect(validateCard(card)).toEqual([]);
      expect(renderOracleText(card)).toBe(expected);
    }
  });

  it('rejects out-of-range counts, empty filters, and disallowed ability contexts', () => {
    for (const count of [0, 4, -1]) {
      const violations = violationsOf(
        creatureInput([
          {
            kind: 'activated',
            cost: {
              mana: mana({ generic: 1 }),
              tapSelf: false,
              sacrificeSelf: false,
              exileFromGraveyard: { count },
            },
            regenerateSelf: true,
            effects: [],
          },
        ]),
      );
      expect(violations).toContainEqual({
        code: 'ABILITY_COST_INVALID',
        path: 'abilities[0].cost.exileFromGraveyard.count',
      });
    }

    const emptyFilter = violationsOf(
      creatureInput([
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            exileFromGraveyard: { count: 1, filter: {} },
          },
          regenerateSelf: true,
          effects: [],
        },
      ]),
    );
    expect(emptyFilter).toContainEqual({
      code: 'ABILITY_COST_INVALID',
      path: 'abilities[0].cost.exileFromGraveyard.filter',
    });

    const manaAbility = violationsOf(
      creatureInput([
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            exileFromGraveyard: { count: 1 },
          },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
      ]),
    );
    expect(manaAbility.map((item) => item.code)).toContain('MANA_ABILITY_INVALID');

    const graveyardAbility = violationsOf(
      creatureInput([
        {
          kind: 'activated',
          activationZone: 'graveyard',
          cost: {
            mana: mana({ generic: 1, B: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefieldTapped' }],
        },
      ]),
    );
    expect(graveyardAbility).toContainEqual({
      code: 'ABILITY_COST_INVALID',
      path: 'abilities[0].cost',
    });
  });

  it('stays outside the model-facing ability schemas', () => {
    const ability = {
      kind: 'activated',
      cost: {
        mana: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0 },
        tapSelf: false,
        sacrificeSelf: false,
        exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] } },
      },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    };
    expect(ModelAbilitySchema.safeParse(ability).success).toBe(false);
    expect(MechanicModelAbilitySchema.safeParse(ability).success).toBe(false);
  });
});

describe('linked-duration tap stasis', () => {
  it('validates and renders Dungeon Geists and Tidebinder Mage exactly', () => {
    const geists = parseCard(
      creatureInput(
        [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            printedSourceReference: 'thisCreature',
            effects: [
              {
                kind: 'tapPermanent',
                target: { kind: 'targetCreatureOpponentControls' },
                doesNotUntap: true,
                stasisDuration: 'whileYouControlSource',
              },
            ],
          },
        ],
        ['flying'],
      ),
    );
    expect(validateCard(geists)).toEqual([]);
    expect(renderOracleText(geists)).toBe(
      "Flying\nWhen this creature enters, tap target creature an opponent controls. That creature doesn't untap during its controller's untap step for as long as you control this creature.",
    );

    const tidebinder = parseCard(
      creatureInput([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'tapPermanent',
              target: { kind: 'targetCreatureOpponentControls', filter: { colors: ['R', 'G'] } },
              doesNotUntap: true,
              stasisDuration: 'whileYouControlSource',
            },
          ],
        },
      ]),
    );
    expect(validateCard(tidebinder)).toEqual([]);
    expect(renderOracleText(tidebinder)).toBe(
      "When this creature enters, tap target red or green creature an opponent controls. That creature doesn't untap during its controller's untap step for as long as you control this creature.",
    );
  });

  it('rejects stasisDuration without doesNotUntap, with printedStasisController, or on spells', () => {
    const withoutDoesNotUntap = violationsOf(
      creatureInput([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'tapPermanent',
              target: { kind: 'targetCreatureOpponentControls' },
              stasisDuration: 'whileYouControlSource',
            },
          ],
        },
      ]),
    );
    expect(withoutDoesNotUntap).toContainEqual({
      code: 'EFFECT_CONDITION_INVALID',
      path: 'abilities[0].effects[0].stasisDuration',
    });

    const conflictingController = violationsOf(
      creatureInput([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'tapPermanent',
              target: { kind: 'targetPlayer' },
              scope: 'creaturesThatPlayerControls',
              doesNotUntap: true,
              printedStasisController: 'thatPlayer',
              stasisDuration: 'whileYouControlSource',
            },
          ],
        },
      ]),
    );
    expect(conflictingController.map((item) => item.code)).toContain('EFFECT_CONDITION_INVALID');

    const onSorcery = violationsOf({
      kind: 'sorcery',
      id: 'tst-spell',
      name: 'Test Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      effects: [
        {
          kind: 'tapPermanent',
          target: { kind: 'targetCreatureOpponentControls' },
          doesNotUntap: true,
          stasisDuration: 'whileYouControlSource',
        },
      ],
    } as unknown as CardInput);
    expect(onSorcery).toContainEqual({
      code: 'EFFECT_ILLEGAL_ON_CARD_TYPE',
      path: 'effects[0]',
    });
  });

  it('stays hand-authored only outside ModelEffectSchema and EffectSchema', () => {
    const effect = {
      kind: 'tapPermanent',
      target: { kind: 'targetCreatureOpponentControls' },
      doesNotUntap: true,
      stasisDuration: 'whileYouControlSource',
    };
    expect(CardEffectSchema.safeParse(effect).success).toBe(true);
    expect(EffectSchema.safeParse(effect).success).toBe(false);
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
  });
});
