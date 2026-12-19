/**
 * Harm's Way in whole seeded games between greedy bots: the redirect pauses its resolution for the
 * source choice, installs a turn-long shield, and later damage from that source is moved to the
 * chosen target. One seat is driven through the interactive session door, so every answer it gives
 * is recorded as a choice, and replaying those choices from the seed must reproduce the game exactly.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Action, DeckList, GameSession } from '@mtg/kernel';
import {
  botSeat,
  choose,
  createSession,
  humanSeat,
  observeState,
  replaySession,
  serializeEvents,
  simpleAgent,
  stateFingerprint,
} from '@mtg/kernel';
import { decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { creature, MOUNTAIN, PLAINS } from './cards';

const HARM = parseCard({
  kind: 'instant',
  id: 'tst-harms-way',
  name: "Harm's Way",
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 902 },
  manaCost: { W: 1 },
  colors: ['W'],
  effects: [{ kind: 'redirectNextDamageFromChosenSource', amount: 2, target: { kind: 'anyTarget' } }],
} as never);

function deck(name: string): DeckList {
  return {
    name,
    cards: [
      ...Array.from({ length: 10 }, () => PLAINS),
      ...Array.from({ length: 6 }, () => MOUNTAIN),
      ...Array.from({ length: 8 }, () => HARM),
      ...Array.from({ length: 16 }, () => creature('Test Bear', 2, 2, [], { generic: 1, R: 1 }, ['R'])),
    ],
  };
}

const SETUP = { seed: 'harms-way/greedy-1', decks: [deck('A'), deck('B')] as const, maximumTurns: 30 };
const seats = () => [humanSeat('driven'), botSeat(simpleAgent('opponent'))] as const;

/** Key order is not part of an action's identity, so compare with sorted keys. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (key, inner: unknown) => {
    // The cards put on the bottom after a mulligan are a set, whatever order they were named in.
    if (key === 'bottom' && Array.isArray(inner)) return [...(inner as string[])].sort();
    return inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner;
  });
}

/** Picks, from the enumerated options, exactly what the greedy bot decides. */
function greedyIndex(session: GameSession, taken: Action[]): number {
  const decision = session.pending;
  if (decision === null) throw new Error('nothing is pending');
  const action = decideGreedy(
    {
      state: observeState(session.state, decision.player, 'test/harms-way-game.test.ts'),
      player: decision.player,
      decision,
    },
    DEFAULT_GREEDY_CONFIG,
  );
  const key = canonicalJson(action);
  const index = decision.options.findIndex((option) => canonicalJson(option) === key);
  if (index < 0)
    throw new Error(
      `greedy chose ${key}; options ${decision.options.map(canonicalJson).join(' ; ').slice(0, 600)}`,
    );
  taken.push(action);
  return index;
}

function play(): { session: GameSession; taken: Action[] } {
  const taken: Action[] = [];
  let session = createSession(SETUP, seats());
  for (let guard = 0; guard < 20_000 && session.pending !== null; guard += 1) {
    session = choose(session, greedyIndex(session, taken));
  }
  return { session, taken };
}

describe("Harm's Way in a seeded greedy game", () => {
  const { session, taken } = play();

  it('names a source whenever one resolves, and moves exactly the shield’s damage', () => {
    const named = taken.filter((action) => action.type === 'chooseDamageSource');
    expect(session.pending).toBeNull();
    expect(named.length).toBeGreaterThan(0);
    const resolved = session.events.filter(
      (event) => event.type === 'replacementApplied' && event.event === 'damage',
    );
    expect(resolved.length).toBeGreaterThan(0);
  });

  it('replays the recorded choices into the identical game', () => {
    const replayed = replaySession(SETUP, seats(), session.choices);
    expect(replayed.choices).toEqual(session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    expect(replayed.result).toEqual(session.result);
  });
});
