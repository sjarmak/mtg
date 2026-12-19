import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard, type Card, type CardInput } from '@mtg/dsl';
import { getObject, scenario, type PlayerId } from '@mtg/kernel';
import { apply } from './helpers';

const punisher = (name: string, refinement: Record<string, unknown>) =>
  parseCard({
    kind: 'enchantment',
    id: `tst-${name.toLowerCase().replace(' ', '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, R: 1 },
    colors: ['R'],
    subtypes: [],
    abilities: [
      {
        kind: 'triggered',
        condition: 'aPlayerTapsLandForMana',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'triggeringPlayer' } }],
        ...refinement,
      },
    ],
  } as unknown as CardInput);

const BURNING_EARTH = punisher('Burning Earth', { tappedLandIsNonbasic: true });
const MANABARBS = punisher('Manabarbs', {});
const FOREST = BASIC_LANDS[4]!;
const NONBASIC_LAND = parseCard({
  kind: 'land',
  id: 'tst-nonbasic-land',
  name: 'Odd Land',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  producesMana: ['C'],
});
const TWO_MANA_LAND = parseCard({
  kind: 'land',
  id: 'tst-two-mana-land',
  name: 'Twin Land',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  colors: [],
  producesMana: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['G', 'W'], amount: 1, distribution: 'fixed' }],
    },
  ],
} as unknown as CardInput);
const MANA_ROCK = parseCard({
  kind: 'artifact',
  id: 'tst-mana-rock',
  name: 'Odd Rock',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 1 },
  colors: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    },
  ],
} as unknown as CardInput);

function livesAfterTap(enchantment: Card, source: Card, color: string, tapper: PlayerId, owner: PlayerId) {
  const start = scenario({
    active: tapper,
    battlefield: [
      { card: enchantment, controller: owner },
      { card: source, controller: tapper },
    ],
  });
  const oid = start.state.battlefield.find((id) => getObject(start.state, id).card.id === source.id)!;
  let current = apply(start, {
    type: 'activateManaAbility',
    player: tapper,
    oid,
    color: color as 'C',
  });
  for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
    current = apply(current, { type: 'passPriority', player: tapper });
    if (current.state.stack.length > 0)
      current = apply(current, { type: 'passPriority', player: (1 - tapper) as PlayerId });
  }
  return current.state.players.map((player) => player.life);
}

describe('Burning Earth: whenever a player taps a nonbasic land for mana, 1 damage to that player', () => {
  it.each([0, 1] as const)(
    'damages player %i for tapping a nonbasic land, whoever controls the enchantment',
    (tapper) => {
      const expected = tapper === 0 ? [19, 20] : [20, 19];
      expect(livesAfterTap(BURNING_EARTH, NONBASIC_LAND, 'C', tapper, 0)).toEqual(expected);
      expect(livesAfterTap(BURNING_EARTH, NONBASIC_LAND, 'C', tapper, 1)).toEqual(expected);
    },
  );

  it.each([0, 1] as const)('ignores a basic land tapped by player %i', (tapper) => {
    expect(livesAfterTap(BURNING_EARTH, FOREST, 'G', tapper, 0)).toEqual([20, 20]);
  });

  it('ignores a nonland mana source', () => {
    expect(livesAfterTap(BURNING_EARTH, MANA_ROCK, 'C', 0, 0)).toEqual([20, 20]);
  });

  it('counts one tap as one trigger however much mana the land adds', () => {
    expect(livesAfterTap(BURNING_EARTH, TWO_MANA_LAND, 'G', 0, 1)).toEqual([19, 20]);
  });

  it('is what separates it from Manabarbs, which damages for a basic land too', () => {
    expect(livesAfterTap(MANABARBS, FOREST, 'G', 1, 0)).toEqual([20, 19]);
  });
});
