import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

describe('source-attested four- and five-card optional creature random-bottom Dig export', () => {
  const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 5,
    filter: { cardTypes: ['creature'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };

  it.each([4, 5])('retains every semantic selection field for count %i', (count) => {
    const result = transpileCard(spell('Other Selection', [{ ...selection, count }]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    for (const field of [
      `DigNum$ ${count}`,
      'ChangeNum$ 1',
      'Optional$ True',
      'ForceRevealToController$ True',
      'ChangeValid$ Card.Creature',
      'RestRandomOrder$ True',
    ])
      expect(result.script.text).toContain(field);
  });

  it('refuses unattested neighboring profiles rather than erasing their differences', () => {
    for (const patch of [
      { count: 3 },
      { count: 6 },
      { filter: { cardTypes: ['enchantment'] } },
      { rest: 'bottom' },
    ]) {
      const effect = { ...selection, ...patch } as EffectInput;
      const result = transpileCard(spell('Other Selection', [effect]));
      expect(result.ok, JSON.stringify(patch)).toBe(false);
    }
  });
});

describe('source-attested four-card creature mana-value-bound Dig export', () => {
  const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['creature'], maxManaValue: 3 },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };

  it('retains the exact inclusive mana-value ceiling', () => {
    const result = transpileCard(spell('Other Selection', [selection]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain('DigNum$ 4');
    expect(result.script.text).toContain('ChangeValid$ Creature.cmcLE3');
  });

  it('refuses unattested windows, bounds, filters and remainder orders', () => {
    for (const patch of [
      { count: 3 },
      { count: 5 },
      { rest: 'bottom' },
      ...[2, 4].map((maxManaValue) => ({ filter: { cardTypes: ['creature'], maxManaValue } })),
      { filter: { maxManaValue: 3 } },
      { filter: { cardTypes: ['artifact'], maxManaValue: 3 } },
    ]) {
      const result = transpileCard(spell('Other Selection', [{ ...selection, ...patch } as EffectInput]));
      expect(result.ok, JSON.stringify(patch)).toBe(false);
    }
  });
});

describe('source-attested four- and five-card creature power-bound Dig export', () => {
  const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['creature'], maxPower: 2 },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };

  it.each([4, 5])('retains the exact inclusive power ceiling for count %i', (count) => {
    const result = transpileCard(spell('Other Selection', [{ ...selection, count }]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain(`DigNum$ ${count}`);
    expect(result.script.text).toContain('ChangeValid$ Creature.powerLE2');
  });

  it('refuses unattested windows, bounds, intersections and remainder orders', () => {
    for (const patch of [
      { count: 3 },
      { count: 6 },
      { rest: 'bottom' },
      ...[1, 3].map((maxPower) => ({ filter: { cardTypes: ['creature'], maxPower } })),
      { filter: { maxPower: 2 } },
      { filter: { cardTypes: ['creature'], maxPower: 2, maxManaValue: 3 } },
    ])
      expect(transpileCard(spell('Other Selection', [{ ...selection, ...patch } as EffectInput])).ok).toBe(
        false,
      );
  });
});
