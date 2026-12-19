import { describe, expect, it } from 'vitest';
import { HYBRID_MANA_COLORS, HYBRID_MANA_PAIRS, safeParseCard } from '@mtg/dsl';

type Input = Parameters<typeof safeParseCard>[0];

const bundle = (produces: readonly string[], amount: unknown = 2) => ({
  kind: 'addMana',
  produces,
  amount,
  distribution: 'anyCombinationOfColors',
});
const filter = (effect: unknown, hybrid: Record<string, number> = { 'U/R': 1 }, tapSelf = true) => ({
  kind: 'activated',
  cost: { mana: { hybrid }, tapSelf },
  effects: [effect],
});
const land = (abilities: unknown[], producesMana: string[] = ['C']): Input =>
  ({
    kind: 'land',
    id: 'tst-bluffs',
    name: 'Cascade Bluffs',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    producesMana,
    abilities,
  }) as unknown as Input;
const codes = (input: Input): string[] => {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((v) => v.code);
};

describe('the closed filter-land mana bundle', () => {
  it('admits every canonical hybrid pair with its two colors in either printed order', () => {
    for (const pair of HYBRID_MANA_PAIRS) {
      const [a, b] = HYBRID_MANA_COLORS[pair];
      for (const produces of [
        [a, b],
        [b, a],
      ]) {
        expect(
          codes(land([filter(bundle(produces), { [pair]: 1 })])),
          `${pair} ${produces.join('')}`,
        ).toEqual([]);
      }
    }
  });

  it.each([
    ['one color', filter(bundle(['U']))],
    ['a repeated color', filter(bundle(['U', 'U']))],
    ['a third color', filter(bundle(['U', 'R', 'G']))],
    ['colorless as the second color', filter(bundle(['U', 'C']))],
    ['amount three', filter(bundle(['U', 'R'], 3))],
    ['amount one', filter(bundle(['U', 'R'], 1))],
    [
      'a counted amount',
      filter(bundle(['U', 'R'], { kind: 'countMatching', filter: { cardTypes: ['land'] } })),
    ],
    ['produced colors outside the paid pair', filter(bundle(['W', 'U']))],
    ['a doubled hybrid pip', filter(bundle(['U', 'R']), { 'U/R': 2 })],
    ['a generic cost', { ...filter(bundle(['U', 'R'])), cost: { mana: { generic: 1 }, tapSelf: true } }],
    [
      'self-sacrifice',
      {
        ...filter(bundle(['U', 'R'])),
        cost: { mana: { hybrid: { 'U/R': 1 } }, tapSelf: true, sacrificeSelf: true },
      },
    ],
    ['no tap symbol', filter(bundle(['U', 'R']), { 'U/R': 1 }, false)],
    ['a free tap', { ...filter(bundle(['U', 'R'])), cost: { mana: {}, tapSelf: true } }],
  ])('refuses %s', (_label, ability) => {
    expect(codes(land([ability]))).toContain('MANA_ABILITY_INVALID');
  });

  it('is a closed land shape', () => {
    expect(codes(land([filter(bundle(['U', 'R']))], ['G']))).toContain('MANA_ABILITY_INVALID');
    expect(codes(land([filter(bundle(['U', 'R']))], []))).toContain('MANA_ABILITY_INVALID');
    expect(codes(land([filter(bundle(['U', 'R'])), filter(bundle(['U', 'R']))]))).toContain(
      'MANA_ABILITY_INVALID',
    );
    expect(
      codes({
        kind: 'artifact',
        id: 'tst-rock',
        name: 'Filter Rock',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 2 },
        manaCost: { generic: 2 },
        abilities: [filter(bundle(['U', 'R']))],
      } as unknown as Input),
    ).toContain('MANA_ABILITY_INVALID');
  });

  it('keeps the Axebane count profile and its refusals', () => {
    const axebane = {
      kind: 'addMana',
      produces: ['W', 'U', 'B', 'R', 'G'],
      amount: { kind: 'countMatching', filter: { cardTypes: ['creature'], keywordAbilities: ['defender'] } },
      distribution: 'anyCombinationOfColors',
    };
    const creature = (effect: unknown): Input =>
      ({
        kind: 'creature',
        id: 'tst-axebane',
        name: 'Axebane Guardian',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 3 },
        colors: ['G'],
        manaCost: { generic: 2, G: 1 },
        subtypes: ['Human', 'Druid'],
        keywordAbilities: [{ kind: 'defender' }],
        power: 0,
        toughness: 3,
        abilities: [{ kind: 'activated', cost: { mana: {}, tapSelf: true }, effects: [effect] }],
      }) as unknown as Input;
    expect(codes(creature(axebane))).toEqual([]);
    expect(codes(creature({ ...axebane, amount: 2 }))).toContain('MANA_ABILITY_INVALID');
    expect(codes(creature(bundle(['U', 'R'])))).toContain('MANA_ABILITY_INVALID');
  });

  it('leaves an explicitly fixed sacrifice pair on a one-color land admitted', () => {
    const sacrificePair = (distribution: string) => ({
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: ['W', 'B'], amount: 1, distribution }],
    });
    expect(codes(land([sacrificePair('fixed')], ['U']))).toEqual([]);
    expect(codes(land([sacrificePair('anyCombinationOfColors')], ['U']))).toContain(
      'MANA_ABILITY_INVALID',
    );
  });
});
