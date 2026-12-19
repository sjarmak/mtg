import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { mustTranspile } from './helpers';

const base = {
  kind: 'creature',
  id: 'tst-ward-export',
  name: 'Warded Sentinel',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  power: 2,
  toughness: 3,
} as const;

describe('Ward Forge export', () => {
  it('exports K:Ward lines for mana, pay-life, discard, compound, and stacked Ward costs', () => {
    const manaWard = parseCard({ ...base, keywordAbilities: [{ kind: 'ward', mana: { generic: 2 } }] });
    expect(mustTranspile(manaWard)).toContain('K:Ward:2\n');

    const coloredWard = parseCard({
      ...base,
      keywordAbilities: [{ kind: 'ward', mana: { generic: 1, W: 1 } }],
    });
    expect(mustTranspile(coloredWard)).toContain('K:Ward:1 W\n');

    const lifeWard = parseCard({ ...base, keywordAbilities: [{ kind: 'ward', payLife: 3 }] });
    expect(mustTranspile(lifeWard)).toContain('K:Ward:PayLife<3>\n');

    const discardWard = parseCard({ ...base, keywordAbilities: [{ kind: 'ward', discardCards: 1 }] });
    expect(mustTranspile(discardWard)).toContain('K:Ward:Discard<1/Card>\n');

    const compoundWard = parseCard({
      ...base,
      keywordAbilities: [{ kind: 'ward', mana: { generic: 2 }, payLife: 2 }],
    });
    expect(mustTranspile(compoundWard)).toContain('K:Ward:2 PayLife<2>\n');

    const doubleWard = parseCard({
      ...base,
      keywordAbilities: [
        { kind: 'ward', mana: { generic: 1 } },
        { kind: 'ward', discardCards: 1 },
      ],
    });
    const script = mustTranspile(doubleWard);
    expect(script).toContain('K:Ward:1\n');
    expect(script).toContain('K:Ward:Discard<1/Card>\n');
  });
});
