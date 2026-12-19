import { beginTrace, legalActions, lookupObject, moveObject, reduce, scenario } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature } from './cards';
import { oidOf } from './helpers';

const SOURCE = artifact('Test Choice Relic', { generic: 1 }, [
  {
    kind: 'activated',
    cost: { mana: {}, tapSelf: true },
    effects: [{ kind: 'tapOrUntapPermanent', target: { kind: 'targetCreature' } }],
  },
]);
const TARGET = creature('Test Watcher', 1, 2);

function activated(tapped: boolean) {
  const start = scenario({
    battlefield: [
      { card: SOURCE, controller: 0 },
      { card: TARGET, controller: 1, tapped },
    ],
  }).state;
  const source = oidOf(start, SOURCE.name);
  const target = oidOf(start, TARGET.name);
  const action = legalActions(start).find((move) => move.type === 'activateAbility' && move.oid === source);
  if (action === undefined) throw new Error('missing activation');
  const { state } = reduce(start, action);
  expect(lookupObject(state.objects, source)?.tapped).toBe(true);
  expect(lookupObject(state.objects, target)?.tapped).toBe(tapped);
  expect(state.pendingTapOrUntap).toBeUndefined();
  expect(state.stack).toHaveLength(1);
  return { state, target };
}

function passBoth(state: ReturnType<typeof activated>['state']) {
  const passed = reduce(state, { type: 'passPriority', player: 0 });
  return reduce(passed.state, { type: 'passPriority', player: 1 }).state;
}

describe('an activated tap-or-untap decision', () => {
  it.each([
    [false, 'tap', true],
    [true, 'untap', false],
    [true, 'decline', true],
    [true, 'tap', true],
    [false, 'untap', false],
  ] as const)('from tapped=%s, choosing %s leaves tapped=%s', (tapped, choice, expected) => {
    const { state, target } = activated(tapped);
    const waiting = passBoth(state);
    expect(waiting.turn.priority).toBeNull();
    expect(legalActions(waiting).filter((move) => move.type !== 'concede')).toEqual(
      ['tap', 'untap', 'decline'].map((option) => ({ type: 'chooseTapOrUntap', player: 0, choice: option })),
    );
    const { state: resolved } = reduce(waiting, { type: 'chooseTapOrUntap', player: 0, choice });
    expect(lookupObject(resolved.objects, target)?.tapped).toBe(expected);
    expect(resolved.turn.priority).toBe(0);
    expect(resolved.stack).toEqual([]);
  });

  it.each([false, true])('does not prompt after the target leaves, even if it returns (%s)', (returns) => {
    const { state, target } = activated(false);
    const removed = moveObject(beginTrace(state), target, 'graveyard');
    const amended = returns ? moveObject(removed, target, 'battlefield') : removed;
    const resolved = passBoth(amended.state);
    expect(resolved.pendingTapOrUntap).toBeUndefined();
    expect(resolved.stack).toEqual([]);
    expect(resolved.turn.priority).toBe(0);
  });
});
