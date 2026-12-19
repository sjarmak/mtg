import { expect, it } from 'vitest';
import { exampleCard } from '@mtg/dsl';
import {
  applyKernelReplayChoice,
  choose,
  createSession,
  humanSeat,
  pendingDecision,
  recordKernelReplay,
  recordKernelReplayChoice,
  replayKernelRecord,
  scenario,
  serializeEvents,
  stateFingerprint,
  undoTo,
} from '@mtg/kernel';
import { MOUNTAIN, PLAINS, creature, lands } from './cards';

const setup = {
  seed: 'portable-replay',
  decks: [
    { name: 'first', cards: [...lands(MOUNTAIN, 20), PLAINS] },
    { name: 'second', cards: lands(PLAINS, 21) },
  ] as const,
};
const seats = [humanSeat('first'), humanSeat('second')] as const;
const rulesSha256 = '1'.repeat(64);

function firstMain() {
  let session = createSession(setup, seats);
  for (let step = 0; step < 20; step += 1) {
    if (session.pending?.options.some((action) => action.type === 'playLand')) return session;
    session = choose(session, 0);
  }
  throw new Error('expected a land drop');
}

it('uses the action when a reordered decision invalidates the index hint', () => {
  const session = firstMain();
  const pending = session.pending;
  if (pending?.kind !== 'priority') throw new Error('expected priority for a land drop');
  const index = pending.options.findIndex((action) => action.type === 'playLand');
  const witness = recordKernelReplayChoice(session, index);
  const expected = choose(session, index);
  for (let shift = 1; shift < pending.options.length; shift += 1) {
    const options = [...pending.options.slice(shift), ...pending.options.slice(0, shift)];
    const reordered = { ...session, pending: { ...pending, options } };
    const replayed = applyKernelReplayChoice(reordered, witness);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(expected.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(expected.events));
  }
});

it('refuses a cast whose recorded target is stale even when the decision digest matches', () => {
  const { state, events } = scenario({
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: creature('Quillback Sentinel', 2, 2), controller: 1 },
    ],
    hands: [[exampleCard('slc-lightning-lash')], []],
  });
  const pending = pendingDecision(state)!;
  const session = { ...createSession(setup, seats), state, events, pending };
  const index = pending.options.findIndex(
    (action) => action.type === 'castSpell' && action.targets.some((target) => target?.kind === 'permanent'),
  );
  const witness = recordKernelReplayChoice(session, index);
  const stale = {
    ...witness,
    action: witness.action.replace(/"kind":"permanent","oid":"[^"]+"/, '"kind":"permanent","oid":"stale"'),
  };
  expect(stale.action).not.toBe(witness.action);
  expect(() => applyKernelReplayChoice(session, stale)).toThrow(/decision 1:.*illegal target/);
});

it('replays an undo prefix and names the first divergent decision or setup binding', () => {
  const before = firstMain();
  const chosen = choose(
    before,
    before.pending!.options.findIndex((action) => action.type === 'playLand'),
  );
  const prefix = undoTo(setup, chosen, before.choices.length);
  const { choices } = prefix;
  const record = recordKernelReplay(
    setup,
    rulesSha256,
    choices.map((choice, index) => {
      let session = createSession(setup, seats);
      for (const earlier of choices.slice(0, index)) session = choose(session, earlier);
      return recordKernelReplayChoice(session, choice);
    }),
  );
  expect(serializeEvents(replayKernelRecord(setup, rulesSha256, record).events)).toBe(
    serializeEvents(prefix.events),
  );
  const bad = {
    ...record,
    choices: record.choices.map((entry, index) =>
      index < 1 ? entry : { ...entry, decisionSha256: '0'.repeat(64) },
    ),
  };
  expect(() => replayKernelRecord(setup, rulesSha256, bad)).toThrow(/decision 2.*digest/);
  expect(() => replayKernelRecord(setup, '2'.repeat(64), record)).toThrow(/rulesSha256/);
  const changedOrder = {
    ...setup,
    decks: [{ ...setup.decks[0], cards: [...setup.decks[0].cards].reverse() }, setup.decks[1]] as const,
  };
  expect(() => replayKernelRecord(changedOrder, rulesSha256, record)).toThrow(/orderedDecksSha256/);
});
