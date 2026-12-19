import { describe, expect, it } from 'vitest';
import type { CardInput } from '@mtg/dsl';
import { parseCard, STANDARD_TREASURE_TOKEN, validateCard } from '@mtg/dsl';

const TARGET = {
  kind: 'targetPermanentOpponentControls',
  filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
} as const;
const destroy = { kind: 'destroyPermanent', target: TARGET };
const search = (searcher: string) => ({
  kind: 'searchLibrary',
  filter: { cardTypes: ['land'], supertypes: ['basic'] },
  destination: 'battlefield',
  searcher,
});
const TREASURE = { kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN };

const land = (effects: readonly unknown[]): CardInput =>
  ({
    kind: 'land',
    id: 'retained-land',
    name: 'Source',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    producesMana: [],
    abilities: [
      { kind: 'activated', cost: { mana: { generic: 1 }, tapSelf: true, sacrificeSelf: true }, effects },
    ],
  }) as unknown as CardInput;

describe('a land that destroys, lets the controller search, and makes a Treasure', () => {
  it('validates the three-effect shape only for the exact Treasure', () => {
    const probe = () =>
      validateCard(parseCard(land([destroy, search('thatPermanentsController'), TREASURE])));
    expect(probe).not.toThrow(/ABILITY_COUNT_INVALID/);
  });

  it.each([
    ['a different searcher', [destroy, search('eachPlayer'), TREASURE]],
    [
      'a different third effect',
      [
        destroy,
        search('thatPermanentsController'),
        { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
      ],
    ],
    [
      'a non-Treasure token',
      [
        destroy,
        search('thatPermanentsController'),
        { ...TREASURE, token: { ...TREASURE.token, name: 'Gold' } },
      ],
    ],
    ['an extra fourth effect', [destroy, search('thatPermanentsController'), TREASURE, TREASURE]],
    ['a Treasure first', [TREASURE, destroy, search('thatPermanentsController')]],
  ])('keeps refusing %s', (_label, effects) => {
    expect(() => validateCard(parseCard(land(effects)))).toThrow();
  });
});
