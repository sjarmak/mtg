import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

describe('source-attested private three-card Dig export', () => {
  const selection = {
    kind: 'selectFromTopLibrary',
    count: 3,
    filter: {},
    optional: false,
    reveal: false,
    destination: 'hand',
    rest: 'bottom',
  } as const;

  it('retains private ordered selection and proliferate in one spell', () => {
    const result = transpileCard(spell('Other Selection', [selection, { kind: 'proliferate' }]));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain('DigNum$ 3 | ChangeNum$ 1 | NoReveal$ True');
    expect(result.script.text).toContain('DB$ Proliferate');
  });

  it('refuses neighboring valid profiles instead of erasing their differences', () => {
    for (const patch of [
      { count: 4 },
      { count: 5 },
      { rest: 'randomBottom' },
      { rest: 'graveyard' },
      { filter: { cardTypes: ['creature'] }, optional: true, reveal: true },
    ]) {
      const effect = { ...selection, ...patch } as EffectInput;
      const result = transpileCard(spell('Other Selection', [effect, { kind: 'proliferate' }]));
      expect(result.ok, JSON.stringify(patch)).toBe(false);
      if (!result.ok) expect(result.rejections.map(({ code }) => code)).toContain('UNMAPPED_EFFECT_KIND');
    }
  });
});
