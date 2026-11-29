/**
 * A two-word creature type is one type (CR 205.3m, Time Lord).
 *
 * The card stores it as one subtype entry, the validator accepts it, and a
 * subtype-scoped static reads it as a whole: a Time Lord gets the bonus, while
 * a creature that is a Time and a Lord separately does not.
 */
import { parseCard, renderTypeLine } from '@mtg/dsl';
import { powerOf, scenario, toughnessOf } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature } from './cards';
import { oidOf } from './helpers';

const LEADER = parseCard({
  kind: 'creature',
  id: 'tst-sundial-elder',
  name: 'Sundial Elder',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { W: 2 },
  colors: ['W'],
  subtypes: ['Time Lord', 'Advisor'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: 'Time Lord',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
  ],
});

const KIN = creature('Hourglass Traveler', 2, 2, { subtypes: ['Time Lord'] });
const SPLIT = creature('Brass Noble', 2, 2, { subtypes: ['Time', 'Lord'] });

describe('a two-word creature type', () => {
  it('prints as one type on the type line', () => {
    expect(renderTypeLine(LEADER)).toBe('Creature — Time Lord Advisor');
  });

  it('is refused when its words are not single-spaced capitalized words', () => {
    for (const subtype of ['Time  Lord', 'Time lord', ' Time Lord', 'Time Lord ']) {
      expect(() => creature('Crooked Traveler', 1, 1, { subtypes: [subtype] }), subtype).toThrow();
    }
  });

  it('matches a subtype-scoped static only as the whole type', () => {
    const { state } = scenario({
      battlefield: [
        { card: LEADER, controller: 0 },
        { card: KIN, controller: 0 },
        { card: SPLIT, controller: 0 },
      ],
    });
    const kin = oidOf(state, KIN.name);
    const split = oidOf(state, SPLIT.name);
    expect([powerOf(state, kin), toughnessOf(state, kin)]).toEqual([3, 3]);
    expect([powerOf(state, split), toughnessOf(state, split)]).toEqual([2, 2]);
  });
});
