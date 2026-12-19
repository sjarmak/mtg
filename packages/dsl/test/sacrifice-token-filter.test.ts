/** Token status on the filter of a sacrifice a player chooses (CR 111.1, 701.17a), and nowhere else. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, validateCard } from '../src/index';

function spell(effects: unknown[], overrides: Record<string, unknown> = {}): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-token-edict',
    name: 'Token Edict',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    effects,
    ...overrides,
  } as CardInput;
}

const sacrifice = (filter: unknown, extra: Record<string, unknown> = {}) => ({
  kind: 'sacrificePermanent',
  target: { kind: 'noTarget' },
  players: 'eachOpponent',
  filter,
  ...extra,
});

const NONTOKEN = { cardTypes: ['creature'], tokenStatus: 'nontoken' };
const TOKEN = { cardTypes: ['creature'], tokenStatus: 'token' };

describe('a token status on a chosen sacrifice', () => {
  it('prints nontoken before the noun and token after it, singular or plural', () => {
    const text = (filter: unknown, extra?: Record<string, unknown>) =>
      renderOracleText(parseCard(spell([sacrifice(filter, extra)])));
    expect(text(NONTOKEN)).toBe('Each opponent sacrifices a nontoken creature of their choice.');
    expect(text(TOKEN)).toBe('Each opponent sacrifices a creature token of their choice.');
    expect(text(TOKEN, { count: 2 })).toBe('Each opponent sacrifices two creature tokens of their choice.');
    expect(text(NONTOKEN, { count: 2 })).toBe(
      'Each opponent sacrifices two nontoken creatures of their choice.',
    );
    expect(text({ tokenStatus: 'nontoken' })).toBe(
      'Each opponent sacrifices a nontoken permanent of their choice.',
    );
    expect(validateCard(parseCard(spell([sacrifice(TOKEN)])))).toEqual([]);
  });
});

describe('a token status anywhere else', () => {
  // Each site would have to read it and print it; none does, so each refuses it outright.
  const refused: readonly (readonly [string, CardInput])[] = [
    [
      'a target filter',
      spell([
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { excludeColors: ['B'], tokenStatus: 'nontoken' } },
        },
      ]),
    ],
    [
      'a sweep scope filter',
      spell([
        {
          kind: 'destroyPermanent',
          scope: 'allPermanents',
          scopeFilter: NONTOKEN,
          target: { kind: 'noTarget' },
        },
      ]),
    ],
    ['untapPermanents', spell([{ kind: 'untapPermanents', upTo: 2, filter: TOKEN }])],
    [
      'a battlefield count',
      spell([
        {
          kind: 'drawCards',
          count: { kind: 'filteredCount', zone: 'battlefield', whose: 'you', filter: TOKEN },
          target: { kind: 'noTarget' },
        },
      ]),
    ],
    [
      'a graveyard count',
      spell([
        {
          kind: 'drawCards',
          count: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: NONTOKEN },
          target: { kind: 'noTarget' },
        },
      ]),
    ],
    [
      'an alternative-cost sacrifice',
      {
        kind: 'creature',
        id: 'tst-token-alt-cost',
        name: 'Token Alt Cost',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 2 },
        colors: ['B'],
        manaCost: { generic: 6, B: 3 },
        subtypes: ['Demon'],
        power: 9,
        toughness: 9,
        keywords: [],
        alternativeCost: { payLife: 6, sacrificeMatching: { count: 3, filter: TOKEN } },
      } as unknown as CardInput,
    ],
  ];

  it.each(refused)('is refused on %s, and the same card without it is legal', (_site, card) => {
    expect(() => parseCard(card)).toThrow(/SCHEMA_INVALID|tokenStatus/u);
    const bare = JSON.parse(JSON.stringify(card).replace(/,?"tokenStatus":"(?:non)?token"/gu, ''));
    expect(() => parseCard(bare)).not.toThrow();
  });
});
