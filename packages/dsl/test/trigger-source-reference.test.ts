/** Hand-authored triggers may retain modern Oracle's source-generic creature reference. */
import { describe, expect, it } from 'vitest';
import {
  AttachingMechanicModelAbilitySchema,
  AttachingModelAbilitySchema,
  MechanicModelAbilitySchema,
  ModelAbilitySchema,
  parseCard,
  renderOracleText,
  safeParseCard,
  type CardInput,
} from '../src/index';

function creatureTrigger(overrides: Record<string, unknown> = {}): CardInput {
  return {
    kind: 'creature',
    id: 'rtr-wayfaring-temple-reference',
    name: 'Wayfaring Temple',
    rarity: 'rare',
    set: { code: 'RTR', collectorNumber: 209 },
    manaCost: { generic: 1, G: 1, W: 1 },
    colors: ['G', 'W'],
    subtypes: ['Elemental'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDealsCombatDamageToPlayer',
        effects: [{ kind: 'populate' }],
        ...overrides,
      },
    ],
  } as CardInput;
}

describe('trigger source presentation reference', () => {
  it('prints a validated creature-generic source reference without changing the trigger condition', () => {
    const card = parseCard(creatureTrigger({ printedSourceReference: 'thisCreature' }));
    expect(card.abilities[0]).toEqual(
      expect.objectContaining({
        condition: 'selfDealsCombatDamageToPlayer',
        printedSourceReference: 'thisCreature',
      }),
    );
    expect(renderOracleText(card)).toBe('Whenever this creature deals combat damage to a player, populate.');
  });

  it('keeps the historical card-name rendering and parsed shape when the override is absent', () => {
    const card = parseCard(creatureTrigger());
    expect(card.abilities[0]).not.toHaveProperty('printedSourceReference');
    expect(renderOracleText(card)).toBe(
      'Whenever Wayfaring Temple deals combat damage to a player, populate.',
    );
  });

  it.each([
    ['enters', 'enters'],
    ['dies', 'dies'],
    ['leaves', 'leaves the battlefield'],
    ['attacks', 'attacks'],
    ['blocks', 'blocks'],
    ['becomesBlocked', 'becomes blocked'],
    ['taps', 'becomes tapped'],
    ['combatDamageToPlayer', 'deals combat damage to a player'],
  ])('preserves source-reference substitution for structured %s triggers', (kind, phrase) => {
    for (const modern of [false, true]) {
      for (const self of [false, true]) {
        const card = parseCard(
          creatureTrigger({
            condition: 'structured',
            event: {
              kind,
              subject: self
                ? { self: true, filter: {} }
                : { other: true, controller: 'you', filter: { orSelf: true, subtypes: ['Ally'] } },
            },
            ...(modern ? { printedSourceReference: 'thisCreature' } : {}),
            optional: true,
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          }),
        );
        const source = modern ? 'this creature' : 'Wayfaring Temple';
        expect(renderOracleText(card)).toBe(
          `Whenever ${source}${self ? '' : ' or another Ally you control'} ${phrase}, you may draw a card.`,
        );
      }
    }
  });

  it.each([
    { kind: 'phase', step: 'upkeep', controller: 'you' },
    { kind: 'attackersDeclared', controller: 'you' },
    { kind: 'casts', subject: { controller: 'you', filter: {} } },
    { kind: 'taps', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
    { kind: 'enters', subject: { other: true, filter: { subtypes: ['Ally'] } } },
  ])('refuses source-free structured $kind triggers', (event) => {
    const result = safeParseCard(
      creatureTrigger({
        condition: 'structured',
        event,
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('source-free structured trigger unexpectedly parsed');
    expect(result.violations).toContainEqual(
      expect.objectContaining({ path: 'abilities[0].printedSourceReference' }),
    );
  });

  it('retains the creature antecedent in the targeting-trigger sacrifice clause', () => {
    const card = parseCard(
      creatureTrigger({
        condition: 'selfBecomesTarget',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
      }),
    );
    expect(renderOracleText(card)).toBe(
      'When this creature becomes the target of a spell or ability, sacrifice it.',
    );
  });

  it.each([
    { optional: false, draw: false },
    { optional: false, draw: true },
    { optional: true, draw: false },
  ])('preserves sacrifice source forms with optional=$optional and draw=$draw', ({ optional, draw }) => {
    for (const modern of [false, true]) {
      for (const targeted of [false, true]) {
        const card = parseCard(
          creatureTrigger({
            condition: targeted ? 'selfBecomesTarget' : 'selfAttacks',
            ...(modern ? { printedSourceReference: 'thisCreature' } : {}),
            ...(optional ? { optional: true } : {}),
            effects: [
              { kind: 'sacrificeSelf', target: { kind: 'selfCreature' } },
              ...(draw ? [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] : []),
            ],
          }),
        );
        const source = modern ? 'this creature' : 'Wayfaring Temple';
        const recipient = modern && targeted ? 'it' : 'this creature';
        const condition = targeted
          ? `When ${source} becomes the target of a spell or ability,`
          : `Whenever ${source} attacks,`;
        expect(renderOracleText(card)).toBe(
          `${condition} ${optional ? 'you may sacrifice' : 'sacrifice'} ${recipient}.${draw ? ' Draw a card.' : ''}`,
        );
      }
    }
  });

  it('renders the exact Ally entry line with a creature counter recipient', () => {
    const card = parseCard({
      ...creatureTrigger({
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      }),
      id: 'ally-vanguard-reference',
      manaCost: { W: 2 },
      colors: ['W'],
      subtypes: ['Human', 'Soldier', 'Ally'],
      power: 1,
      toughness: 1,
      keywords: ['firstStrike', 'vigilance'],
      keywordLineGroups: [['firstStrike', 'vigilance']],
    });
    expect(renderOracleText(card)).toBe(
      'First strike, vigilance\nWhenever this creature or another Ally you control enters, you may put a +1/+1 counter on this creature.',
    );
  });

  it('preserves named triggers with creature recipients when no presentation override is supplied', () => {
    const card = parseCard(
      creatureTrigger({
        condition: 'selfAttacks',
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      }),
    );
    expect(renderOracleText(card)).toBe(
      'Whenever Wayfaring Temple attacks, put a +1/+1 counter on this creature.',
    );
  });

  it('refuses source transcription when neither the trigger nor its effects have a source slot', () => {
    const result = safeParseCard(
      creatureTrigger({
        condition: 'beginningOfYourUpkeep',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('source-free life trigger unexpectedly parsed');
    expect(result.violations).toContainEqual(
      expect.objectContaining({
        code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
        path: 'abilities[0].printedSourceReference',
      }),
    );
  });

  it('refuses the creature phrase on noncreatures and conditions with no source slot', () => {
    const enchantment = safeParseCard({
      ...creatureTrigger({ printedSourceReference: 'thisCreature' }),
      kind: 'enchantment',
      power: undefined,
      toughness: undefined,
      subtypes: [],
    });
    expect(enchantment.ok).toBe(false);
    if (enchantment.ok) throw new Error('noncreature source reference unexpectedly parsed');
    expect(enchantment.violations).toContainEqual(
      expect.objectContaining({
        code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
        path: 'abilities[0].printedSourceReference',
      }),
    );

    const noSourceSlot = safeParseCard(
      creatureTrigger({
        condition: 'beginningOfYourUpkeep',
        printedSourceReference: 'thisCreature',
      }),
    );
    expect(noSourceSlot.ok).toBe(false);
    if (noSourceSlot.ok) throw new Error('source-free trigger reference unexpectedly parsed');
    expect(noSourceSlot.violations).toContainEqual(
      expect.objectContaining({
        code: 'ABILITY_ILLEGAL_ON_CARD_TYPE',
        path: 'abilities[0].printedSourceReference',
      }),
    );
  });

  it('keeps source transcription outside every generator-facing ability schema', () => {
    const baseline = {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    } as const;
    for (const schema of [
      ModelAbilitySchema,
      AttachingModelAbilitySchema,
      MechanicModelAbilitySchema,
      AttachingMechanicModelAbilitySchema,
    ]) {
      expect(schema.safeParse(baseline).success).toBe(true);
      expect(schema.safeParse({ ...baseline, printedSourceReference: 'thisCreature' }).success).toBe(false);
    }
  });
});
