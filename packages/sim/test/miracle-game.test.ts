/**
 * Miracle (CR 702.94a) in whole seeded games between greedy bots.
 *
 * One seat is driven through the interactive session door, so every answer it
 * gives, including each reveal and each miracle cast, is recorded as a choice.
 * Replaying those choices from the seed must reproduce the game exactly.
 */
import { describe, expect, it } from 'vitest';
import { mana, parseCard } from '@mtg/dsl';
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
import { MOUNTAIN, sorcery } from './cards';

function bolt() {
  return parseCard({
    ...sorcery(
      'Miracle Bolt',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      { generic: 5, R: 2 },
      ['R'],
    ),
    miracle: mana({ R: 1 }),
  });
}

function deck(name: string): DeckList {
  return {
    name,
    cards: [...Array.from({ length: 16 }, () => MOUNTAIN), ...Array.from({ length: 24 }, () => bolt())],
  };
}

const SETUP = { seed: 'miracle/greedy-1', decks: [deck('A'), deck('B')] as const, maximumTurns: 30 };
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
      state: observeState(session.state, decision.player, 'test/miracle-game.test.ts'),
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

describe('miracle in a seeded greedy game', () => {
  const { session, taken } = play();

  it('reveals first-drawn miracle cards and casts some for the miracle cost', () => {
    const reveals = taken.filter((action) => action.type === 'answerMiracleReveal' && action.reveal);
    const miracleCasts = taken.filter(
      (action) => action.type === 'castSpell' && action.castingCost === 'miracle',
    );
    expect(session.pending).toBeNull();
    expect(reveals.length).toBeGreaterThan(0);
    expect(miracleCasts.length).toBeGreaterThan(0);
    expect(miracleCasts.length).toBeLessThanOrEqual(reveals.length);
  });

  it('replays the recorded choices into the identical game', () => {
    const replayed = replaySession(SETUP, seats(), session.choices);
    expect(replayed.choices).toEqual(session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    expect(replayed.result).toEqual(session.result);
  });
});
