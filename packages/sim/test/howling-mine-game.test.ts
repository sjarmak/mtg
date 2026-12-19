/**
 * Howling Mine in whole seeded games between greedy bots: each player's draw
 * step is followed by one additional draw per untapped Mine (CR 603.4's
 * intervening \"if\" holds while the artifact is untapped), whichever seat
 * controls the Mine.
 *
 * One seat is driven through the interactive session door, so every answer it
 * gives is recorded as a choice. Replaying those choices from the seed must
 * reproduce the game exactly.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Action, DeckList, GameSession } from '@mtg/kernel';
import {
  botSeat,
  choose,
  createSession,
  humanSeat,
  lookupObject,
  observeState,
  replaySession,
  serializeEvents,
  simpleAgent,
  stateFingerprint,
} from '@mtg/kernel';
import { decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { creature, MOUNTAIN } from './cards';

const MINE = parseCard({
  kind: 'artifact',
  id: 'tst-howling-mine',
  name: 'Howling Mine',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 900 },
  manaCost: { generic: 2 },
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfEachPlayersDrawStep',
      interveningIf: { kind: 'selfUntapped', sourceNoun: 'artifact' },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'triggeringPlayer' } }],
    },
  ],
} as never);

function deck(name: string): DeckList {
  return {
    name,
    cards: [
      ...Array.from({ length: 16 }, () => MOUNTAIN),
      ...Array.from({ length: 3 }, () => MINE),
      ...Array.from({ length: 21 }, () => creature('Test Bear', 2, 2, [], { generic: 1, R: 1 }, ['R'])),
    ],
  };
}

const SETUP = { seed: 'howling-mine/greedy-1', decks: [deck('A'), deck('B')] as const, maximumTurns: 30 };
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
      state: observeState(session.state, decision.player, 'test/howling-mine-game.test.ts'),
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

describe('Howling Mine in a seeded greedy game', () => {
  const { session } = play();

  it('draws one extra card in every draw step while a Mine is untapped', () => {
    const mines = new Set<string>();
    let windows = 0;
    let withMine = 0;
    let active: number | null = null;
    let drawn = 0;
    let expected = 0;
    const close = (): void => {
      if (active === null) return;
      expect(drawn).toBe(expected);
      windows += 1;
      if (expected > 1) withMine += 1;
      active = null;
    };
    for (const event of session.events) {
      if (
        event.type === 'permanentEntered' &&
        lookupObject(session.state.objects, event.oid)?.card.name === 'Howling Mine'
      )
        mines.add(String(event.oid));
      if (event.type === 'stepBegan') {
        close();
        if (event.step === 'draw' && event.turn > 1) {
          active = event.active;
          drawn = 0;
          // Nothing in either deck taps or removes a Mine, so each one entered is still untapped.
          expected = 1 + mines.size;
        }
      } else if (event.type === 'cardDrawn' && active === event.player) drawn += 1;
    }
    close();
    expect(session.pending).toBeNull();
    expect(windows).toBeGreaterThan(10);
    expect(withMine).toBeGreaterThan(0);
  });

  it('replays the recorded choices into the identical game', () => {
    const replayed = replaySession(SETUP, seats(), session.choices);
    expect(replayed.choices).toEqual(session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    expect(replayed.result).toEqual(session.result);
  });
});
