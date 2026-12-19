import { describe, expect, it } from 'vitest';
import type { Ability } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  type Action,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const MONSTROSITY: Ability = {
  kind: 'activated',
  cost: {
    mana: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
    tapSelf: false,
    sacrificeSelf: false,
  },
  effects: [{ kind: 'monstrosity', count: 3 }],
};

const WHEN_MONSTROUS: Ability = {
  kind: 'triggered',
  condition: 'selfBecomesMonstrous',
  effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
};

function activate(from: ReduceResult): ReduceResult {
  const action = legalActions(from.state).find(
    (option): option is Extract<Action, { type: 'activateAbility' }> => option.type === 'activateAbility',
  );
  if (action === undefined) throw new Error('no activation offered');
  let current = apply(from, action);
  for (let guard = 0; guard < 8 && current.state.stack.length > 0; guard += 1) {
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

const counters = (state: GameState, oid: string): number => {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) throw new Error(`missing ${oid}`);
  return counterCount(object.counters, 'plusOnePlusOne');
};

describe('monstrosity N', () => {
  const beast = creature('Probe Beast', 2, 2, { abilities: [MONSTROSITY, WHEN_MONSTROUS] });

  it('puts N +1/+1 counters on a creature that is not monstrous and makes it monstrous', () => {
    const start = scenario({
      battlefield: [
        { card: beast, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const oid = oidOf(start.state, 'Probe Beast');
    const after = activate(start);
    expect(counters(after.state, oid)).toBe(3);
    expect(lookupObject(after.state.objects, oid)?.monstrous).toBe(true);
  });

  it('does nothing the second time, because a monstrous creature cannot become monstrous again', () => {
    const start = scenario({
      battlefield: [
        { card: beast, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const oid = oidOf(start.state, 'Probe Beast');
    const second = activate(activate(start));
    expect(counters(second.state, oid)).toBe(3);
    expect(second.state.players[0].life).toBe(22);
  });

  it('triggers "when this creature becomes monstrous" once, after the counters are on it', () => {
    const start = scenario({
      battlefield: [
        { card: beast, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const after = activate(start);
    expect(after.state.players[0].life).toBe(22);
  });
});
