import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import {
  AbilitySchema,
  MODEL_TRIGGER_CONDITIONS,
  ModelAbilitySchema,
  StructuredTriggerSchema,
  parseCard,
  renderOracleText,
  safeParseCard,
  validateCard,
} from '../src/index';

const FLAMESPEAKER_ORACLE =
  'Whenever you scry, this creature gets +2/+0 and gains first strike until end of turn.';
const KNOWLEDGE_AND_POWER_ORACLE =
  'Whenever you scry, you may pay {2}. If you do, this enchantment deals 2 damage to any target.';

function flamespeakerInput(oracleText?: string): CardInput {
  return {
    kind: 'creature',
    id: 'ths-123-flamespeaker-adept',
    name: 'Flamespeaker Adept',
    rarity: 'uncommon',
    set: { code: 'THS', collectorNumber: 123 },
    manaCost: { generic: 2, R: 1 },
    colors: ['R'],
    subtypes: ['Human', 'Shaman'],
    power: 2,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'scry', controller: 'you' },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 2,
            toughness: 0,
            keyword: 'firstStrike',
            target: { kind: 'selfCreature' },
          },
        ],
      },
    ],
    ...(oracleText === undefined ? {} : { oracleText }),
  } as unknown as CardInput;
}

function knowledgeAndPowerInput(oracleText?: string): CardInput {
  return {
    kind: 'enchantment',
    id: 'jou-101-knowledge-and-power',
    name: 'Knowledge and Power',
    rarity: 'uncommon',
    set: { code: 'JOU', collectorNumber: 101 },
    manaCost: { generic: 4, R: 1 },
    colors: ['R'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'scry', controller: 'you' },
        optional: true,
        optionalControllerPayment: { cost: { generic: 2 } },
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
      },
    ],
    ...(oracleText === undefined ? {} : { oracleText }),
  } as unknown as CardInput;
}

describe('scry structured trigger DSL', () => {
  it('validates the scry structured trigger shape and keeps the model schema frozen', () => {
    expect([...MODEL_TRIGGER_CONDITIONS]).toEqual(['selfEnters', 'selfAttacks', 'selfDies']);
    expect(StructuredTriggerSchema.safeParse({ kind: 'scry', controller: 'you' }).success).toBe(true);
    expect(StructuredTriggerSchema.safeParse({ kind: 'scry', controller: 'opponent' }).success).toBe(true);
    expect(StructuredTriggerSchema.safeParse({ kind: 'scry' }).success).toBe(false);
    expect(StructuredTriggerSchema.safeParse({ kind: 'scry', controller: 'any' }).success).toBe(false);
    expect(StructuredTriggerSchema.safeParse({ kind: 'scry', controller: 'you', count: 1 }).success).toBe(
      false,
    );

    const ability = {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'scry', controller: 'you' },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 0,
          keyword: 'firstStrike',
          target: { kind: 'selfCreature' },
        },
      ],
    };
    expect(AbilitySchema.safeParse(ability).success).toBe(true);
    expect(ModelAbilitySchema.safeParse(ability).success).toBe(false);
    expect(AbilitySchema.safeParse({ ...ability, condition: 'selfEnters' }).success).toBe(false);
    expect(AbilitySchema.safeParse({ ...ability, event: undefined }).success).toBe(false);
  });

  it('validates and renders Flamespeaker Adept exactly and rejects changed wording', () => {
    const card = parseCard(flamespeakerInput());
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(FLAMESPEAKER_ORACLE);
    expect(validateCard(parseCard(flamespeakerInput(FLAMESPEAKER_ORACLE)))).toEqual([]);

    for (const changed of [
      FLAMESPEAKER_ORACLE.replace('Whenever', 'When'),
      FLAMESPEAKER_ORACLE.replace('you scry', 'an opponent scries'),
      FLAMESPEAKER_ORACLE.replace('+2/+0', '+3/+0'),
      FLAMESPEAKER_ORACLE.replace('first strike', 'flying'),
      FLAMESPEAKER_ORACLE.replace('this creature', 'target creature'),
      `${FLAMESPEAKER_ORACLE} Draw a card.`,
    ]) {
      const parsed = safeParseCard(flamespeakerInput(changed));
      expect(parsed.ok, changed).toBe(false);
    }
  });

  it('validates and renders Knowledge and Power exactly and rejects changed wording', () => {
    const card = parseCard(knowledgeAndPowerInput());
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(KNOWLEDGE_AND_POWER_ORACLE);
    expect(validateCard(parseCard(knowledgeAndPowerInput(KNOWLEDGE_AND_POWER_ORACLE)))).toEqual([]);

    for (const changed of [
      KNOWLEDGE_AND_POWER_ORACLE.replace('{2}', '{3}'),
      KNOWLEDGE_AND_POWER_ORACLE.replace('2 damage', '3 damage'),
      KNOWLEDGE_AND_POWER_ORACLE.replace('any target', 'target creature'),
      KNOWLEDGE_AND_POWER_ORACLE.replace('this enchantment', 'this artifact'),
      KNOWLEDGE_AND_POWER_ORACLE.replace('you may pay {2}. If you do, ', ''),
    ]) {
      const parsed = safeParseCard(knowledgeAndPowerInput(changed));
      expect(parsed.ok, changed).toBe(false);
    }
  });

  it('validates and renders an opponent scry trigger exactly', () => {
    const oracle = 'Whenever an opponent scries, you gain 2 life.';
    const card = parseCard({
      kind: 'enchantment',
      id: 'tst-001-scry-watcher',
      name: 'Scry Watcher',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 1, U: 1 },
      colors: ['U'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'scry', controller: 'opponent' },
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    } as unknown as CardInput);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(oracle);
  });
});
