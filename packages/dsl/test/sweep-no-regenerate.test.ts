import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const wrath = (extra: Record<string, unknown> = {}): CardInput =>
  ({
    kind: 'sorcery',
    id: 'wrath-of-god-probe',
    name: 'Wrath of God',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, W: 2 },
    colors: ['W'],
    effects: [
      {
        kind: 'destroyPermanent',
        scope: 'allPermanents',
        scopeFilter: { cardTypes: ['creature'] },
        target: { kind: 'noTarget' },
        noRegenerate: true,
        ...extra,
      },
    ],
  }) as unknown as CardInput;

describe("Destroy all creatures. They can't be regenerated.", () => {
  it("prints Wrath of God's two sentences", () => {
    expect(renderOracleText(parseCard(wrath()))).toBe("Destroy all creatures. They can't be regenerated.");
  });

  it('refuses the library follow-up on that sweep', () => {
    expect(() => parseCard(wrath({ controllerLibraryFollowup: 'revealUntilLandToGraveyard' }))).toThrow();
  });
});
