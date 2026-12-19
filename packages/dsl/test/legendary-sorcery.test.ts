import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, renderTypeLine, safeParseCard, type CardInput } from '../src';

const blast = (extra: object = {}): CardInput =>
  ({
    kind: 'sorcery',
    id: 'urzas-ruinous-blast-probe',
    name: "Urza's Ruinous Blast",
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4, W: 1 },
    colors: ['W'],
    supertypes: ['legendary'],
    castingRestriction: { kind: 'onlyIfControlsLegendaryCreatureOrPlaneswalker' },
    effects: [
      {
        kind: 'destroyPermanent',
        scope: 'allPermanents',
        scopeFilter: { cardTypes: ['creature'] },
        target: { kind: 'noTarget' },
      },
    ],
    ...extra,
  }) as unknown as CardInput;

describe('Legendary Sorcery', () => {
  it('prints the type line and the cast restriction', () => {
    const card = parseCard(blast());
    expect(renderTypeLine(card)).toBe('Legendary Sorcery');
    expect(renderOracleText(card)).toContain(
      'Cast this spell only if you control a legendary creature or planeswalker.',
    );
  });
  it('still refuses a legendary instant', () => {
    expect(safeParseCard({ ...blast(), kind: 'instant' } as never).ok).toBe(false);
  });
});
