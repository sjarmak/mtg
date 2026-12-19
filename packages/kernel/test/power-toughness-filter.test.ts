import { describe, expect, it } from 'vitest';
import type { GameState } from '@mtg/kernel';
import { lookupObject, opponentOf, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { creature, SWAMP, sorcery, tribalLord } from './cards';


const SWEEP_COST = { generic: 2, B: 2 } as const;

const destroyCreaturesWith = (name: string, bounds: Record<string, number>) =>
  sorcery(
    name,
    [
      {
        kind: 'destroyPermanent',
        scope: 'allPermanents',
        scopeFilter: { cardTypes: ['creature'], ...bounds },
        target: { kind: 'noTarget' },
      },
    ],
    SWEEP_COST,
  );

const BEAR = creature('Runeclaw Bear', 2, 2);
const GIANT = creature('Hill Giant', 3, 3);
const WALL = creature('Stone Wall', 0, 5);
const GNAT = creature('Gnat', 1, 1);
const SCOUT = creature('Pack Scout', 2, 2, { subtypes: ['Wolf'] });
const ALPHA = tribalLord('Alpha Wolf', 'Wolf', { power: 1, toughness: 1 });

function resolveFirstSpell(start: GameState): GameState {
  const oid = playerOf(start, 0).hand[0] ?? '';
  const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets: [null] });
  const priority = cast.state.turn.priority;
  if (priority === null) throw new Error('no priority after cast');
  return reduceAll(cast.state, [
    { type: 'passPriority', player: priority },
    { type: 'passPriority', player: opponentOf(priority) },
  ]).state;
}

const standing = (state: GameState): readonly string[] =>
  state.battlefield
    .map((oid) => lookupObject(state.objects, oid)?.card.name ?? '(gone)')
    .filter((name) => name !== 'Swamp')
    .sort();

const swamps = Array.from({ length: 4 }, () => ({ card: SWAMP, controller: 0 as const }));
const board = [...swamps, ...[BEAR, GIANT, WALL, GNAT].map((card) => ({ card, controller: 1 as const }))];

describe('a sweep bounded by power or toughness', () => {
  it('destroys exactly the creatures whose power meets the floor, not the ones with large toughness', () => {
    const start = scenario({
      battlefield: board,
      hands: [[destroyCreaturesWith('Test Bust', { minPower: 3 })], []],
    });
    expect(standing(resolveFirstSpell(start.state))).toEqual(['Gnat', 'Runeclaw Bear', 'Stone Wall']);
  });

  it('destroys exactly the creatures whose toughness is at or under the cap, a 0-power wall surviving', () => {
    const start = scenario({
      battlefield: board,
      hands: [[destroyCreaturesWith('Test Squeeze', { maxToughness: 2 })], []],
    });
    expect(standing(resolveFirstSpell(start.state))).toEqual(['Hill Giant', 'Stone Wall']);
  });

  it('treats both ends of a power cap as inclusive', () => {
    const start = scenario({
      battlefield: board,
      hands: [[destroyCreaturesWith('Test Trim', { maxPower: 2 })], []],
    });
    expect(standing(resolveFirstSpell(start.state))).toEqual(['Hill Giant']);
  });

  it('reads current power after a continuous effect, so a lord lifts a 2-power creature over the floor', () => {
    const start = scenario({
      battlefield: [
        ...swamps,
        { card: SCOUT, controller: 1 },
        { card: ALPHA, controller: 1 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[destroyCreaturesWith('Test Bust', { minPower: 3 })], []],
    });
    expect(standing(resolveFirstSpell(start.state))).toEqual(['Alpha Wolf', 'Runeclaw Bear']);
  });
});

describe('a count bounded by power', () => {
  it('draws one card per creature you control with power 3 or greater, ignoring opposing and smaller creatures', () => {
    const drawPerBigCreature = sorcery(
      'Test Revelation',
      [
        {
          kind: 'drawCards',
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'you',
            filter: { cardTypes: ['creature'], minPower: 3 },
          },
          target: { kind: 'noTarget' },
        },
      ],
      { generic: 2, B: 2 },
    );
    const start = scenario({
      battlefield: [
        ...swamps,
        { card: GIANT, controller: 0 },
        { card: creature('Ogre', 4, 3), controller: 0 },
        { card: BEAR, controller: 0 },
        { card: creature('Enemy Giant', 5, 5), controller: 1 },
      ],
      hands: [[drawPerBigCreature], []],
      libraries: [[BEAR, BEAR, BEAR, BEAR], []],
    });
    const after = resolveFirstSpell(start.state);
    expect(playerOf(after, 0).hand).toHaveLength(2);
  });
});
