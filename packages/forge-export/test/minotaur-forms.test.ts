import { describe, expect, it } from 'vitest';
import { transpileCard } from '../src';
import { creature } from './helpers';

function rejectionsOf(overrides: Parameters<typeof creature>[1]) {
  const result = transpileCard(creature('Minotaur Fixture', { subtypes: ['Minotaur'], ...overrides }));
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.rejections;
}

describe('Minotaur-batch forms Forge cannot express', () => {
  it('rejects a colored-only cost reduction by name', () => {
    const [first] = rejectionsOf({
      colors: ['B', 'R'],
      manaCost: { generic: 1, B: 1, R: 1 },
      costReduction: { cardType: null, subtype: 'Minotaur', amount: 2, reducesColored: ['B', 'R'] },
    });
    expect(first?.code).toBe('UNMAPPED_EFFECT_KIND');
    expect(first?.path).toBe('costReduction');
  });

  it('rejects a block restriction that excludes its own source', () => {
    const [first] = rejectionsOf({
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          enabledWhile: { kind: 'controlsNoneOfSubtypes', subtypes: ['Minotaur'], another: true },
          modification: { kind: 'cantBlock' },
        },
      ],
    });
    expect(first?.code).toBe('UNMAPPED_EFFECT_KIND');
  });
});
