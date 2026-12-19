import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { mustTranspile } from './helpers';

const body = {
  kind: 'creature',
  id: 'tst-empty-hue',
  name: 'Empty Hue',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, B: 1 },
  colors: [],
  power: 3,
  toughness: 2,
};

describe('exact creature Devoid export', () => {
  it('prints one Devoid row without rewriting the colored mana cost', () => {
    const card = parseCard({ ...body, devoid: true });
    const script = mustTranspile(card);
    expect(script.split('\n').filter((line) => line.startsWith('K:'))).toEqual(['K:Devoid']);
    expect(script).toContain('ManaCost:2 B\n');
    expect(script).not.toContain('Colors:');
    expect(card).toMatchObject({ manaCost: { generic: 2, B: 1 }, colors: [] });
  });

  it('preserves every color, repeated pips, multiple colors and hybrid costs', () => {
    for (const [manaCost, printed] of [
      [{ generic: 2, W: 1 }, '2 W'],
      [{ generic: 1, U: 2 }, '1 U U'],
      [{ B: 3 }, 'B B B'],
      [{ generic: 3, R: 1 }, '3 R'],
      [{ G: 1 }, 'G'],
      [{ generic: 1, W: 1, B: 1 }, '1 W B'],
      [{ generic: 2, hybrid: { 'U/R': 1 } }, '2 UR'],
    ] as const) {
      const card = parseCard({ ...body, devoid: true, manaCost });
      const script = mustTranspile(card);
      expect(script).toContain(`ManaCost:${printed}\n`);
      expect(script.split('\n').filter((line) => line === 'K:Devoid')).toHaveLength(1);
      expect(card.colors).toEqual([]);
    }
  });

  it('does not infer Devoid from a colorless face or a colored cost', () => {
    const ordinary = parseCard({ ...body, colors: ['B'] });
    const colorless = parseCard({ ...body, manaCost: { generic: 3 } });
    expect(mustTranspile(ordinary)).not.toContain('K:Devoid');
    expect(mustTranspile(colorless)).not.toContain('K:Devoid');
    expect(mustTranspile(ordinary)).toContain('ManaCost:2 B\n');
    expect(mustTranspile(colorless)).toContain('ManaCost:3\n');
  });

  it('exports K:Devoid on instants, sorceries, enchantments, and colored artifacts without rewriting mana cost', () => {
    const instant = parseCard({
      kind: 'instant',
      id: 'tst-devoid-bolt',
      name: 'Devoid Bolt',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 1, R: 1 },
      colors: [],
      devoid: true,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    });
    const script = mustTranspile(instant);
    expect(script.split('\n').filter((line) => line === 'K:Devoid')).toHaveLength(1);
    expect(script).toContain('ManaCost:1 R\n');
    expect(script).not.toContain('Colors:');

    const artifact = parseCard({
      kind: 'artifact',
      id: 'tst-empty-hue-artifact',
      name: 'Empty Hue Artifact',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { B: 1 },
      colors: [],
      devoid: true,
    });
    const artifactScript = mustTranspile(artifact);
    expect(artifactScript.split('\n').filter((line) => line === 'K:Devoid')).toHaveLength(1);
    expect(artifactScript).toContain('ManaCost:B\n');
    expect(artifactScript).not.toContain('Colors:');
  });

  it('refuses colored faces, costs without colored symbols, lands, and nontrue markers', () => {
    for (const patch of [
      { colors: ['B'] },
      { manaCost: { generic: 3 } },
      { manaCost: { C: 3 } },
      { devoid: false },
      { devoid: 'true' },
    ]) {
      expect(() => parseCard({ ...body, devoid: true, ...patch })).toThrow();
    }
    expect(() =>
      parseCard({
        kind: 'land',
        id: 'tst-empty-hue-land',
        name: 'Empty Hue Land',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 4 },
        colors: [],
        devoid: true,
      }),
    ).toThrow();
  });
});
