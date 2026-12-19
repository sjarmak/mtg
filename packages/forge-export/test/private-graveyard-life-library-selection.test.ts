import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

describe('source-attested private four-card graveyard Dig export', () => {
  const selection = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: {},
    optional: false,
    reveal: false,
    destination: 'hand',
    rest: 'graveyard',
  } as const;

  it('retains the private selection and graveyard destination before life gain', () => {
    const result = transpileCard(
      spell('Other Selection', [selection, { kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain('DigNum$ 4 | ChangeNum$ 1 | DestinationZone2$ Graveyard');
    expect(result.script.text).toContain('DB$ GainLife');
  });

  it('refuses neighboring valid profiles instead of discarding their differences', () => {
    for (const patch of [{ count: 3 }, { count: 5 }, { rest: 'bottom' }, { rest: 'randomBottom' }]) {
      const effect = { ...selection, ...patch } as EffectInput;
      const result = transpileCard(spell('Other Selection', [effect]));
      expect(result.ok, JSON.stringify(patch)).toBe(false);
      if (!result.ok) expect(result.rejections.map(({ code }) => code)).toContain('UNMAPPED_EFFECT_KIND');
    }
  });

  it('exports the exact seven-card mandatory private pair but not unattested five or six-card pairs', () => {
    const effect = { ...selection, count: 7, take: 2 } as const;
    const result = transpileCard(spell('Other Selection', [effect]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain('DigNum$ 7 | ChangeNum$ 2 | DestinationZone2$ Graveyard');
    for (const count of [5, 6])
      expect(transpileCard(spell('Other Selection', [{ ...effect, count }])).ok).toBe(false);
  });
});
