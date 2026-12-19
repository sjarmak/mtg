import { expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

it('exports only the five source-attested four-card Scout subtype unions', () => {
  for (const subtypes of [
    ['Goblin', 'Swamp', 'Mountain'],
    ['Elf', 'Swamp', 'Forest'],
    ['Elemental', 'Island', 'Mountain'],
    ['Kithkin', 'Forest', 'Plains'],
    ['Merfolk', 'Plains', 'Island'],
  ]) {
    const selection: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
      kind: 'selectFromTopLibrary',
      count: 4,
      filter: { subtypes },
      optional: true,
      reveal: true,
      destination: 'hand',
      rest: 'randomBottom',
    };
    const result = transpileCard(spell('Other Selection', [selection]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain(`ChangeValid$ ${subtypes.join(',')}`);
    expect(result.script.text).toContain('RestRandomOrder$ True');
    for (const patch of [
      { count: 3 },
      { count: 5 },
      { rest: 'bottom' },
      { filter: { subtypes: subtypes.slice(0, 2) } },
      { filter: { subtypes, cardTypes: ['creature'] } },
    ])
      expect(transpileCard(spell('Other Selection', [{ ...selection, ...patch } as EffectInput])).ok).toBe(
        false,
      );
  }
});
