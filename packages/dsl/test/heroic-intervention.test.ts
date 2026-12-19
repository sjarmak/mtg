import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';

const grant = (extra: object = {}, scope = 'permanentsYouControl'): CardInput =>
  ({
    kind: 'instant',
    id: 'heroic-intervention',
    name: 'Heroic Intervention',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['G'],
    manaCost: { generic: 1, G: 1 },
    effects: [
      {
        kind: 'grantKeywordUntilEndOfTurn',
        keyword: 'hexproof',
        additionalKeywords: ['indestructible'],
        target: { kind: 'noTarget' },
        scope,
        ...extra,
      },
    ],
  }) as unknown as CardInput;

describe('whole-board hexproof and indestructible grant', () => {
  it('validates and prints the Oracle text', () => {
    expect(renderOracleText(parseCard(grant()))).toBe(
      'Permanents you control gain hexproof and indestructible until end of turn.',
    );
  });

  it.each([
    ['another scope', grant({}, 'allPermanents')],
    ["opponents' permanents", grant({}, 'permanentsOpponentsControl')],
    ['hexproof alone', grant({ additionalKeywords: undefined })],
    ['indestructible first', grant({ keyword: 'indestructible', additionalKeywords: ['hexproof'] })],
    ['shroud as the first keyword', grant({ keyword: 'shroud' })],
    ['flying as the first keyword', grant({ keyword: 'flying' })],
    ['shroud instead', grant({ additionalKeywords: ['shroud'] })],
    ['a combat keyword added', grant({ additionalKeywords: ['indestructible', 'flying'] })],
    ['flying alone', grant({ keyword: 'flying', additionalKeywords: undefined })],
    [
      'indestructible alone on every permanent',
      grant({ keyword: 'indestructible', additionalKeywords: undefined }, 'allPermanents'),
    ],
    ['defender removal', grant({ removeKeywordAbility: 'defender' })],
  ])('refuses %s with no scopeFilter', (_label, input) => {
    expect(safeParseCard(input).ok).toBe(false);
  });

  it('still validates a creature-only keyword grant and refuses noncreature filters for combat keywords', () => {
    const creaturesFly = grant(
      { keyword: 'flying', additionalKeywords: undefined, scopeFilter: { cardTypes: ['creature'] } },
      'permanentsYouControl',
    );
    expect(safeParseCard(creaturesFly).ok).toBe(true);
    const landsFly = grant(
      { keyword: 'flying', additionalKeywords: undefined, scopeFilter: { cardTypes: ['land'] } },
      'permanentsYouControl',
    );
    expect(safeParseCard(landsFly).ok).toBe(false);
  });
});
