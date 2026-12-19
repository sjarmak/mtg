import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const pump = {
  kind: 'pumpUntilEndOfTurn',
  power: -2,
  toughness: 0,
  duration: 'untilYourNextTurn',
  target: { kind: 'targetCreature', count: 1 },
} as const;

function walker(effects: readonly unknown[]) {
  return parseCard({
    kind: 'planeswalker',
    id: 'tst-pump-walker',
    name: 'Slowing Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 5,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 1, effects }],
  });
}

describe('a pump that lasts until your next turn', () => {
  it('prints the Oracle line of an up-to-one-target shrink', () => {
    expect(renderOracleText(walker([pump]))).toBe(
      '+1: Up to one target creature gets -2/-0 until your next turn.',
    );
  });

  it('is hand-authored and refuses a keyword rider, a scope or a computed amount beside it', () => {
    expect(ModelEffectSchema.safeParse(pump).success).toBe(false);
    expect(CardEffectSchema.safeParse(pump).success).toBe(true);
    expect(() => walker([{ ...pump, keyword: 'flying' }])).toThrow();
    expect(() =>
      walker([{ ...pump, target: { kind: 'noTarget' }, scope: 'permanentsYouControl' }]),
    ).toThrow();
  });
});
