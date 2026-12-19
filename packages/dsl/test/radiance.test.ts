import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const SCOPE = 'targetAndCreaturesSharingColor';
const TARGET = { kind: 'targetCreature' };

function instant(name: string, cost: object, colors: string[], effects: object[]): CardInput {
  return {
    kind: 'instant',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors,
    manaCost: cost,
    effects,
  } as unknown as CardInput;
}

function creature(
  name: string,
  cost: object,
  colors: string[],
  subtypes: string[],
  ability: object,
): CardInput {
  return {
    kind: 'creature',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    colors,
    manaCost: cost,
    subtypes,
    power: 1,
    toughness: 2,
    abilities: [ability],
  } as unknown as CardInput;
}

const activated = (effect: object) => ({
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  printedAbilityWord: 'Radiance',
  printedSourceReference: 'thisCreature',
  effects: [effect],
});

const CARDS: readonly [string, CardInput][] = [
  [
    'Radiance — Cleansing Beam deals 2 damage to target creature and each other creature that shares a color with it.',
    instant(
      'Cleansing Beam',
      { generic: 4, R: 1 },
      ['R'],
      [{ kind: 'dealDamage', amount: 2, target: TARGET, scope: SCOPE }],
    ),
  ],
  [
    'Radiance — Target creature and each other creature that shares a color with it get +1/+1 until end of turn.',
    instant(
      'Wojek Siren',
      { W: 1 },
      ['W'],
      [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: TARGET, scope: SCOPE }],
    ),
  ],
  [
    'Radiance — Target creature and each other creature that shares a color with it gain haste until end of turn.',
    instant(
      'Surge of Zeal',
      { R: 1 },
      ['R'],
      [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: TARGET, scope: SCOPE }],
    ),
  ],
  [
    'Radiance — Untap target creature and each other creature that shares a color with it. Those creatures get +2/+0 until end of turn.',
    instant(
      'Rally the Righteous',
      { generic: 1, R: 1, W: 1 },
      ['R', 'W'],
      [
        { kind: 'untapPermanent', target: TARGET, scope: SCOPE },
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 0,
          target: { kind: 'thatCreature' },
          scope: SCOPE,
        },
      ],
    ),
  ],
  [
    'Radiance — {T}: This creature deals 1 damage to target creature and each other creature that shares a color with it.',
    creature(
      'Wojek Embermage',
      { generic: 3, R: 1 },
      ['R'],
      ['Human', 'Wizard'],
      activated({ kind: 'dealDamage', amount: 1, target: TARGET, scope: SCOPE }),
    ),
  ],
  [
    'Radiance — {T}: Prevent the next 1 damage that would be dealt to target creature and each other creature that shares a color with it this turn.',
    creature(
      'Wojek Apothecary',
      { generic: 2, W: 2 },
      ['W'],
      ['Human', 'Cleric'],
      activated({ kind: 'preventNextDamage', amount: 1, target: TARGET, scope: SCOPE }),
    ),
  ],
];

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => found.code);
}

describe('radiance: a target creature and each other creature sharing a color with it', () => {
  it.each(CARDS)('prints %s exactly', (oracle, input) => {
    const result = safeParseCard(input);
    if (!result.ok) throw new Error(JSON.stringify(result.violations));
    expect(renderOracleText(parseCard(input))).toBe(oracle);
  });

  it('refuses the scope on a target that is not a creature', () => {
    const input = instant(
      'Bad Beam',
      { R: 1 },
      ['R'],
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetPlayer' }, scope: SCOPE }],
    );
    expect(codes(input)).toContain('ILLEGAL_EFFECT_SCOPE');
  });

  it('refuses a scope filter beside it, which would be a second answer', () => {
    const input = instant(
      'Bad Beam',
      { R: 1 },
      ['R'],
      [{ kind: 'dealDamage', amount: 2, target: TARGET, scope: SCOPE, scopeFilter: { colors: ['R'] } }],
    );
    expect(codes(input)).toContain('ILLEGAL_EFFECT_SCOPE');
  });

  it('refuses the scope on a primitive that cannot reach a group of creatures', () => {
    const input = instant(
      'Bad Bolt',
      { R: 1 },
      ['R'],
      [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' }, scope: SCOPE }],
    );
    expect(codes(input)).not.toEqual([]);
  });
});
