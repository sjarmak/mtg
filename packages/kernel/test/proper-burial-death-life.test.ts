/**
 * Proper Burial (ISD): "Whenever a creature you control dies, you gain life
 * equal to that creature's toughness."
 *
 * CR 700.4 makes "dies" a battlefield-to-graveyard move, CR 603.10a has the
 * trigger look back at the creature, and CR 608.2h reads its toughness as the
 * creature last had it on the battlefield, counters and all. Each amount below
 * is worked out from the printed text and those rules, not read from the code.
 */
import { describe, expect, it } from 'vitest';
import type { ReduceResult } from '@mtg/kernel';
import {
  beginTrace,
  moveObject,
  pendingDecision,
  placeCounters,
  scenario,
  settle,
  lookupObject,
} from '@mtg/kernel';
import { creature, enchantment } from './cards';
import { apply, oidOf } from './helpers';

const BURIAL = enchantment('Proper Burial', { generic: 3, W: 1 }, [
  {
    kind: 'triggered',
    condition: 'controlledCreatureDies',
    effects: [
      { kind: 'gainLife', amount: { kind: 'triggeringCreatureToughness' }, target: { kind: 'noTarget' } },
    ],
  },
]);
const BEAR = creature('Burial Bear', 2, 3);
const OX = creature('Burial Ox', 4, 4);
const ENEMY = creature('Enemy Boar', 3, 2);

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the stack did not empty');
}

function board() {
  return scenario({
    battlefield: [
      { card: BURIAL, controller: 0 },
      { card: BEAR, controller: 0 },
      { card: OX, controller: 0 },
      { card: ENEMY, controller: 1 },
    ],
  });
}

describe('Proper Burial', () => {
  it("gains life equal to the dying creature's toughness as it last existed, counters included", () => {
    const start = board();
    const bear = oidOf(start.state, BEAR.name);
    const grown = placeCounters(beginTrace(start.state), bear, 'plusOnePlusOne', 2);
    const moved = moveObject(grown, bear, 'graveyard');
    const done = resolveAll({ state: settle(moved).state, events: [] });

    // 3 printed + 2 counters = 5, not the 3 of the card in the graveyard.
    expect(done.state.players[0].life).toBe(start.state.players[0].life + 5);
    expect(done.state.players[1].life).toBe(start.state.players[1].life);
  });

  it('triggers once per creature when two die together, each for its own toughness', () => {
    const start = board();
    const both = moveObject(
      moveObject(beginTrace(start.state), oidOf(start.state, BEAR.name), 'graveyard'),
      oidOf(start.state, OX.name),
      'graveyard',
    );
    const done = resolveAll({ state: settle(both).state, events: [] });

    expect(done.state.players[0].life).toBe(start.state.players[0].life + 3 + 4);
  });

  it("does nothing when an opponent's creature dies", () => {
    const start = board();
    const moved = moveObject(beginTrace(start.state), oidOf(start.state, ENEMY.name), 'graveyard');
    const done = resolveAll({ state: settle(moved).state, events: [] });

    expect(done.state.stack).toEqual([]);
    expect(done.state.players[0].life).toBe(start.state.players[0].life);
    expect(done.state.players[1].life).toBe(start.state.players[1].life);
  });

  it('does nothing when the creature is exiled instead of dying', () => {
    const start = board();
    const moved = moveObject(beginTrace(start.state), oidOf(start.state, OX.name), 'exile');
    const done = resolveAll({ state: settle(moved).state, events: [] });

    expect(lookupObject(done.state.objects, oidOf(start.state, OX.name))?.zone).toBe('exile');
    expect(done.state.players[0].life).toBe(start.state.players[0].life);
  });

  it('counts a creature token that dies', () => {
    const start = scenario({
      battlefield: [
        { card: BURIAL, controller: 0 },
        { card: OX, controller: 0, token: true },
      ],
    });
    const moved = moveObject(beginTrace(start.state), oidOf(start.state, OX.name), 'graveyard');
    const done = resolveAll({ state: settle(moved).state, events: [] });

    expect(done.state.players[0].life).toBe(start.state.players[0].life + 4);
  });
});
