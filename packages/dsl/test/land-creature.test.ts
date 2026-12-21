import { describe, expect, it } from 'vitest';
import {
  cardColorIdentity,
  cardManaValue,
  isCastable,
  isCreature,
  isLand,
  isLandCreature,
  manaSourceColors,
  parseCard,
  printedCardTypes,
  renderOracleText,
  renderTypeLine,
  validateCard,
} from '@mtg/dsl';

const DRYAD_ARBOR_INPUT = {
  id: 'momir-dryad-arbor',
  name: 'Dryad Arbor',
  rarity: 'rare' as const,
  set: { code: 'MOM', collectorNumber: 0 },
  kind: 'creature' as const,
  land: true as const,
  colors: ['G' as const],
  manaCost: {},
  supertypes: [],
  subtypes: ['Forest', 'Dryad'],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
  power: 1,
  toughness: 1,
};

describe('Land Creature shell (Dryad Arbor)', () => {
  it('parses and validates Dryad Arbor with MV 0, green color indicator, Forest/Dryad types, and intrinsic green mana', () => {
    expect(validateCard(DRYAD_ARBOR_INPUT)).toEqual([]);
    const card = parseCard(DRYAD_ARBOR_INPUT);

    expect(isCreature(card)).toBe(true);
    expect(isLand(card)).toBe(false);
    expect(isLandCreature(card)).toBe(true);
    expect(isCastable(card)).toBe(false);
    expect(cardManaValue(card)).toBe(0);
    expect(card.colors).toEqual(['G']);
    expect(cardColorIdentity(card)).toEqual(['G']);
    expect(manaSourceColors(card)).toEqual(['G']);
    expect(printedCardTypes(card)).toEqual(['creature', 'land']);
    expect(renderTypeLine(card)).toBe('Land Creature — Forest Dryad');
    expect(renderOracleText(card)).toBe(
      '(This land isn\'t a spell, it\'s affected by summoning sickness, and it has "{T}: Add {G}.")',
    );
  });

  it('rejects nonzero mana costs, duplicate color indicators, cost reductions, and spell-only rules on a land creature', () => {
    expect(validateCard({ ...DRYAD_ARBOR_INPUT, manaCost: { G: 1 } }).map((issue) => issue.code)).toContain(
      'MANA_COST_OUT_OF_RANGE',
    );

    expect(
      validateCard({ ...DRYAD_ARBOR_INPUT, manaCost: { generic: 1 } }).map((issue) => issue.code),
    ).toContain('MANA_COST_OUT_OF_RANGE');

    expect(
      validateCard({ ...DRYAD_ARBOR_INPUT, manaCost: { hasX: true } }).map((issue) => issue.code),
    ).toContain('MANA_COST_OUT_OF_RANGE');

    expect(validateCard({ ...DRYAD_ARBOR_INPUT, colors: ['G', 'G'] }).map((issue) => issue.code)).toContain(
      'COLOR_IDENTITY_MISMATCH',
    );

    expect(validateCard({ ...DRYAD_ARBOR_INPUT, convoke: true }).map((issue) => issue.code)).toContain(
      'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
    );

    expect(
      validateCard({ ...DRYAD_ARBOR_INPUT, cannotBeCountered: true }).map((issue) => issue.code),
    ).toContain('CASTING_RULE_ILLEGAL_ON_CARD_TYPE');

    expect(
      validateCard({
        ...DRYAD_ARBOR_INPUT,
        costReduction: { cardType: 'creature', amount: 1 },
      }).map((issue) => issue.code),
    ).toContain('COST_REDUCTION_ILLEGAL_ON_CARD_TYPE');
  });
});
