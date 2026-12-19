import { describe, expect, it } from 'vitest';
import {
  STANDARD_ELDRAZI_SCION_TOKEN,
  STANDARD_ELDRAZI_SPAWN_TOKEN,
  TokenSpecSchema,
  type TokenSpec,
} from '@mtg/dsl';
import { forgeTokenScriptName, transpileTokenScript } from '@mtg/forge-export';

const lines = (subtype: 'Scion' | 'Spawn', power: number): string =>
  [
    `Name:Eldrazi ${subtype} Token`,
    'ManaCost:no cost',
    `Types:Creature Eldrazi ${subtype}`,
    `PT:${String(power)}/1`,
    'A:AB$ Mana | Cost$ Sac<1/CARDNAME> | Produced$ C | Amount$ 1 | SpellDescription$ Add {C}.',
    'Oracle:Sacrifice this creature: Add {C}.',
    '',
  ].join('\n');

const variant = (base: TokenSpec, extra: Record<string, unknown>): TokenSpec =>
  TokenSpecSchema.parse({ ...base, ...extra });

describe('the canonical Eldrazi Scion and Spawn tokens export under Forge’s shipped keys', () => {
  it.each([
    ['Scion', STANDARD_ELDRAZI_SCION_TOKEN, 'c_1_1_eldrazi_scion_sac', 1],
    ['Spawn', STANDARD_ELDRAZI_SPAWN_TOKEN, 'c_0_1_eldrazi_spawn_sac', 0],
  ] as const)('%s', (subtype, spec, key, power) => {
    expect(forgeTokenScriptName(spec)).toBe(key);
    expect(transpileTokenScript(spec)).toBe(lines(subtype, power));
  });

  it.each([
    ['another power', variant(STANDARD_ELDRAZI_SCION_TOKEN, { power: 2 })],
    ['a keyword', variant(STANDARD_ELDRAZI_SCION_TOKEN, { keywords: ['flying'] })],
    ['a color', variant(STANDARD_ELDRAZI_SCION_TOKEN, { colors: ['G'] })],
    ['a Spawn named as a Scion', variant(STANDARD_ELDRAZI_SPAWN_TOKEN, { name: 'Eldrazi Scion' })],
    ['an unquoted ability', variant(STANDARD_ELDRAZI_SCION_TOKEN, { quoteAbilities: undefined })],
    [
      'a different mana color',
      variant(STANDARD_ELDRAZI_SCION_TOKEN, {
        abilities: [
          {
            kind: 'activated',
            cost: { mana: {}, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: ['R'], amount: 1 }],
          },
        ],
      }),
    ],
    [
      'a tap cost',
      variant(STANDARD_ELDRAZI_SCION_TOKEN, {
        abilities: [
          {
            kind: 'activated',
            cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
          },
        ],
      }),
    ],
  ])('keeps the ordinary name for %s', (_label, spec) => {
    expect(forgeTokenScriptName(spec)).not.toMatch(/_sac$/);
    expect(transpileTokenScript(spec)).not.toContain('Amount$ 1');
  });
});
