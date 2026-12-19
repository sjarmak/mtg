import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import { powerOf, scenario, toughnessOf, type PlayerId } from '@mtg/kernel';
import { oidOf } from './helpers';

const geist = (): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-wildwood-geist',
    name: 'Wildwood Geist',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 26 },
    manaCost: { generic: 3 },
    colors: [],
    subtypes: ['Spirit'],
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        printedSubjectReference: 'thisCreature',
        subtype: null,
        enabledWhile: { kind: 'duringYourTurn' },
        modification: { kind: 'statBonus', power: 2, toughness: 2 },
      },
    ],
  }) as unknown as CardInput;

describe('"During your turn, this creature gets +2/+2." (Wildwood Geist)', () => {
  it('prints the Oracle sentence', () => {
    expect(renderOracleText(parseCard(geist()))).toContain('During your turn, this creature gets +2/+2.');
  });

  it.each([
    [0, 0, 5],
    [0, 1, 3],
    [1, 1, 5],
    [1, 0, 3],
  ] as const)('controlled by seat %i with seat %i active it is %i power', (controller, active, power) => {
    const state = scenario({
      active: active as PlayerId,
      battlefield: [{ card: parseCard(geist()), controller: controller as PlayerId }],
    }).state;
    const oid = oidOf(state, 'Wildwood Geist');
    expect(powerOf(state, oid)).toBe(power);
    expect(toughnessOf(state, oid)).toBe(power);
  });
});
