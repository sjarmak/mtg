import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const effect = { kind: 'creaturesAttackSourceNextTurnIfAble', target: { kind: 'targetOpponent' } } as const;

const walker = {
  kind: 'planeswalker',
  id: 'tst-jura-probe',
  name: 'Gideon Jura',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 3, W: 2 },
  colors: ['W'],
  supertypes: ['legendary'],
  subtypes: ['Gideon'],
  startingLoyalty: 6,
  printedLoyaltyUnbracketed: true,
  abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 2, effects: [effect] }],
};

describe('creaturesAttackSourceNextTurnIfAble', () => {
  it('prints Gideon Jura’s +2', () => {
    expect(renderOracleText(parseCard(walker))).toBe(
      "+2: During target opponent's next turn, creatures that player controls attack Gideon Jura if able.",
    );
  });

  it('is legal only in a planeswalker’s own activated ability', () => {
    const creature = {
      kind: 'creature',
      id: 'tst-lurer',
      name: 'Lurer',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 1 },
      colors: [],
      power: 1,
      toughness: 1,
      abilities: [{ kind: 'activated', cost: { mana: {}, tapSelf: true }, effects: [effect] }],
    };
    expect(safeParseCard(creature).ok).toBe(false);
    const spell = {
      kind: 'sorcery',
      id: 'tst-lure-spell',
      name: 'Lure Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 1 },
      colors: [],
      effects: [effect],
    };
    expect(safeParseCard(spell).ok).toBe(false);
  });
});
