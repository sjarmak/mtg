/**
 * Native decision benchmark and wide-board latency profiler for `strongBot` vs `greedyBot`.
 *
 * Usage:
 *   npx tsx packages/sim/tools/strong-bot-bench.ts [--pairs 4] [--seed bench/v1]
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { basicLand, parseCard, type Card, type CardInput } from '@mtg/dsl';
import { buildDeckForPair } from '@mtg/deckbuild';
import {
  agentView,
  lookupObject,
  pendingDecision,
  scenario,
  settleAgentAction,
  type DeckList,
  type PlayerAgent,
} from '@mtg/kernel';
import { DEFAULT_SET_PATH, loadSet } from '../bench/decks';
import { DEFAULT_CAPS, playSimGame } from '../src/driver';
import { runDecisionBenchmark } from '../src/decision-benchmark';
import { FIXTURE_DECK_GW, FIXTURE_DECK_RW, FIXTURE_DECK_UB } from '../src/fixtures';
import { greedyBot } from '../src/greedy-bot';
import { STRONG_BOT_CONFIG, decideStrong, strongBot, type StrongBotKnowledge } from '../src/strong-bot';

interface CliArgs {
  readonly pairs: number;
  readonly seed: string;
}

function parseArgs(argv: readonly string[]): CliArgs {
  let pairs = 4;
  let seed = 'strong-bench/untouched/v1';
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--pairs' && value !== undefined) {
      pairs = Number.parseInt(value, 10);
      if (!Number.isInteger(pairs) || pairs < 1) throw new Error('--pairs must be a positive integer');
    } else if (flag === '--seed' && value !== undefined) {
      seed = value;
    } else {
      throw new Error('usage: [--pairs N] [--seed TEXT]');
    }
  }
  return { pairs, seed };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx]!;
}

function summarize(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((sum, v) => sum + v, 0);
  return {
    n: sorted.length,
    totalMs: Number(total.toFixed(1)),
    meanMs: Number((total / Math.max(1, sorted.length)).toFixed(3)),
    p50Ms: Number(percentile(sorted, 0.5).toFixed(3)),
    p95Ms: Number(percentile(sorted, 0.95).toFixed(3)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
  };
}

function step3Feasibility() {
  let javaOk = false;
  let javaNote = '';
  try {
    javaNote = execFileSync('java', ['-version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    javaOk = true;
  } catch (error) {
    javaNote = error instanceof Error ? (error.message.split('\n')[0] ?? 'java missing') : String(error);
  }
  const forgeDistExists = existsSync('tools/forge/dist');
  return {
    feasibleLocally: false,
    javaRuntimePresent: javaOk,
    javaCheck: javaNote,
    forgeDistPresent: forgeDistExists,
    xmageInRepo: false,
    bridgeGap:
      'Strong bot consumes @mtg/kernel AgentView/GameState and cannot run inside Forge runForgeObservedPolicyGame without an observation/action translation bridge.',
  };
}

function profileBoardWidths() {
  const mountain = basicLand('Mountain', 'TST', 951);
  const forest = basicLand('Forest', 'TST', 952);
  const bolt = parseCard({
    kind: 'instant',
    id: 'bench-w-bolt',
    name: 'Bench Bolt',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 953 },
    manaCost: { R: 1 },
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  } as CardInput);
  const growth = parseCard({
    kind: 'instant',
    id: 'bench-w-growth',
    name: 'Bench Growth',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 954 },
    manaCost: { G: 1 },
    colors: ['G'],
    effects: [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
  } as CardInput);
  const bear = parseCard({
    kind: 'creature',
    id: 'bench-w-bear',
    name: 'Bench Bear',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 955 },
    manaCost: { generic: 2 },
    colors: [],
    keywords: [],
    power: 2,
    toughness: 2,
  } as CardInput);
  const centaur = parseCard({
    kind: 'creature',
    id: 'bench-w-centaur',
    name: 'Bench Centaur',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 956 },
    manaCost: { generic: 2 },
    colors: [],
    keywords: [],
    power: 3,
    toughness: 3,
  } as CardInput);
  const deck: readonly Card[] = [
    ...Array.from({ length: 16 }, () => mountain),
    ...Array.from({ length: 16 }, () => bear),
    ...Array.from({ length: 5 }, () => bolt),
    ...Array.from({ length: 5 }, () => growth),
  ];
  const knowledge: StrongBotKnowledge = { ownDeck: deck, opponentPool: deck };

  return [1, 2, 5, 8, 10].map((widthPerSide) => {
    const battlefield = [
      ...Array.from({ length: 5 }, () => ({ card: mountain, controller: 0 as const })),
      ...Array.from({ length: 5 }, () => ({ card: forest, controller: 0 as const })),
      ...Array.from({ length: widthPerSide }, () => ({ card: bear, controller: 0 as const })),
      ...Array.from({ length: widthPerSide }, () => ({ card: centaur, controller: 1 as const })),
    ];
    const pre = scenario({
      active: 0,
      turn: 5,
      step: 'precombatMain',
      battlefield,
      hands: [
        [bolt, growth, bear],
        [bolt, bear],
      ],
      libraries: [deck.slice(0, 15), deck.slice(0, 15)],
    });
    const dPre = pendingDecision(pre.state)!;
    const vPre = agentView(pre.state, 0, dPre, `w${String(widthPerSide)}:pre`, (c) =>
      settleAgentAction(pre.state, c),
    );
    const t0 = performance.now();
    decideStrong(vPre, knowledge, STRONG_BOT_CONFIG);
    const preMs = Number((performance.now() - t0).toFixed(2));

    const atk = scenario({
      active: 0,
      turn: 5,
      step: 'declareAttackers',
      battlefield,
      hands: [
        [bolt, bear],
        [bolt, bear],
      ],
      libraries: [deck.slice(0, 15), deck.slice(0, 15)],
    });
    const dAtk = pendingDecision(atk.state)!;
    const vAtk = agentView(atk.state, 0, dAtk, `w${String(widthPerSide)}:atk`, (c) =>
      settleAgentAction(atk.state, c),
    );
    const t1 = performance.now();
    decideStrong(vAtk, knowledge, STRONG_BOT_CONFIG);
    const atkMs = Number((performance.now() - t1).toFixed(2));

    return {
      widthPerSide,
      totalCreatures: widthPerSide * 2,
      precombatOptions: dPre.options.length,
      precombatMs: preMs,
      attackOptions: dAtk.options.length,
      attackMs: atkMs,
    };
  });
}

function runPairedMatchups(pairs: number, runSeed: string) {
  const tideglass = loadSet(DEFAULT_SET_PATH);
  const tgrRW: DeckList = { name: 'TGR/RW', cards: buildDeckForPair(tideglass.pool, ['R', 'W']).deck };
  const tgrUB: DeckList = { name: 'TGR/UB', cards: buildDeckForPair(tideglass.pool, ['U', 'B']).deck };
  const tgrGW: DeckList = { name: 'TGR/GW', cards: buildDeckForPair(tideglass.pool, ['G', 'W']).deck };
  const tgrBR: DeckList = { name: 'TGR/BR', cards: buildDeckForPair(tideglass.pool, ['B', 'R']).deck };

  const matchups: readonly {
    readonly id: string;
    readonly decks: readonly [DeckList, DeckList];
  }[] = [
    { id: 'fixture:RW-vs-UB', decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB] },
    { id: 'fixture:GW-vs-RW', decks: [FIXTURE_DECK_GW, FIXTURE_DECK_RW] },
    { id: 'tgr:RW-vs-UB', decks: [tgrRW, tgrUB] },
    { id: 'tgr:GW-vs-BR', decks: [tgrGW, tgrBR] },
  ];

  const seedIds: string[] = [];
  const allStrongMs: number[] = [];
  const wideStrongMs: number[] = [];
  const allGreedyMs: number[] = [];
  let strongWins = 0;
  let greedyWins = 0;
  let draws = 0;
  let turnCaps = 0;
  let timeouts = 0;
  const perMatchup: Record<string, unknown>[] = [];

  for (const matchup of matchups) {
    const mStrongMs: number[] = [];
    const mWideMs: number[] = [];
    let mSWins = 0;
    let mGWins = 0;
    let mDraws = 0;
    let mTurnCaps = 0;
    let mTimeouts = 0;

    for (let p = 0; p < pairs; p += 1) {
      for (const strongSeat of [0, 1] as const) {
        const seed = `${runSeed}/${matchup.id}/p${String(p)}/s${String(strongSeat)}`;
        seedIds.push(seed);
        const [d0, d1] = matchup.decks;
        const rawStrong = strongBot('strong', {
          ownDeck: (strongSeat === 0 ? d0 : d1).cards,
          opponentPool: (strongSeat === 0 ? d1 : d0).cards,
        });
        const rawGreedy = greedyBot('greedy');
        const timedStrong: PlayerAgent = {
          name: rawStrong.name,
          decide(view) {
            let creatures = 0;
            for (const oid of view.state.battlefield) {
              if (lookupObject(view.state.objects, oid)?.card.kind === 'creature') creatures += 1;
            }
            const t0 = performance.now();
            const action = rawStrong.decide(view);
            const dt = performance.now() - t0;
            allStrongMs.push(dt);
            mStrongMs.push(dt);
            if (creatures >= 5) {
              wideStrongMs.push(dt);
              mWideMs.push(dt);
            }
            return action;
          },
        };
        const timedGreedy: PlayerAgent = {
          name: rawGreedy.name,
          decide(view) {
            const t0 = performance.now();
            const action = rawGreedy.decide(view);
            allGreedyMs.push(performance.now() - t0);
            return action;
          },
        };
        const agents: readonly [PlayerAgent, PlayerAgent] =
          strongSeat === 0 ? [timedStrong, timedGreedy] : [timedGreedy, timedStrong];
        try {
          const out = playSimGame({
            index: seedIds.length - 1,
            seed,
            decks: [d0, d1],
            agents,
            startingPlayer: 0,
            maximumTurns: 30,
            budget: { maxDecisions: 20_000, maxMillis: 60_000 },
            caps: DEFAULT_CAPS,
            log: null,
          });
          if (out.winner === strongSeat) {
            strongWins += 1;
            mSWins += 1;
          } else if (out.winner === null) {
            draws += 1;
            mDraws += 1;
            if (out.reason === 'turnLimit') {
              turnCaps += 1;
              mTurnCaps += 1;
            }
          } else {
            greedyWins += 1;
            mGWins += 1;
          }
        } catch {
          timeouts += 1;
          mTimeouts += 1;
        }
      }
    }
    perMatchup.push({
      id: matchup.id,
      decks: [matchup.decks[0].name, matchup.decks[1].name],
      strongWins: mSWins,
      greedyWins: mGWins,
      draws: mDraws,
      turnCaps: mTurnCaps,
      timeouts: mTimeouts,
      strongLatency: summarize(mStrongMs),
      strongWide5PlusLatency: summarize(mWideMs),
    });
  }

  return {
    pairsPerMatchup: pairs,
    totalGames: seedIds.length,
    deckIds: matchups.map((m) => m.id),
    seedIds,
    totals: { strongWins, greedyWins, draws, turnCaps, timeouts },
    strongLatency: summarize(allStrongMs),
    strongWide5PlusLatency: summarize(wideStrongMs),
    greedyLatency: summarize(allGreedyMs),
    perMatchup,
  };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const commitSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const decisionBenchmark = runDecisionBenchmark(STRONG_BOT_CONFIG);
  const widthProbe = profileBoardWidths();
  const pairedMatchups = runPairedMatchups(args.pairs, args.seed);

  console.log(
    JSON.stringify(
      {
        commitSha,
        strongConfig: {
          worlds: STRONG_BOT_CONFIG.worlds,
          turnHorizon: STRONG_BOT_CONFIG.turnHorizon,
          margin: STRONG_BOT_CONFIG.margin,
          combatCandidates: STRONG_BOT_CONFIG.combatCandidates,
          priorityCandidates: STRONG_BOT_CONFIG.priorityCandidates,
          decisionBudget: STRONG_BOT_CONFIG.decisionBudget,
          screenTopK: STRONG_BOT_CONFIG.screenTopK,
        },
        step3Feasibility: step3Feasibility(),
        decisionBenchmark: {
          mainSummary: decisionBenchmark.mainSummary,
          confirmationSummary: decisionBenchmark.confirmationSummary,
          rows: decisionBenchmark.rows.map((row) => ({
            id: row.id,
            split: row.split,
            category: row.category,
            greedyPassed: row.greedy.passed,
            strongPassed: row.strong.passed,
            strongMs: Number(row.strong.elapsedMs.toFixed(2)),
            greedyReason: row.greedy.reason,
            strongReason: row.strong.reason,
          })),
        },
        widthProbe,
        pairedMatchups,
      },
      null,
      2,
    ),
  );
}

main();
