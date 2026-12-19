import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

describe('source-attested five-card optional green random-bottom Dig export', () => {
  const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 5,
    filter: { colors: ['G'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  it('retains the green color predicate without a creature or monocolor restriction', () => {
    const result = transpileCard(spell('Other Selection', [selection]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    for (const field of [
      'DigNum$ 5',
      'ChangeNum$ 1',
      'Optional$ True',
      'ForceRevealToController$ True',
      'ChangeValid$ Card.Green',
      'RestRandomOrder$ True',
    ])
      expect(result.script.text).toContain(field);
  });
  it('refuses neighboring windows, colors, intersections and remainder orders', () => {
    for (const patch of [
      { count: 4 },
      { count: 6 },
      { filter: { colors: ['U'] } },
      { filter: { colors: ['G'], cardTypes: ['creature'] } },
      { rest: 'bottom' },
    ])
      expect(transpileCard(spell('Other Selection', [{ ...selection, ...patch } as EffectInput])).ok).toBe(
        false,
      );
  });
});
