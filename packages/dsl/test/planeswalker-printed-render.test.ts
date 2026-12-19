import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '../src/index';

const LAND = { kind: 'targetPermanent', filter: { cardTypes: ['land'] } } as const;

function walker(name: string, abilities: readonly Record<string, unknown>[]): CardInput {
  return {
    kind: 'planeswalker',
    id: name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, G: 2 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Garruk'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: abilities.map((ability) => ({ kind: 'activated', cost: { mana: {} }, ...ability })),
  } as unknown as CardInput;
}

describe('planeswalker loyalty lines print as Oracle does', () => {
  it('prints two distinct land targets as "Untap two target lands."', () => {
    const card = parseCard(
      walker('Untapper', [
        {
          loyaltyCost: 1,
          effects: [
            { kind: 'untapPermanent', target: LAND },
            { kind: 'untapPermanent', target: { ...LAND, distinct: true } },
          ],
        },
      ]),
    );
    expect(renderOracleText(card)).toBe('+1: Untap two target lands.');
  });

  it('keeps one untap as one sentence and an unrelated second untap as its own', () => {
    const one = parseCard(
      walker('Single', [{ loyaltyCost: 1, effects: [{ kind: 'untapPermanent', target: LAND }] }]),
    );
    expect(renderOracleText(one)).toBe('+1: Untap target land.');
    const mixed = parseCard(
      walker('Mixed', [
        {
          loyaltyCost: 1,
          effects: [
            { kind: 'untapPermanent', target: LAND },
            {
              kind: 'untapPermanent',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] }, distinct: true },
            },
          ],
        },
      ]),
    );
    expect(renderOracleText(mixed)).toBe('+1: Untap target land. Untap another target artifact.');
  });

  it('prints a computed draw as "Draw cards equal to ..."', () => {
    const card = parseCard(
      walker('Drawer', [
        {
          loyaltyCost: -3,
          effects: [
            {
              kind: 'drawCards',
              count: { kind: 'greatestPowerAmong', among: { cardTypes: ['creature'] } },
              target: { kind: 'noTarget' },
              printedEqualTo: true,
            },
          ],
        },
      ]),
    );
    expect(renderOracleText(card)).toBe(
      '−3: Draw cards equal to the greatest power among creatures you control.',
    );
  });

  it('keeps the older "a number of cards" form without the flag, and refuses the flag on a fixed count', () => {
    const count = { kind: 'greatestPowerAmong', among: { cardTypes: ['creature'] } };
    const plain = parseCard(
      walker('Plain', [
        { loyaltyCost: -3, effects: [{ kind: 'drawCards', count, target: { kind: 'noTarget' } }] },
      ]),
    );
    expect(renderOracleText(plain)).toBe(
      '−3: Draw a number of cards equal to the greatest power among creatures you control.',
    );
    const fixed = safeParseCard(
      walker('Fixed', [
        {
          loyaltyCost: -3,
          effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' }, printedEqualTo: true }],
        },
      ]),
    );
    expect(fixed.ok).toBe(false);
  });
});
