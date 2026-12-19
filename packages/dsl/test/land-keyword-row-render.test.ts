import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const land = (extra: object = {}) =>
  parseCard({
    kind: 'land',
    id: 'tst-keyword-land',
    name: 'Keyword Land',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: [],
    producesMana: ['C'],
    ...extra,
  });

describe('a land with a keyword in its text box', () => {
  it('prints the keyword row above the mana ability', () => {
    expect(renderOracleText(land({ keywords: ['vigilance'] }))).toBe('Vigilance\n{T}: Add {C}.');
  });

  it('prints nothing extra for a land without keywords', () => {
    expect(renderOracleText(land())).toBe('{T}: Add {C}.');
  });
});
