import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { GameState, ReduceResult } from '@mtg/kernel';
import {
  beginTrace,
  collectTriggers,
  emit,
  lookupObject,
  moveObject,
  pendingDecision,
  putTriggersOnStack,
  resolveTop,
  scenario,
  withState,
} from '@mtg/kernel';
import { ghostway } from '../../dsl/test/ghostway.test';
import { creature, PLAINS } from './cards';
import { apply, oidOf } from './helpers';

const GHOSTWAY = parseCard(ghostway());

function position(step: 'precombatMain' | 'end') {
  const sick = step === 'end';
  const start = scenario({
    active: 0,
    turn: 6,
    step,
    battlefield: [
      ...[1, 2, 3].map(() => ({ card: PLAINS, controller: 0 as const })),
      { card: creature('Alpha', 2, 2), controller: 0, tapped: true, summoningSick: sick },
      { card: creature('Beta', 3, 3), controller: 0, summoningSick: sick },
      { card: creature('Token Gamma', 1, 1), controller: 0, token: true, summoningSick: sick },
      { card: creature('Opposing Delta', 4, 4), controller: 1, summoningSick: sick },
    ],
    hands: [[GHOSTWAY], []],
  });
  return start;
}

function castGhostway(start: ReduceResult): ReduceResult {
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: start.state.players[0].hand[0] ?? '',
    targets: [null],
  });
  for (let guard = 0; guard < 8 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function fireEndStep(state: GameState, turn: number): GameState {
  const atEnd = withState(beginTrace(state), {
    ...state,
    turn: { ...state.turn, number: turn, step: 'end' },
  });
  let trace = putTriggersOnStack(
    emit(atEnd, { type: 'stepBegan', turn, step: 'end', active: state.turn.active }),
    collectTriggers(emit(atEnd, { type: 'stepBegan', turn, step: 'end', active: state.turn.active }), 0),
  );
  for (let guard = 0; guard < 12 && trace.state.stack.length > 0; guard += 1) trace = resolveTop(trace);
  return trace.state;
}

const zoneOf = (state: GameState, oid: string) => lookupObject(state.objects, oid)?.zone;

describe('Ghostway', () => {
  it('exiles each creature its controller controls and none of the opponent creatures', () => {
    const start = position('precombatMain');
    const after = castGhostway(start).state;
    for (const name of ['Alpha', 'Beta']) expect(zoneOf(after, oidOf(start.state, name))).toBe('exile');
    expect(oidOf(after, 'Opposing Delta')).toBeDefined();
    expect(after.battlefield).toHaveLength(4);
  });

  it('returns each exiled creature untapped, as a new object, at the next end step', () => {
    const start = position('precombatMain');
    const alpha = oidOf(start.state, 'Alpha');
    const beforeIncarnation = lookupObject(start.state.objects, alpha)?.incarnation ?? 0;
    const cast = castGhostway(start).state;
    expect(fireEndStep(cast, 6).battlefield).toContain(alpha);
    const back = fireEndStep(cast, 6);
    const returned = lookupObject(back.objects, alpha);
    expect(returned?.zone).toBe('battlefield');
    expect(returned?.tapped).toBe(false);
    expect(returned?.incarnation).toBe(beforeIncarnation + 2);
    expect(back.battlefield).toContain(oidOf(start.state, 'Beta'));
  });

  it('does not return a token', () => {
    const start = position('precombatMain');
    const token = oidOf(start.state, 'Token Gamma');
    const back = fireEndStep(castGhostway(start).state, 6);
    expect(back.battlefield).not.toContain(token);
  });

  it('does not return a creature that left exile before the end step', () => {
    const start = position('precombatMain');
    const beta = oidOf(start.state, 'Beta');
    const cast = castGhostway(start).state;
    const scooped = moveObject(beginTrace(cast), beta, 'graveyard').state;
    const back = fireEndStep(scooped, 6);
    expect(zoneOf(back, beta)).toBe('graveyard');
    expect(back.battlefield).toContain(oidOf(start.state, 'Alpha'));
  });

  it('waits for the following turn when cast during the end step', () => {
    const start = position('end');
    const alpha = oidOf(start.state, 'Alpha');
    const cast = castGhostway(start).state;
    expect(zoneOf(fireEndStep(cast, 6), alpha)).toBe('exile');
    expect(zoneOf(fireEndStep(cast, 7), alpha)).toBe('battlefield');
  });
});
