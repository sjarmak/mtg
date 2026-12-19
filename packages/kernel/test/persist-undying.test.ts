import { describe, expect, it } from 'vitest';
import type { KeywordAbility } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  counterCount,
  lookupObject,
  moveObject,
  pendingDecision,
  placeCounters,
  playerOf,
  reduce,
  scenario,
  settle,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const GAIN_TWO = {
  kind: 'triggered' as const,
  condition: 'selfEnters' as const,
  effects: [{ kind: 'gainLife' as const, amount: 2, target: { kind: 'noTarget' as const } }],
};

const fighter = (name: string, ...keywordAbilities: KeywordAbility[]) =>
  creature(name, 3, 3, { keywordAbilities, abilities: [GAIN_TWO] });

const PERSIST = fighter('Test Persister', { kind: 'persist' });
const UNDYING = fighter('Test Undyer', { kind: 'undying' });
const BOTH = fighter('Test Both', { kind: 'persist' }, { kind: 'undying' });

function counters(state: GameState, oid: ObjectId) {
  const object = lookupObject(state.objects, oid)!;
  return {
    plus: counterCount(object.counters, 'plusOnePlusOne'),
    minus: counterCount(object.counters, 'minusOneMinusOne'),
  };
}

function withCounter(state: GameState, oid: ObjectId, kind: 'plusOnePlusOne' | 'minusOneMinusOne') {
  return placeCounters(beginTrace(state), oid, kind, 1).state;
}

function die(state: GameState, oid: ObjectId) {
  return settle(moveObject(beginTrace(state), oid, 'graveyard'));
}

function resolveStack(state: GameState): GameState {
  let current = state;
  for (let guard = 0; current.stack.length > 0 && guard < 20; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') throw new Error(`unexpected decision ${String(decision?.kind)}`);
    current = reduce(current, { type: 'passPriority', player: decision.player }).state;
  }
  return current;
}

function board(card = PERSIST, extra: { token?: boolean } = {}) {
  const start = scenario({ battlefield: [{ card, controller: 0, ...extra }] }).state;
  return { start, oid: oidOf(start, card.name) };
}

describe('persist (CR 702.79a)', () => {
  it('returns a creature with no -1/-1 counter under its owner with one -1/-1 counter', () => {
    const { start, oid } = board(PERSIST);
    const dead = die(start, oid);
    expect(dead.state.stack).toHaveLength(1);
    const after = resolveStack(dead.state);
    const returned = lookupObject(after.objects, oid)!;
    expect(returned.zone).toBe('battlefield');
    expect(returned.controller).toBe(0);
    expect(counters(after, oid)).toEqual({ plus: 0, minus: 1 });
    expect(characteristicsOf(after, oid).power).toBe(2);
    expect(returned.summoningSick).toBe(true);
  });

  it('returns as a new object: its enters trigger fires again and the incarnation advances', () => {
    const { start, oid } = board(PERSIST);
    const before = lookupObject(start.objects, oid)!.incarnation ?? 0;
    const after = resolveStack(die(start, oid).state);
    expect(playerOf(after, 0).life - playerOf(start, 0).life).toBe(2);
    expect((lookupObject(after.objects, oid)!.incarnation ?? 0) > before).toBe(true);
  });

  it('does not trigger when the creature had a -1/-1 counter as it died', () => {
    const { start, oid } = board(PERSIST);
    const dead = die(withCounter(start, oid, 'minusOneMinusOne'), oid);
    expect(dead.state.stack).toHaveLength(0);
    expect(lookupObject(dead.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('still returns a creature that carried +1/+1 counters, since only -1/-1 counters matter', () => {
    const { start, oid } = board(PERSIST);
    const after = resolveStack(die(withCounter(start, oid, 'plusOnePlusOne'), oid).state);
    expect(lookupObject(after.objects, oid)?.zone).toBe('battlefield');
    expect(counters(after, oid)).toEqual({ plus: 0, minus: 1 });
  });

  it('works once: the returned creature dies for good', () => {
    const { start, oid } = board(PERSIST);
    const returned = resolveStack(die(start, oid).state);
    const dead = die(returned, oid);
    expect(dead.state.stack).toHaveLength(0);
    expect(lookupObject(dead.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('triggers for a token but the token cannot return', () => {
    const { start, oid } = board(PERSIST, { token: true });
    const dead = die(start, oid);
    expect(dead.state.stack).toHaveLength(1);
    const after = resolveStack(dead.state);
    expect(after.battlefield).toHaveLength(0);
  });

  it('does nothing when the creature is exiled instead of dying', () => {
    const { start, oid } = board(PERSIST);
    const exiled = settle(moveObject(beginTrace(start), oid, 'exile'));
    expect(exiled.state.stack).toHaveLength(0);
  });
});

describe('undying (CR 702.93a)', () => {
  it('returns a creature with no +1/+1 counter with one +1/+1 counter', () => {
    const { start, oid } = board(UNDYING);
    const after = resolveStack(die(start, oid).state);
    expect(lookupObject(after.objects, oid)?.zone).toBe('battlefield');
    expect(counters(after, oid)).toEqual({ plus: 1, minus: 0 });
    expect(characteristicsOf(after, oid).power).toBe(4);
  });

  it('does not trigger when the creature had a +1/+1 counter as it died', () => {
    const { start, oid } = board(UNDYING);
    const dead = die(withCounter(start, oid, 'plusOnePlusOne'), oid);
    expect(dead.state.stack).toHaveLength(0);
    expect(lookupObject(dead.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('returns a creature that carried a -1/-1 counter', () => {
    const { start, oid } = board(UNDYING);
    const after = resolveStack(die(withCounter(start, oid, 'minusOneMinusOne'), oid).state);
    expect(lookupObject(after.objects, oid)?.zone).toBe('battlefield');
    expect(counters(after, oid)).toEqual({ plus: 1, minus: 0 });
  });

  it('works once: the returned creature dies for good', () => {
    const { start, oid } = board(UNDYING);
    const dead = die(resolveStack(die(start, oid).state), oid);
    expect(dead.state.stack).toHaveLength(0);
    expect(lookupObject(dead.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('triggers for a token but the token cannot return', () => {
    const { start, oid } = board(UNDYING, { token: true });
    const dead = die(start, oid);
    expect(dead.state.stack).toHaveLength(1);
    expect(resolveStack(dead.state).battlefield).toHaveLength(0);
  });
});

describe('persist and undying together', () => {
  it('queue two triggers but the second finds a new object and does nothing', () => {
    const { start, oid } = board(BOTH);
    const dead = die(start, oid);
    expect(dead.state.stack).toHaveLength(2);
    const after = resolveStack(dead.state);
    expect(after.battlefield.filter((id) => id === oid)).toHaveLength(1);
    const { plus, minus } = counters(after, oid);
    expect(plus + minus).toBe(1);
    expect(playerOf(after, 0).life - playerOf(start, 0).life).toBe(2);
  });
});
