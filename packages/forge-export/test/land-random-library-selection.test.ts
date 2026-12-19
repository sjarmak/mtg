import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

describe('source-attested six-card optional land random-bottom Dig export', () => {
  const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 6,
    filter: { cardTypes: ['land'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  it('retains every selection field instead of borrowing a creature or basic-land filter', () => {
    const result = transpileCard(spell('Other Selection', [selection]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    for (const field of [
      'DigNum$ 6',
      'ChangeNum$ 1',
      'Optional$ True',
      'ForceRevealToController$ True',
      'ChangeValid$ Land',
      'RestRandomOrder$ True',
    ])
      expect(result.script.text).toContain(field);
  });
  it('refuses neighboring windows, filters and remainder orders', () => {
    for (const patch of [
      { count: 5 },
      { count: 4 },
      { filter: { cardTypes: ['creature'] } },
      { filter: { cardTypes: ['land'], supertypes: ['basic'] } },
      { rest: 'bottom' },
    ])
      expect(transpileCard(spell('Other Selection', [{ ...selection, ...patch } as EffectInput])).ok).toBe(
        false,
      );
  });
});
