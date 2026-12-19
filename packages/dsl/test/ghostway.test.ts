import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

export const ghostway = (overrides: Record<string, unknown> = {}) =>
  ({
    kind: 'instant',
    id: 'tst-ghostway',
    name: 'Ghostway',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    effects: [
      {
        kind: 'exileTarget',
        target: { kind: 'noTarget' },
        scope: 'permanentsYouControl',
        scopeFilter: { cardTypes: ['creature'] },
        returnEachAtNextEndStep: true,
        ...overrides,
      },
    ],
  }) as never;

describe('Ghostway', () => {
  it('prints the exile and the group return as Oracle does', () => {
    const card = parseCard(ghostway());
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      "Exile each creature you control. Return those cards to the battlefield under their owner's control at the beginning of the next end step.",
    );
  });

  it('refuses the group return on any other exile', () => {
    expect(() => parseCard(ghostway({ scope: 'permanentsOpponentsControl' }))).toThrow(
      /returnEachAtNextEndStep/u,
    );
    expect(() => parseCard(ghostway({ scopeFilter: { cardTypes: ['artifact'] } }))).toThrow(
      /returnEachAtNextEndStep/u,
    );
    expect(() => parseCard(ghostway({ returnAtNextEndStep: { tapped: true, under: 'owner' } }))).toThrow(
      /returnEachAtNextEndStep|returnAtNextEndStep/u,
    );
  });
});
