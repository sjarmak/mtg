import { describe, expect, it } from 'vitest';
import type { Card, Color, ManaCost } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { MatchRun, MatchSpec } from '@mtg/sim';
import { aggregateOutcomes, GameBudgetExceededError, runMatchSerial } from '@mtg/sim';
import type { BlindMatchGameRow, HistoricalReferenceDeck } from '../src/blind-metagame-discovery';
import { compareAgainstHistoricalDecks, discoverBlindMetagame } from '../src/blind-metagame-discovery';

function manaCostOf(colors: readonly Color[], generic: number): ManaCost {
  return {
    generic,
    W: colors.includes('W') ? 1 : 0,
    U: colors.includes('U') ? 1 : 0,
    B: colors.includes('B') ? 1 : 0,
    R: colors.includes('R') ? 1 : 0,
    G: colors.includes('G') ? 1 : 0,
    hasX: false,
  };
}

function makeCreature(
  id: string,
  name: string,
  colors: readonly Color[],
  generic: number,
  power: number,
  toughness: number,
): Card {
  return parseCard({
    id,
    name,
    set: { code: 'TST', collectorNumber: 1 },
    rarity: 'common',
    kind: 'creature',
    colors,
    manaCost: manaCostOf(colors, generic),
    power,
    toughness,
    supertypes: [],
    subtypes: ['Soldier'],
    keywords: [],
    effects: [],
    abilities: [],
  } as never);
}

function makeRemoval(id: string, name: string, color: Color, generic: number): Card {
  return parseCard({
    id,
    name,
    set: { code: 'TST', collectorNumber: 2 },
    rarity: 'common',
    kind: 'instant',
    colors: [color],
    manaCost: manaCostOf([color], generic),
    supertypes: [],
    subtypes: [],
    effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    abilities: [],
  } as never);
}

function buildFairnessPool(): readonly Card[] {
  const cards: Card[] = [];
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
    const low = color.toLowerCase();
    for (let i = 1; i <= 9; i += 1) {
      cards.push(
        makeCreature(
          `fair-${low}-${String(i)}`,
          `fair-unit-${low}-${String(i)}`,
          [color],
          i % 4,
          2 + (i % 3),
          2 + (i % 2),
        ),
      );
    }
    cards.push(makeRemoval(`fair-kill-${low}`, `fair-kill-${low}`, color, 2));
  }
  return cards;
}

function assertEverySeedPairBalanced(rows: readonly BlindMatchGameRow[]): void {
  const byPair = new Map<string, BlindMatchGameRow[]>();
  for (const row of rows) {
    const list = byPair.get(row.seedPairId);
    if (list === undefined) byPair.set(row.seedPairId, [row]);
    else list.push(row);
  }
  expect(byPair.size).toBeGreaterThan(0);

  for (const [seedPairId, pairRows] of byPair) {
    expect(pairRows, `seedPairId ${seedPairId} must have 2 games`).toHaveLength(2);
    const g0 = pairRows.find((r) => r.gameIndex === 0);
    const g1 = pairRows.find((r) => r.gameIndex === 1);
    expect(g0).toBeDefined();
    expect(g1).toBeDefined();

    // Fixed seat assignment within the pair, alternating starting seat & play/draw decks.
    expect(g0!.seat0DeckId).toBe(g1!.seat0DeckId);
    expect(g0!.seat1DeckId).toBe(g1!.seat1DeckId);
    expect(g0!.startingSeat).toBe(0);
    expect(g1!.startingSeat).toBe(1);
    expect(g0!.onPlayDeckId).toBe(g0!.seat0DeckId);
    expect(g0!.onDrawDeckId).toBe(g0!.seat1DeckId);
    expect(g1!.onPlayDeckId).toBe(g1!.seat1DeckId);
    expect(g1!.onDrawDeckId).toBe(g1!.seat0DeckId);
  }
}

function makeFakeOutcome(
  spec: MatchSpec,
  index: number,
  winner: 0 | 1 | null,
  reason: 'lifeZero' | 'turnLimit' | 'boardCap',
  turns: number,
): MatchRun['outcomes'][number] {
  const startingPlayer: 0 | 1 = spec.alternatePlayFirst === false ? 0 : index % 2 === 0 ? 0 : 1;
  return {
    index,
    seed: `${spec.runSeed}/game/${String(index)}`,
    startingPlayer,
    winner,
    reason,
    turns,
    decisions: turns * 4,
    log: null,
    events: null,
    triggerCensus: null,
    activationCensus: null,
  };
}

function makeFakeMatchRun(spec: MatchSpec, outcomes: MatchRun['outcomes']): MatchRun {
  return {
    aggregate: aggregateOutcomes(spec.runSeed, outcomes),
    outcomes,
    logs: [],
    elapsedMillis: 1,
    gamesPerSecond: 1000,
  };
}

describe('blind-metagame-discovery fairness and outcome tracking', () => {
  it(
    'runs balanced play/draw seed pairs in both round-robin and blind-vs-historical loops',
    { timeout: 30_000 },
    () => {
      const pool = buildFairnessPool();
      const observedRoundRobinPairs: {
        startingPlayers: number[];
        deck0: string;
        deck1: string;
      }[] = [];

      const blind = discoverBlindMetagame({
        cards: pool,
        seed: 'fairness-rr-v1',
        config: {
          populationSize: 3,
          generations: 2,
          gamesPerMatchup: 1,
          maximumTurns: 12,
          frozenTopK: 2,
          matchRunner: (spec) => {
            const run = runMatchSerial(spec);
            observedRoundRobinPairs.push({
              startingPlayers: run.outcomes.map((o) => o.startingPlayer),
              deck0: spec.decks[0].name,
              deck1: spec.decks[1].name,
            });
            return run;
          },
        },
      });

      // Even with gamesPerMatchup: 1, every matchup executes a 2-game balanced seed pair.
      expect(observedRoundRobinPairs.length).toBe(6);
      for (const pair of observedRoundRobinPairs) {
        expect(pair.startingPlayers).toEqual([0, 1]);
      }
      assertEverySeedPairBalanced(blind.gameRows);
      for (const gen of blind.generationSummaries) {
        assertEverySeedPairBalanced(gen.gameRows);
        expect(gen.gamesPlayed).toBe(gen.gameRows.length);
      }

      const historical: HistoricalReferenceDeck[] = [
        {
          id: 'hist-ref-1',
          name: 'fair-ref-1',
          archetype: 'fair-archetype-1',
          colors: ['W', 'U'],
          cards: blind.frozenDecks[0]!.deck.cards,
        },
        {
          id: 'hist-ref-2',
          name: 'fair-ref-2',
          archetype: 'fair-archetype-2',
          colors: ['B', 'R'],
          cards: blind.frozenDecks[1]!.deck.cards,
        },
      ];

      const observedHeadToHeadLogs: { startingPlayer: number; onPlayFlag: number }[] = [];
      const postHoc = compareAgainstHistoricalDecks(blind, historical, {
        seed: 'fairness-h2h-v1',
        gamesPerMatchup: 4,
        maxHistoricalOpponents: 2,
        matchRunner: (spec) => {
          const run = runMatchSerial(spec);
          for (let i = 0; i < run.outcomes.length; i += 1) {
            observedHeadToHeadLogs.push({
              startingPlayer: run.outcomes[i]!.startingPlayer,
              onPlayFlag: run.logs[i]!.metadata.on_play,
            });
          }
          return run;
        },
      });

      // 2 blind decks * 2 historical opponents * 2 seed pairs (4 games) = 16 games.
      expect(postHoc.gameRows).toHaveLength(16);
      assertEverySeedPairBalanced(postHoc.gameRows);
      for (const matchup of postHoc.headToHeadMatchups) {
        expect(matchup.games).toBe(4);
        assertEverySeedPairBalanced(matchup.gameRows);
      }
      // Verify actual logs confirm Seat 0 started game 0 (on_play=1) and Seat 1 started game 1 (on_play=0).
      for (let i = 0; i < observedHeadToHeadLogs.length; i += 2) {
        expect(observedHeadToHeadLogs[i]).toEqual({ startingPlayer: 0, onPlayFlag: 1 });
        expect(observedHeadToHeadLogs[i + 1]).toEqual({ startingPlayer: 1, onPlayFlag: 0 });
      }
    },
  );

  it('tallies draws, turn-caps, timeouts, crashes, and unsupported failures separately in both loops', () => {
    const pool = buildFairnessPool();
    let rrCall = 0;
    const rrRunner = (spec: MatchSpec): MatchRun => {
      if (spec.games === 1) {
        // Deterministic recovery of game 0 when game 1 blew its budget.
        return makeFakeMatchRun(spec, [makeFakeOutcome(spec, 0, 0, 'lifeZero', 7)]);
      }
      rrCall += 1;
      if (rrCall === 1) {
        return makeFakeMatchRun(spec, [
          makeFakeOutcome(spec, 0, 0, 'lifeZero', 8),
          makeFakeOutcome(spec, 1, null, 'turnLimit', 16),
        ]);
      }
      if (rrCall === 2) {
        return makeFakeMatchRun(spec, [
          makeFakeOutcome(spec, 0, null, 'boardCap', 11),
          makeFakeOutcome(spec, 1, 1, 'lifeZero', 9),
        ]);
      }
      if (rrCall === 3) {
        throw new GameBudgetExceededError('time', `${spec.runSeed}/game/1`, 14, 5000, 30001);
      }
      if (rrCall === 4) {
        throw new Error('simulated kernel crash');
      }
      if (rrCall === 5) {
        throw new Error('Unsupported triggered ability in test');
      }
      return makeFakeMatchRun(spec, [
        makeFakeOutcome(spec, 0, 0, 'lifeZero', 6),
        makeFakeOutcome(spec, 1, 1, 'lifeZero', 7),
      ]);
    };

    const blind = discoverBlindMetagame({
      cards: pool,
      seed: 'fairness-buckets-rr',
      config: {
        populationSize: 4,
        generations: 1,
        gamesPerMatchup: 2,
        frozenTopK: 4,
        matchRunner: rrRunner,
      },
    });

    // 4 decks => 6 matchups.
    // Call 1: 1 win, 1 turn-cap
    // Call 2: 1 draw, 1 win
    // Call 3: game 0 recovered as win, game 1 timeout
    // Call 4: 1 crash
    // Call 5: 1 unsupported
    // Call 6: 2 wins
    expect(blind.outcomeCounts).toEqual({
      gamesAttempted: 10,
      decided: 5,
      draws: 1,
      turnCaps: 1,
      timeouts: 1,
      crashes: 1,
      unsupported: 1,
    });
    expect(blind.gameRows.filter((r) => r.outcomeKind === 'turn-cap')).toHaveLength(1);
    expect(blind.gameRows.filter((r) => r.outcomeKind === 'draw')).toHaveLength(1);
    expect(blind.gameRows.filter((r) => r.outcomeKind === 'timeout')).toHaveLength(1);
    expect(blind.gameRows.filter((r) => r.outcomeKind === 'crash')[0]?.error).toContain(
      'simulated kernel crash',
    );
    expect(blind.gameRows.filter((r) => r.outcomeKind === 'unsupported')[0]?.error).toContain(
      'Unsupported triggered ability',
    );

    const totalDeckTurnCaps = blind.frozenDecks.reduce((s, d) => s + d.selfPlayTurnCaps, 0);
    const totalDeckDraws = blind.frozenDecks.reduce((s, d) => s + d.selfPlayDraws, 0);
    const totalDeckTimeouts = blind.frozenDecks.reduce((s, d) => s + d.selfPlayTimeouts, 0);
    const totalDeckCrashes = blind.frozenDecks.reduce((s, d) => s + d.selfPlayCrashes, 0);
    const totalDeckUnsupported = blind.frozenDecks.reduce((s, d) => s + d.selfPlayUnsupported, 0);
    // Each matchup has 2 decks, so per-deck tallies sum to 2x global matchup counts.
    expect(totalDeckDraws).toBe(2);
    expect(totalDeckTurnCaps).toBe(2);
    expect(totalDeckTimeouts).toBe(2);
    expect(totalDeckCrashes).toBe(2);
    expect(totalDeckUnsupported).toBe(2);

    const historical: HistoricalReferenceDeck[] = [
      {
        id: 'hist-bucket-1',
        name: 'hist-bucket-1',
        archetype: 'bucket-arch-1',
        colors: ['W', 'U'],
        cards: blind.frozenDecks[0]!.deck.cards,
      },
    ];

    let h2hCall = 0;
    const h2hRunner = (spec: MatchSpec): MatchRun => {
      if (spec.games === 1) {
        return makeFakeMatchRun(spec, [makeFakeOutcome(spec, 0, 1, 'lifeZero', 10)]);
      }
      h2hCall += 1;
      if (h2hCall === 1) {
        return makeFakeMatchRun(spec, [
          makeFakeOutcome(spec, 0, 0, 'lifeZero', 8),
          makeFakeOutcome(spec, 1, null, 'turnLimit', 28),
        ]);
      }
      if (h2hCall === 2) {
        return makeFakeMatchRun(spec, [
          makeFakeOutcome(spec, 0, null, 'boardCap', 12),
          makeFakeOutcome(spec, 1, 1, 'lifeZero', 9),
        ]);
      }
      if (h2hCall === 3) {
        throw new GameBudgetExceededError('time', `${spec.runSeed}/game/1`, 19, 20000, 30005);
      }
      if (h2hCall === 4) {
        throw new Error('h2h simulated crash');
      }
      if (h2hCall === 5) {
        throw new Error('unsupported effect in h2h');
      }
      return makeFakeMatchRun(spec, [
        makeFakeOutcome(spec, 0, 0, 'lifeZero', 7),
        makeFakeOutcome(spec, 1, 1, 'lifeZero', 8),
      ]);
    };

    const postHoc = compareAgainstHistoricalDecks(blind, historical, {
      seed: 'fairness-buckets-h2h',
      gamesPerMatchup: 12, // 6 seed pairs across the 1st blind deck
      maxHistoricalOpponents: 1,
      matchRunner: h2hRunner,
    });

    // compareAgainstHistoricalDecks slices top 3 blind decks -> 3 matchups * 6 pairs = 18 pairs.
    expect(postHoc.outcomeCounts.draws).toBe(1);
    expect(postHoc.outcomeCounts.turnCaps).toBe(1);
    expect(postHoc.outcomeCounts.timeouts).toBe(1);
    expect(postHoc.outcomeCounts.crashes).toBe(1);
    expect(postHoc.outcomeCounts.unsupported).toBe(1);
    // First matchup (6 pairs): 1 blind win + 1 turn-cap + 1 draw + 1 hist win + (1 hist win + 1 timeout) + 1 crash + 1 unsupported + (1 blind win + 1 hist win) = 9 rows
    const firstMatchup = postHoc.headToHeadMatchups[0]!;
    expect(firstMatchup.blindWins).toBe(2);
    expect(firstMatchup.historicalWins).toBe(3);
    expect(firstMatchup.draws).toBe(1);
    expect(firstMatchup.turnCaps).toBe(1);
    expect(firstMatchup.timeouts).toBe(1);
    expect(firstMatchup.crashes).toBe(1);
    expect(firstMatchup.unsupported).toBe(1);
    expect(firstMatchup.blindWinRate).toBeCloseTo(2 / 5, 4);
  });
});
