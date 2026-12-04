/**
 * The strong bot (`strong-bot.ts`): every answer it gives is legal in the real
 * position, a game against greedy plays to the end, the same deal replays the
 * same game (undo and reload depend on it), and its guess at the hidden cards
 * draws only on what the seat may know.
 *
 * Its strength is not asserted here. That is a head-to-head over hundreds of
 * paired games, recorded in the stronger-bots design record, and a suite case
 * small enough to run here would measure noise.
 */
import { describe, expect, it } from 'vitest';
import type { GameSetup, GameState, PlayerAgent } from '@mtg/kernel';
import {
  agentView,
  createGame,
  lookupObject,
  observeState,
  pendingDecision,
  reduce,
  settleAgentAction,
  stateFingerprint,
  validateAction,
} from '@mtg/kernel';
import { FIXTURE_DECK_RW, FIXTURE_DECK_UB, greedyBot, guessHiddenCards, strongBot } from '@mtg/sim';

// Six turns: enough for attacks, blocks and spells to be searched, and short
// enough for two searched games to fit well inside a unit budget.
const SETUP: GameSetup = {
  seed: 'strong-bot/v0',
  decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
  startingPlayer: 0,
  maximumTurns: 6,
};
const KNOWLEDGE = { ownDeck: FIXTURE_DECK_RW.cards, opponentPool: FIXTURE_DECK_UB.cards };

/** Plays to the end, or to `untilTurn`, checking every answer against the real state. */
function play(
  agents: readonly [PlayerAgent, PlayerAgent],
  untilTurn = Infinity,
): {
  readonly state: GameState;
  readonly illegal: readonly string[];
} {
  let state = createGame(SETUP).state;
  const illegal: string[] = [];
  for (let n = 0; state.result === null && state.turn.number < untilTurn; n += 1) {
    if (n > 20_000) throw new Error('the game did not end');
    const decision = pendingDecision(state);
    if (decision === null) throw new Error('no decision in an unfinished game');
    const at = state;
    const action = agents[decision.player].decide(
      agentView(at, decision.player, decision, `t:${String(n)}`, (candidate) =>
        settleAgentAction(at, candidate),
      ),
    );
    const refused = validateAction(state, action);
    if (refused !== null) illegal.push(`${action.type}: ${refused}`);
    state = reduce(state, action).state;
  }
  return { state, illegal };
}

describe('strong bot', { timeout: 120_000 }, () => {
  it('plays a capped game against greedy to its end with only legal answers, and replays it exactly', () => {
    const first = play([strongBot('strong', KNOWLEDGE), greedyBot('greedy')]);
    expect(first.illegal).toEqual([]);
    expect(first.state.result).not.toBeNull();
    const again = play([strongBot('strong', KNOWLEDGE), greedyBot('greedy')]);
    expect(stateFingerprint(again.state)).toBe(stateFingerprint(first.state));
  });

  it("guesses the opponent's hidden cards from its pool and keeps every zone its size", () => {
    const real = play([greedyBot('a'), greedyBot('b')], 3).state;
    const observation = observeState(real, 0, 'test') as unknown as GameState;
    const guess = guessHiddenCards(observation, 0, KNOWLEDGE, 'seed');
    const pool = new Set(FIXTURE_DECK_UB.cards.map((card) => card.id));
    const own = new Set(FIXTURE_DECK_RW.cards.map((card) => card.id));
    for (const seat of [0, 1] as const) {
      expect(guess.players[seat].hand).toHaveLength(real.players[seat].hand.length);
      expect(guess.players[seat].library).toHaveLength(real.players[seat].library.length);
    }
    const hidden = [...guess.players[1].hand, ...guess.players[1].library];
    expect(hidden.length).toBeGreaterThan(0);
    for (const oid of hidden) {
      const object = lookupObject(guess.objects, oid);
      expect(object).toBeDefined();
      expect(pool.has(object?.card.id ?? '')).toBe(true);
    }
    for (const oid of guess.players[0].library) {
      expect(own.has(lookupObject(guess.objects, oid)?.card.id ?? '')).toBe(true);
    }
    // A guess is a position the kernel can play on.
    expect(pendingDecision(guess)).not.toBeNull();
  });
});
