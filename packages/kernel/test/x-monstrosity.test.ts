import { describe, expect, it } from 'vitest';
import type { Ability } from '@mtg/dsl';
import { counterCount, lookupObject, scenario, type GameState, type ReduceResult } from '@mtg/kernel';
import { creature, lands, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const X_MONSTROSITY: Ability = {
  kind: 'activated',
  cost: {
    mana: { generic: 0, W: 0, U: 0, B: 0, R: 1, G: 0, hasX: true },
    tapSelf: false,
    sacrificeSelf: false,
  },
  effects: [{ kind: 'monstrosity', count: { kind: 'chosenX' } }],
};

const WHEN_MONSTROUS: Ability = {
  kind: 'triggered',
  condition: 'selfBecomesMonstrous',
  effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
};

const hydra = creature('Probe Hydra', 1, 1, { abilities: [X_MONSTROSITY, WHEN_MONSTROUS] });

function board(): ReduceResult {
  return scenario({
    battlefield: [
      { card: hydra, controller: 0 },
      ...lands(MOUNTAIN, 4).map((land) => ({ card: land, controller: 0 as const })),
    ],
  });
}

function activate(from: ReduceResult, x: number): ReduceResult {
  let current = apply(from, {
    type: 'activateAbility',
    player: 0,
    oid: oidOf(from.state, 'Probe Hydra'),
    abilityIndex: 0,
    targets: [null],
    sacrifices: [],
    x,
  });
  for (let guard = 0; guard < 8 && current.state.stack.length > 0; guard += 1) {
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

const counters = (state: GameState): number =>
  counterCount(lookupObject(state.objects, oidOf(state, 'Probe Hydra'))!.counters, 'plusOnePlusOne');
const monstrous = (state: GameState): boolean =>
  lookupObject(state.objects, oidOf(state, 'Probe Hydra'))?.monstrous === true;

describe('Monstrosity X (CR 701.31, 602.2b)', () => {
  it('puts the announced X counters on the creature, pays X more mana, and makes it monstrous', () => {
    const after = activate(board(), 3);
    expect(counters(after.state)).toBe(3);
    expect(monstrous(after.state)).toBe(true);
    expect(after.state.players[0].life).toBe(22);
  });

  it('with X = 0 places no counters but the creature still becomes monstrous and the trigger fires', () => {
    const after = activate(board(), 0);
    expect(counters(after.state)).toBe(0);
    expect(monstrous(after.state)).toBe(true);
    expect(after.state.players[0].life).toBe(22);
  });

  it('does nothing when the creature is already monstrous, whatever X is announced', () => {
    const second = activate(activate(board(), 1), 1);
    expect(counters(second.state)).toBe(1);
    expect(second.state.players[0].life).toBe(22);
  });
});
