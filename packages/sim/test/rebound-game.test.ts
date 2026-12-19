/**
 * Rebound (CR 702.88) in seeded games and targeted bot scenarios with greedy bots.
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
  pendingDecision,
  playerOf,
  reduce,
  replaySession,
  scenario,
  serializeEvents,
  simpleAgent,
  stateFingerprint,
} from '@mtg/kernel';
import { decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { FOREST, MOUNTAIN, creature, instant } from './cards';

function staggershock() {
  return parseCard({
    ...instant(
      'Staggershock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
      { generic: 2, R: 1 },
      ['R'],
    ),
    rebound: true,
    printedKeywordReminders: ['rebound'],
  });
}

function preysVengeance() {
  return parseCard({
    ...instant(
      "Prey's Vengeance",
      [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'targetCreature' } }],
      { G: 1 },
      ['G'],
    ),
    rebound: true,
    printedKeywordReminders: ['rebound'],
  });
}

function deck(name: string): DeckList {
  return {
    name,
    cards: [
      ...Array.from({ length: 18 }, () => MOUNTAIN),
      ...Array.from({ length: 22 }, () => staggershock()),
    ],
  };
}

const SETUP = { seed: 'rebound/greedy-1', decks: [deck('A'), deck('B')] as const, maximumTurns: 30 };
const seats = () => [humanSeat('driven'), botSeat(simpleAgent('opponent'))] as const;

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (key, inner: unknown) => {
    if (key === 'bottom' && Array.isArray(inner)) return [...(inner as string[])].sort();
    return inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner;
  });
}

function greedyIndex(session: GameSession, taken: Action[]): number {
  const decision = session.pending;
  if (decision === null) throw new Error('nothing is pending');
  const action = decideGreedy(
    {
      state: observeState(session.state, decision.player, 'test/rebound-game.test.ts'),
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

describe('rebound with greedy bot', () => {
  const { session, taken } = play();

  it('casts Staggershock from hand and casts it free from exile on rebound in a seeded game', () => {
    const reboundCasts = taken.filter(
      (action) => action.type === 'castSpell' && action.castingCost === 'withoutMana',
    );
    expect(session.pending).toBeNull();
    expect(reboundCasts.length).toBeGreaterThan(0);
    expect(session.result?.winner).not.toBeNull();
  });

  it('replays the recorded choices into the identical game', () => {
    const replayed = replaySession(SETUP, seats(), session.choices);
    expect(replayed.choices).toEqual(session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    expect(replayed.result).toEqual(session.result);
  });

  it('declines an optional rebound pump spell when only an opponent creature is on the battlefield', () => {
    const bear = creature('Grizzly Bears', 2, 2);
    const lib = Array.from({ length: 10 }, () => FOREST);
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[preysVengeance()], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: bear, controller: 1 },
      ],
      libraries: [lib, lib],
    });
    const pumpOid = playerOf(start.state, 0).hand[0]!;
    const oppBearOid = start.state.battlefield.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === 'Grizzly Bears',
    )!;

    // Force-cast Prey's Vengeance from hand onto opponent's bear, then advance to controller's next upkeep.
    let state = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: pumpOid,
      targets: [{ kind: 'permanent', oid: oppBearOid }],
    }).state;
    for (let guard = 0; guard < 80; guard += 1) {
      const decision = pendingDecision(state);
      if (decision?.kind === 'freeCast') break;
      if (decision === null) throw new Error('game ended early');
      state = reduce(
        state,
        decision.kind === 'priority'
          ? { type: 'passPriority', player: decision.player }
          : decision.options[0]!,
      ).state;
    }
    const decision = pendingDecision(state);
    expect(decision?.kind).toBe('freeCast');
    const action = decideGreedy(
      {
        state: observeState(state, 0, 'test/rebound-game.test.ts'),
        player: 0,
        decision: decision!,
      },
      DEFAULT_GREEDY_CONFIG,
    );
    expect(action).toEqual({ type: 'declineFreeCast', player: 0, oid: pumpOid });
  });
});
