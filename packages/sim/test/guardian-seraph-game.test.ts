/**
 * Guardian Seraph in whole seeded games between greedy bots: every damage event an opponent's source
 * would deal to the Seraph's controller loses 1 (CR 615), each event separately and never to a
 * creature. The prevention is a live static rebuilt for each event, so it shows up as one
 * `damagePrevented` of exactly 1 per event, however many Seraphs have been played.
 *
 * One seat is driven through the interactive session door, so every answer it gives is recorded as a
 * choice. Replaying those choices from the seed must reproduce the game exactly.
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
import { creature, MOUNTAIN } from './cards';

const SERAPH = parseCard({
  kind: 'creature',
  id: 'tst-guardian-seraph',
  name: 'Guardian Seraph',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  keywords: ['flying'],
  power: 2,
  toughness: 4,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      modification: { kind: 'preventDamageToYouFromOpponentSources', amount: 1 },
    },
  ],
} as never);

function deck(name: string): DeckList {
  return {
    name,
    cards: [
      ...Array.from({ length: 16 }, () => MOUNTAIN),
      ...Array.from({ length: 6 }, () => SERAPH),
      ...Array.from({ length: 18 }, () => creature('Test Bear', 2, 2, [], { generic: 1, R: 1 }, ['R'])),
    ],
  };
}

const SETUP = { seed: 'guardian-seraph/greedy-1', decks: [deck('A'), deck('B')] as const, maximumTurns: 30 };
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
      state: observeState(session.state, decision.player, 'test/guardian-seraph-game.test.ts'),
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

describe('Guardian Seraph in a seeded greedy game', () => {
  const { session } = play();

  it('prevents exactly 1 per damage event, only to players', () => {
    const prevented = session.events.filter((event) => event.type === 'damagePrevented');
    expect(session.pending).toBeNull();
    expect(prevented.length).toBeGreaterThan(0);
    for (const event of prevented) {
      expect(event.amount).toBe(1);
      expect(event.target.kind).toBe('player');
    }
  });

  it('replays the recorded choices into the identical game', () => {
    const replayed = replaySession(SETUP, seats(), session.choices);
    expect(replayed.choices).toEqual(session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    expect(replayed.result).toEqual(session.result);
  });
});
