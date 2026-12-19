import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const grant = {
  kind: 'grantKeywordUntilEndOfTurn',
  keyword: 'indestructible',
  duration: 'untilYourNextTurn',
  target: { kind: 'targetCreature' },
} as const;
const untap = { kind: 'untapPermanent', target: { kind: 'thatCreature' } } as const;

function walker(effects: readonly unknown[]) {
  return parseCard({
    kind: 'planeswalker',
    id: 'tst-until-walker',
    name: 'Shield Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 4,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 1, effects }],
  });
}

describe('a keyword grant that lasts until your next turn', () => {
  it('prints the Oracle line, followed by the untap of the same creature', () => {
    expect(renderOracleText(walker([grant, untap]))).toBe(
      '+1: Until your next turn, target creature gains indestructible. Untap that creature.',
    );
  });

  it('is hand-authored and refuses the printed forms it cannot honor', () => {
    expect(ModelEffectSchema.safeParse(grant).success).toBe(false);
    expect(CardEffectSchema.safeParse(grant).success).toBe(true);
    expect(() => walker([{ ...grant, additionalKeywords: ['flying'] }])).toThrow();
    expect(() =>
      walker([{ ...grant, target: { kind: 'noTarget' }, scope: 'permanentsYouControl' }]),
    ).toThrow();
  });
});
