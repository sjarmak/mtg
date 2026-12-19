import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

function walker(loyaltyCost: number, effects: readonly unknown[]) {
  return {
    kind: 'planeswalker',
    id: 'tst-up-to',
    name: 'Probe Walker',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4, U: 2 },
    colors: ['U'],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 5,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost, effects }],
  };
}

describe('counted targets on untap and gain control', () => {
  it.each([
    [
      2,
      [
        {
          kind: 'untapPermanent',
          target: { kind: 'targetPermanent', count: 1, filter: { cardTypes: ['artifact', 'creature'] } },
        },
      ],
      '+2: Untap up to one target artifact or creature.',
    ],
    [
      1,
      [
        {
          kind: 'untapPermanent',
          target: { kind: 'targetPermanent', count: 2, filter: { cardTypes: ['artifact'] } },
        },
      ],
      '+1: Untap up to two target artifacts.',
    ],
    [
      -3,
      [
        { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } },
        { kind: 'drawCards', count: 2, target: { kind: 'noTarget' }, printedJoinedAfterGain: true },
      ],
      '−3: You gain 2 life and draw two cards.',
    ],
    [
      -9,
      [{ kind: 'gainControl', target: { kind: 'targetCreature', count: 3 } }],
      '−9: Gain control of up to three target creatures.',
    ],
  ])('prints loyalty %i as its Oracle line', (loyaltyCost, effects, oracle) => {
    expect(renderOracleText(parseCard(walker(loyaltyCost, effects)))).toBe(oracle);
  });

  it('still refuses a count on gain control of a permanent, which has no printed plural form', () => {
    expect(
      safeParseCard(walker(-9, [{ kind: 'gainControl', target: { kind: 'targetPermanent', count: 3 } }])).ok,
    ).toBe(false);
  });
});
