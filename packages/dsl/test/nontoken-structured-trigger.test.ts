import { describe, expect, it } from 'vitest';
import { ModelAbilitySchema, StructuredTriggerSchema, parseCard, renderOracleText } from '@mtg/dsl';

describe('nontoken zone-change subjects', () => {
  it.each([
    ['enters', 'enters'],
    ['dies', 'dies'],
    ['leaves', 'leaves the battlefield'],
  ] as const)('preserves and renders a nontoken %s predicate', (kind, verb) => {
    const event = {
      kind,
      subject: { controller: 'you', other: true, nontoken: true, filter: { cardTypes: ['creature'] } },
    } as const;
    expect(StructuredTriggerSchema.parse(event)).toEqual(event);
    const ability = {
      kind: 'triggered',
      condition: 'structured',
      event,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    } as const;
    const card = parseCard({
      kind: 'creature',
      id: 'tst-nontoken-observer',
      name: 'Observer',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { G: 1 },
      colors: ['G'],
      subtypes: [],
      power: 1,
      toughness: 1,
      abilities: [ability],
    });
    expect(renderOracleText(card)).toBe(
      `Whenever another nontoken creature you control ${verb}, draw a card.`,
    );
    expect(ModelAbilitySchema.safeParse(ability).success).toBe(false);
  });

  it.each(['casts', 'attacks', 'blocks', 'becomesBlocked', 'taps', 'combatDamageToPlayer'])(
    'refuses a nontoken predicate on %s',
    (kind) => {
      expect(
        StructuredTriggerSchema.safeParse({
          kind,
          subject: { nontoken: true, filter: { cardTypes: ['creature'] } },
        }).success,
      ).toBe(false);
    },
  );

  it.each([
    { self: true, filter: {} },
    { other: true, filter: { cardTypes: ['creature'], orSelf: true } },
    { filter: { cardTypes: ['land'] } },
    { filter: { cardTypes: ['creature', 'artifact'] } },
    { filter: {} },
  ])('refuses predicates outside the creature zone-change contract: %j', (subject) => {
    expect(
      StructuredTriggerSchema.safeParse({ kind: 'enters', subject: { ...subject, nontoken: true } }).success,
    ).toBe(false);
  });
});
