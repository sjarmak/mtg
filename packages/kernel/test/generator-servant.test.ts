import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  hasKeyword,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { creature, sorcery } from './cards';
import { handOidOf, oidOf } from './helpers';

const GENERATOR_SERVANT = parseCard({
  kind: 'creature',
  id: 'm15-generator-servant',
  name: 'Generator Servant',
  rarity: 'common',
  set: { code: 'M15', collectorNumber: 143 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  subtypes: ['Elemental'],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [
        { kind: 'addMana', produces: ['C'], amount: 2, spentRider: { kind: 'creatureSpellGainsHaste' } },
      ],
    },
  ],
});

const PASSES: readonly Action[] = [
  { type: 'passPriority', player: 0 },
  { type: 'passPriority', player: 1 },
];

const BEAR = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1 } });
const OGRE = creature('Hill Ogre', 3, 3, { cost: { generic: 2 } });
const STUDY = sorcery('Quiet Study', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
  generic: 1,
});

function sacrificeServant(hand: ReturnType<typeof creature>[]): GameState {
  const start = scenario({
    battlefield: [{ card: GENERATOR_SERVANT, controller: 0 }],
    hands: [hand, []],
  }).state;
  return reduce(start, {
    type: 'activateManaAbility',
    player: 0,
    oid: oidOf(start, 'Generator Servant'),
    color: 'C',
  }).state;
}

function castAndResolve(state: GameState, name: string): GameState {
  const oid = handOidOf(state, 0, name);
  const targets = name === 'Quiet Study' ? [null] : [];
  const cast = reduce(state, { type: 'castSpell', player: 0, oid, targets });
  return reduceAll(cast.state, PASSES).state;
}

function hasHaste(state: GameState, name: string): boolean {
  return hasKeyword(state, oidOf(state, name), 'haste');
}

describe('Generator Servant (M15): mana that gives haste to the creature spell it pays for', () => {
  it('adds two colorless mana and is sacrificed as part of the cost', () => {
    const start = scenario({
      battlefield: [{ card: GENERATOR_SERVANT, controller: 0 }],
      hands: [[OGRE], []],
    }).state;
    const servant = oidOf(start, 'Generator Servant');
    const state = sacrificeServant([OGRE]);
    expect(state.players[0].pool.C).toBe(2);
    expect(state.battlefield).not.toContain(servant);
  });

  it('gives haste to a creature spell paid with that mana', () => {
    const state = castAndResolve(sacrificeServant([OGRE]), 'Hill Ogre');
    expect(hasHaste(state, 'Hill Ogre')).toBe(true);
    expect(state.continuous.filter((effect) => effect.duration === 'endOfTurn')).toHaveLength(1);
  });

  it('gives no haste to a creature paid for with ordinary colorless mana', () => {
    const start = scenario({ battlefield: [], hands: [[OGRE], []] }).state;
    const withPool: GameState = {
      ...start,
      players: [{ ...start.players[0], pool: { ...start.players[0].pool, C: 2 } }, start.players[1]],
    };
    expect(hasHaste(castAndResolve(withPool, 'Hill Ogre'), 'Hill Ogre')).toBe(false);
  });

  it('spends one marked mana on a noncreature spell without granting haste, leaving one marked', () => {
    const state = castAndResolve(sacrificeServant([STUDY, BEAR]), 'Quiet Study');
    expect(state.players[0].pool.C).toBe(1);
    expect(state.players[0].pool.hasteC).toBe(1);
  });

  it('still gives haste to a creature cast with the marked mana left after a noncreature spell', () => {
    const afterStudy = castAndResolve(sacrificeServant([STUDY, BEAR]), 'Quiet Study');
    expect(hasHaste(castAndResolve(afterStudy, 'Runeclaw Bear'), 'Runeclaw Bear')).toBe(true);
  });

  it('marks the mana a creature spell spends first, leaving the unspent mana marked', () => {
    const afterBear = castAndResolve(sacrificeServant([BEAR, STUDY]), 'Runeclaw Bear');
    expect(hasHaste(afterBear, 'Runeclaw Bear')).toBe(true);
    expect(afterBear.players[0].pool.hasteC).toBe(1);
  });

  it('loses the marked mana when the pool empties at the end of the step', () => {
    let current = sacrificeServant([BEAR]);
    expect(current.players[0].pool.hasteC).toBe(2);
    for (let guard = 0; guard < 8 && (current.players[0].pool.C ?? 0) > 0; guard += 1) {
      if (pendingDecision(current)?.kind !== 'priority') break;
      current = reduceAll(current, PASSES).state;
    }
    expect(current.players[0].pool.C).toBe(0);
    expect(current.players[0].pool.hasteC ?? 0).toBe(0);
  });
});
