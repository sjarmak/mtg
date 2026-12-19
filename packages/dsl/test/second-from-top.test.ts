import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

describe('Oust', () => {
  it("prints Oust's first sentence", () => {
    const card = parseCard({
      kind: 'sorcery',
      id: 'oust-probe',
      name: 'Oust',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { W: 1 },
      colors: ['W'],
      effects: [{ kind: 'putOnLibrary', position: 'secondFromTop', target: { kind: 'targetCreature' } }],
    } as unknown as CardInput);
    expect(renderOracleText(card)).toBe("Put target creature into its owner's library second from the top.");
  });
});
