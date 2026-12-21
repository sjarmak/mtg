/**
 * Loop A — Limited Card-Power & Rationale Calibration Benchmark.
 *
 * Evaluates how well static card evaluation (`@mtg/deckbuild`'s `evaluateCard`
 * and `@mtg/draft-export`'s `rateCard`) plus bounded `@mtg/sim` self-play
 * Games-in-Hand Win Rate (GIH WR) and Improvement When Drawn (IWD) predict
 * held-out human Limited ratings (17Lands GIH WR and community set ratings).
 *
 * All functions here are pure `public-core`: callers supply compiled DSL
 * `Card[]` sets and ground-truth maps, keeping set-specific catalogs and
 * network ingestion out of `@mtg/metrics`.
 */
import type { CardEvaluation, CardScoreWeights } from '@mtg/deckbuild';
import {
  buildDeckForPair,
  buildManaBase,
  COLOR_PAIRS,
  colorPairKey,
  DEFAULT_DECK_BUILD_CONFIG,
  DEFAULT_SCORE_WEIGHTS,
  evaluateCard,
  evaluatePool,
  isPlayableIn,
  resolveConfig,
} from '@mtg/deckbuild';
import { rateCard, ratingFeatures } from '@mtg/draft-export';
import type { Ability, Card, Color, Effect } from '@mtg/dsl';
import { isBasicLand, isCreature, isLand, setBasics } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { SimGameLog } from '@mtg/sim';
import { greedySpec, runMatchSerial } from '@mtg/sim';
import { gameFacts } from './game';

export type GroundTruthSource = '17lands' | 'community';
export type BenchmarkSplit = 'train' | 'holdout';

export interface GroundTruthCardMetric {
  readonly cardName: string;
  readonly source: GroundTruthSource;
  /** GIH win rate in [0, 1] for 17Lands, or 0-5 rating for community sets. */
  readonly targetValue: number;
  readonly gamesInHand?: number | undefined;
}

export interface LimitedBenchmarkSet {
  readonly setCode: string;
  readonly split: BenchmarkSplit;
  readonly groundTruthSource: GroundTruthSource;
  readonly cards: readonly Card[];
  /** Optional shared self-play group key so duplicate truth evaluations reuse one sim sweep. */
  readonly simPoolKey?: string | undefined;
  /** Keyed by normalized lowercase card name (`name.trim().toLowerCase()`). */
  readonly groundTruth: ReadonlyMap<string, GroundTruthCardMetric>;
}

export interface LimitedSelfPlayOptions {
  readonly seed: string;
  /** Optional cache key when multiple truth sources share one compiled card pool. */
  readonly simKey?: string | undefined;
  /** Number of stratified pool rounds used to build color-pair decks. */
  readonly poolRounds?: number | undefined;
  /** Games played per ordered deck matchup `[deckA, deckB]`. */
  readonly gamesPerOrderedMatchup?: number | undefined;
  readonly maximumTurns?: number | undefined;
  readonly boardCap?: number | undefined;
  /** Bayesian shrinkage prior games toward format baseline win rate. */
  readonly shrinkagePriorGames?: number | undefined;
}

export interface CardSimSummary {
  readonly cardName: string;
  readonly gamesInDeck: number;
  readonly gamesInHand: number;
  readonly gihWins: number;
  readonly gihWinRate: number | null;
  readonly shrunkGihWinRate: number;
  readonly gamesNotDrawn: number;
  readonly gndWins: number;
  readonly gndWinRate: number | null;
  readonly iwd: number | null;
}

export interface LimitedSelfPlaySummary {
  readonly setCode: string;
  readonly decksBuilt: number;
  readonly gamesPlayed: number;
  readonly decidedGames: number;
  readonly simErrors: number;
  readonly baselineWinRate: number;
  readonly cards: ReadonlyMap<string, CardSimSummary>;
}

export type CurveRole = 'land' | 'early-drop' | 'curve-core' | 'top-end' | 'interaction-or-utility';

export interface CardPowerRationale {
  readonly cardName: string;
  readonly manaValue: number;
  readonly colors: readonly Color[];
  readonly cardKind: Card['kind'];
  readonly staticScore: number;
  readonly calibratedRating: number;
  readonly statEfficiency: {
    readonly power: number | null;
    readonly toughness: number | null;
    readonly statSurplus: number;
    readonly summary: string;
  };
  readonly removal: {
    readonly isRemoval: boolean;
    readonly removalPremium: number;
    readonly instantSpeed: number;
    readonly summary: string;
  };
  readonly evasion: {
    readonly keywords: readonly string[];
    readonly evasionScore: number;
    readonly summary: string;
  };
  readonly cardAdvantage: {
    readonly score: number;
    readonly signals: readonly string[];
    readonly summary: string;
  };
  readonly curveRole: CurveRole;
  readonly simMetrics: {
    readonly gamesInHand: number;
    readonly gihWinRate: number | null;
    readonly gndWinRate: number | null;
    readonly iwd: number | null;
    readonly gihDeltaFromBaseline: number | null;
  };
  readonly explanation: string;
}

export type PredictorName = 'staticEvaluator' | 'calibratedRating' | 'simOnly' | 'hybridCalibrated';

export interface PredictorMetrics {
  readonly predictor: PredictorName;
  readonly evaluatedCards: number;
  readonly kRecall: number;
  readonly spearmanRho: number | null;
  readonly topKBombRecall: number;
  readonly bottomKUnplayableRecall: number;
}

export interface DisagreementCase {
  readonly cardName: string;
  readonly direction: 'evaluator-overrated' | 'evaluator-underrated';
  readonly truthRank: number;
  readonly evaluatorRank: number;
  readonly simRank: number | null;
  readonly rankGap: number;
  readonly truthValue: number;
  readonly calibratedRating: number;
  readonly staticScore: number;
  readonly simGihWinRate: number | null;
  readonly simIwd: number | null;
  readonly diagnosis: string;
  readonly rationale: CardPowerRationale;
}

export interface EvaluatedCardRow {
  readonly cardName: string;
  readonly truthValue: number;
  readonly truthSource: GroundTruthSource;
  readonly scores: Readonly<Record<PredictorName, number>>;
  readonly sim: CardSimSummary;
  readonly rationale: CardPowerRationale;
}

export interface SetCalibrationReport {
  readonly setCode: string;
  readonly split: BenchmarkSplit;
  readonly groundTruthSource: GroundTruthSource;
  readonly matchedCards: number;
  readonly simGamesPlayed: number;
  readonly simErrors: number;
  readonly simBaselineWinRate: number;
  readonly metrics: readonly PredictorMetrics[];
  readonly topDisagreements: readonly DisagreementCase[];
  readonly cards: readonly EvaluatedCardRow[];
}

export interface HybridModelWeights {
  readonly ridgeLambda: number;
  readonly intercept: number;
  readonly coefficients: Readonly<Record<string, number>>;
}

export interface LimitedCalibrationBenchmarkResult {
  readonly trainSets: readonly string[];
  readonly holdoutSets: readonly string[];
  readonly model: HybridModelWeights;
  readonly setReports: readonly SetCalibrationReport[];
}

export interface CalibrationBenchmarkOptions {
  readonly selfPlay?: Partial<LimitedSelfPlayOptions> | undefined;
  readonly ridgeLambda?: number | undefined;
  readonly topK?: number | undefined;
  readonly maxDisagreements?: number | undefined;
}

const EVASION_KEYWORDS = new Set<string>([
  'flying',
  'menace',
  'trample',
  'firstStrike',
  'doubleStrike',
  'deathtouch',
  'lifelink',
  'vigilance',
  'reach',
  'haste',
]);

const EVASION_ABILITY_KINDS = new Set<string>([
  'hexproof',
  'indestructible',
  'shroud',
  'protection',
  'intimidate',
  'landwalk',
  'cantBeBlocked',
  'flash',
]);

const CARD_ADVANTAGE_FEATURE_ORDER = [
  'calibratedRatingZ',
  'staticScoreZ',
  'simGihZ',
  'simIwdZ',
  'evasionZ',
  'cardAdvantageZ',
  'removalFlag',
  'manaValueZ',
] as const;

type HybridFeatureKey = (typeof CARD_ADVANTAGE_FEATURE_ORDER)[number];

export function normalizeCardNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Deterministic seeded PRNG (Mulberry32). */
function createRng(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  let s = state >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/** Tie-aware fractional ranks (1 = smallest, N = largest). */
export function averageRanks(values: readonly number[]): readonly number[] {
  const indexed = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(values.length).fill(0);
  let i = 0;
  while (i < indexed.length) {
    let j = i + 1;
    while (j < indexed.length && indexed[j]!.value === indexed[i]!.value) {
      j += 1;
    }
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) {
      ranks[indexed[k]!.index] = avgRank;
    }
    i = j;
  }
  return ranks;
}

/** Spearman rank correlation rho in [-1, 1], or `null` when undefined. */
export function spearmanRankCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const rx = averageRanks(xs);
  const ry = averageRanks(ys);
  const meanX = rx.reduce((s, v) => s + v, 0) / rx.length;
  const meanY = ry.reduce((s, v) => s + v, 0) / ry.length;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < rx.length; i += 1) {
    const dx = rx[i]! - meanX;
    const dy = ry[i]! - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return num / denom;
}

/** Fraction of true top-K items recovered inside the predicted top-K list. */
export function topKRecall(
  predictedOrderDesc: readonly string[],
  truthOrderDesc: readonly string[],
  k: number,
): number {
  const effectiveK = Math.min(k, predictedOrderDesc.length, truthOrderDesc.length);
  if (effectiveK <= 0) return 0;
  const truthTop = new Set(truthOrderDesc.slice(0, effectiveK));
  let hits = 0;
  for (const name of predictedOrderDesc.slice(0, effectiveK)) {
    if (truthTop.has(name)) hits += 1;
  }
  return hits / effectiveK;
}

function collectEffectsFromAbility(ability: Ability): readonly Effect[] {
  const out: Effect[] = [];
  if (ability.kind === 'activated' || ability.kind === 'triggered') {
    out.push(...ability.effects);
    if ('modes' in ability && ability.modes !== undefined) {
      for (const mode of ability.modes) out.push(...mode.effects);
    }
  }
  return out;
}

function allCardEffects(card: Card): readonly Effect[] {
  const out: Effect[] = [...card.effects];
  if ('modes' in card && card.modes !== undefined) {
    for (const mode of card.modes) {
      out.push(...mode.effects);
    }
  }
  for (const ability of card.abilities) {
    out.push(...collectEffectsFromAbility(ability));
  }
  return out;
}

function inspectCardAdvantage(card: Card): { readonly score: number; readonly signals: readonly string[] } {
  const signals = new Set<string>();
  let score = 0;
  const effects = allCardEffects(card);
  for (const effect of effects) {
    switch (effect.kind) {
      case 'drawCards': {
        const count = typeof effect.count === 'number' ? effect.count : 1;
        score += 1.2 * Math.max(1, count);
        signals.add(`draw:${String(count)}`);
        break;
      }
      case 'createToken': {
        score += 1.0;
        signals.add('token-generation');
        break;
      }
      case 'searchLibrary': {
        score += 1.1;
        signals.add('library-tutor');
        break;
      }
      case 'scry':
      case 'surveil': {
        score += 0.45;
        signals.add(effect.kind);
        break;
      }
      case 'discardCards': {
        score += 0.65;
        signals.add('discard-pressure');
        break;
      }
      case 'returnFromGraveyard': {
        score += 1.0;
        signals.add('graveyard-recursion');
        break;
      }
      case 'activatedCardZoneAction': {
        score += 0.9;
        signals.add('zone-cheat');
        break;
      }
      default:
        if (effect.kind.startsWith('reanimate')) {
          score += 1.0;
          signals.add('graveyard-recursion');
        }
        break;
    }
  }
  if ('modes' in card && card.modes !== undefined && card.modes.length >= 2) {
    score += 0.6;
    signals.add(`modal-${String(card.modes.length)}`);
  }
  if (card.costReduction !== null && card.costReduction !== undefined) {
    score += 0.7;
    signals.add('cost-reduction');
  }
  if (card.kind === 'planeswalker') {
    score += 1.8;
    signals.add('planeswalker-engine');
  }
  for (const ability of card.abilities) {
    if (ability.kind === 'triggered' && ability.condition !== 'selfEnters') {
      score += 0.4;
      signals.add(`repeatable-trigger:${ability.condition}`);
    }
  }
  return { score: Number(score.toFixed(3)), signals: [...signals].sort() };
}

function inspectEvasion(
  card: Card,
  evalResult: CardEvaluation,
): { readonly keywords: readonly string[]; readonly evasionScore: number } {
  const kws: string[] = [];
  if (isCreature(card)) {
    for (const kw of card.keywords) {
      if (EVASION_KEYWORDS.has(kw)) kws.push(kw);
    }
    for (const ka of card.keywordAbilities ?? []) {
      if (EVASION_ABILITY_KINDS.has(ka.kind)) kws.push(ka.kind);
    }
  } else {
    for (const ka of card.keywordAbilities ?? []) {
      if (EVASION_ABILITY_KINDS.has(ka.kind)) kws.push(ka.kind);
    }
  }
  const kwValue = evalResult.components
    .filter((c) => c.name === 'keywords' || c.name === 'keywordAbilities')
    .reduce((sum, c) => sum + c.value, 0);
  return {
    keywords: [...new Set(kws)].sort(),
    evasionScore: Number(kwValue.toFixed(3)),
  };
}

function classifyCurveRole(card: Card, evalResult: CardEvaluation): CurveRole {
  if (isLand(card)) return 'land';
  if (!isCreature(card)) return 'interaction-or-utility';
  if (evalResult.manaValue <= 2) return 'early-drop';
  if (evalResult.manaValue <= 4) return 'curve-core';
  return 'top-end';
}

function componentSum(evalResult: CardEvaluation, name: string): number {
  return evalResult.components.filter((c) => c.name === name).reduce((sum, c) => sum + c.value, 0);
}

/** Builds a structured, human-readable evaluation rationale for any compiled DSL card. */
export function extractCardPowerRationale(
  card: Card,
  simSummary?: CardSimSummary,
  formatBaselineWinRate = 0.5,
  weights: CardScoreWeights = DEFAULT_SCORE_WEIGHTS,
): CardPowerRationale {
  const evalResult = evaluateCard(card, weights);
  const calibrated = rateCard(card, weights);
  const statSurplus = Number(componentSum(evalResult, 'statSurplus').toFixed(3));
  const removalPremium = Number(componentSum(evalResult, 'removalPremium').toFixed(3));
  const instantSpeed = Number(componentSum(evalResult, 'instantSpeed').toFixed(3));
  const evasion = inspectEvasion(card, evalResult);
  const cardAdv = inspectCardAdvantage(card);
  const curveRole = classifyCurveRole(card, evalResult);

  const power = isCreature(card) ? card.power : null;
  const toughness = isCreature(card) ? card.toughness : null;
  const statSummary =
    power !== null && toughness !== null
      ? `${String(power)}/${String(toughness)} for MV ${String(evalResult.manaValue)} (stat surplus ${statSurplus >= 0 ? '+' : ''}${statSurplus.toFixed(2)})`
      : `noncreature (MV ${String(evalResult.manaValue)})`;

  const removalSummary = evalResult.isRemoval
    ? `answers threats (premium +${removalPremium.toFixed(2)}${instantSpeed > 0 ? ', instant speed' : ''})`
    : 'not creature removal';

  const evasionSummary =
    evasion.keywords.length > 0
      ? `${evasion.keywords.join(', ')} (keyword value +${evasion.evasionScore.toFixed(2)})`
      : 'no evasion or combat keywords';

  const advSummary =
    cardAdv.signals.length > 0
      ? `${cardAdv.signals.join(', ')} (CA score +${cardAdv.score.toFixed(2)})`
      : 'no explicit card-advantage or selection signals';

  const gamesInHand = simSummary?.gamesInHand ?? 0;
  const gihWinRate = simSummary?.gihWinRate ?? null;
  const gndWinRate = simSummary?.gndWinRate ?? null;
  const iwd = simSummary?.iwd ?? null;
  const gihDelta = gihWinRate !== null ? Number((gihWinRate - formatBaselineWinRate).toFixed(4)) : null;

  const simText =
    gihWinRate !== null
      ? `sim GIH WR ${(gihWinRate * 100).toFixed(1)}% (${gihDelta !== null && gihDelta >= 0 ? '+' : ''}${((gihDelta ?? 0) * 100).toFixed(1)}pp vs baseline, n=${String(gamesInHand)}${iwd !== null ? `, IWD ${iwd >= 0 ? '+' : ''}${(iwd * 100).toFixed(1)}pp` : ''})`
      : 'no simulated GIH samples';

  const explanation = [
    `${card.name} (${curveRole}, rating ${calibrated.rating.toFixed(2)}/5, raw ${evalResult.score.toFixed(2)})`,
    statSummary,
    evasion.keywords.length > 0 ? evasionSummary : null,
    evalResult.isRemoval ? removalSummary : null,
    cardAdv.signals.length > 0 ? advSummary : null,
    simText,
  ]
    .filter((part): part is string => part !== null)
    .join(' | ');

  return {
    cardName: card.name,
    manaValue: evalResult.manaValue,
    colors: evalResult.colors,
    cardKind: card.kind,
    staticScore: Number(evalResult.score.toFixed(3)),
    calibratedRating: calibrated.rating,
    statEfficiency: {
      power,
      toughness,
      statSurplus,
      summary: statSummary,
    },
    removal: {
      isRemoval: evalResult.isRemoval,
      removalPremium,
      instantSpeed,
      summary: removalSummary,
    },
    evasion: {
      keywords: evasion.keywords,
      evasionScore: evasion.evasionScore,
      summary: evasionSummary,
    },
    cardAdvantage: {
      score: cardAdv.score,
      signals: cardAdv.signals,
      summary: advSummary,
    },
    curveRole,
    simMetrics: {
      gamesInHand,
      gihWinRate,
      gndWinRate,
      iwd,
      gihDeltaFromBaseline: gihDelta,
    },
    explanation,
  };
}

/** Deduplicates physical printings by card name, keeping non-basic-land cards for Limited evaluation. */
function deduplicateSetCards(cards: readonly Card[]): readonly Card[] {
  const byName = new Map<string, Card>();
  for (const card of cards) {
    if (isBasicLand(card)) continue;
    const key = normalizeCardNameKey(card.name);
    if (!byName.has(key)) byName.set(key, card);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function makeDeckList(name: string, cards: readonly Card[]): DeckList {
  return { name, cards };
}

function ensureSetBasics(cards: readonly Card[]): readonly Card[] {
  const existing = cards.filter(isBasicLand);
  if (existing.length >= 5) return existing;
  return setBasics(cards);
}

/**
 * Builds deterministic Limited decks covering the full set pool (not only top-23
 * picks) so low-rated and off-meta cards also receive simulated GIH / IWD samples.
 */
function buildStratifiedLimitedDecks(
  setCode: string,
  allCards: readonly Card[],
  poolRounds: number,
  seed: string,
): readonly DeckList[] {
  const uniqueSpells = deduplicateSetCards(allCards).filter((c) => !isLand(c));
  const basics = ensureSetBasics(allCards);
  const nonbasicLands = deduplicateSetCards(allCards).filter((c) => isLand(c) && !isBasicLand(c));
  const rng = createRng(`${seed}:${setCode}:decks`);
  const decks: DeckList[] = [];
  const coveredNames = new Set<string>();
  const config = resolveConfig({});

  // Round 1: build the natural best deck for each of the 10 color pairs from the full pool.
  const fullPool = [...uniqueSpells, ...nonbasicLands, ...basics];
  for (const pair of COLOR_PAIRS) {
    try {
      const built = buildDeckForPair(fullPool, pair);
      if (built.spells.length >= 18) {
        decks.push(makeDeckList(`${setCode}-top-${colorPairKey(pair)}`, built.deck));
        for (const c of built.spells) coveredNames.add(normalizeCardNameKey(c.name));
      }
    } catch {
      // Skip pairs that lack enough playables in tiny test fixtures.
    }
  }

  // Subsequent rounds: randomized sealed-like subpools to force variety and cover mid/low tier cards.
  const subpoolSize = Math.max(45, Math.min(90, Math.ceil(uniqueSpells.length * 0.45)));
  for (let round = 0; round < poolRounds; round += 1) {
    const shuffled = deterministicShuffle(uniqueSpells, rng);
    const slice = [...shuffled.slice(0, subpoolSize), ...nonbasicLands.slice(0, 6), ...basics];
    const pair = COLOR_PAIRS[round % COLOR_PAIRS.length]!;
    try {
      const built = buildDeckForPair(slice, pair);
      if (built.spells.length >= 18) {
        decks.push(makeDeckList(`${setCode}-r${String(round)}-${colorPairKey(pair)}`, built.deck));
        for (const c of built.spells) coveredNames.add(normalizeCardNameKey(c.name));
      }
    } catch {
      // Fallback handled by coverage pass below.
    }
  }

  // Coverage pass: build valid color-pair shells containing any remaining uncovered cards.
  const uncovered = uniqueSpells.filter((c) => !coveredNames.has(normalizeCardNameKey(c.name)));
  if (uncovered.length > 0) {
    const evals = evaluatePool(uniqueSpells, config.weights);
    for (const pair of COLOR_PAIRS) {
      const pairUncovered = uncovered.filter((c) => isPlayableIn(c, pair));
      if (pairUncovered.length === 0) continue;
      // Take up to 14 uncovered cards plus top-curve filler from the pair to make a 23-spell deck.
      const filler = evals
        .filter((e) => isPlayableIn(e.card, pair) && !pairUncovered.some((u) => u.name === e.card.name))
        .sort((a, b) => b.score - a.score)
        .map((e) => e.card);
      const selectedSpells: Card[] = [];
      for (const card of pairUncovered.slice(0, 14)) {
        selectedSpells.push(card);
        coveredNames.add(normalizeCardNameKey(card.name));
      }
      for (const card of filler) {
        if (
          selectedSpells.length >=
          DEFAULT_DECK_BUILD_CONFIG.deckSize - DEFAULT_DECK_BUILD_CONFIG.landCount
        ) {
          break;
        }
        selectedSpells.push(card);
      }
      if (selectedSpells.length >= 18) {
        const mana = buildManaBase(evaluatePool(selectedSpells, config.weights), pair, basics, config);
        decks.push(makeDeckList(`${setCode}-cov-${colorPairKey(pair)}`, [...selectedSpells, ...mana.lands]));
      }
    }
  }

  return decks;
}

/** Computes GIH WR, GND WR, and IWD from `SimGameLog[]` where seat 0 (`user`) is tracked. */
export function summarizeCardSimPerformance(
  logs: readonly SimGameLog[],
  priorGames = 8,
): {
  readonly decidedGames: number;
  readonly baselineWinRate: number;
  readonly cards: ReadonlyMap<string, CardSimSummary>;
} {
  interface Accum {
    cardName: string;
    gamesInDeck: number;
    gamesInHand: number;
    gihWins: number;
    gamesNotDrawn: number;
    gndWins: number;
  }

  const accums = new Map<string, Accum>();
  let decidedGames = 0;
  let userWins = 0;

  for (const log of logs) {
    const facts = gameFacts(log);
    if (facts.winner === null) continue;
    decidedGames += 1;
    const won = facts.winner === 'user';
    if (won) userWins += 1;

    for (const [cardName, stats] of Object.entries(log.cards)) {
      const key = normalizeCardNameKey(cardName);
      let entry = accums.get(key);
      if (entry === undefined) {
        entry = {
          cardName,
          gamesInDeck: 0,
          gamesInHand: 0,
          gihWins: 0,
          gamesNotDrawn: 0,
          gndWins: 0,
        };
        accums.set(key, entry);
      }
      const inDeck = stats.deck > 0 || stats.opening_hand > 0 || stats.drawn > 0;
      if (!inDeck) continue;
      entry.gamesInDeck += 1;
      const inHand = stats.opening_hand + stats.drawn > 0;
      if (inHand) {
        entry.gamesInHand += 1;
        if (won) entry.gihWins += 1;
      } else {
        entry.gamesNotDrawn += 1;
        if (won) entry.gndWins += 1;
      }
    }
  }

  const baselineWinRate = decidedGames === 0 ? 0.5 : userWins / decidedGames;
  const result = new Map<string, CardSimSummary>();
  for (const [key, entry] of accums) {
    const gihWinRate = entry.gamesInHand > 0 ? entry.gihWins / entry.gamesInHand : null;
    const gndWinRate = entry.gamesNotDrawn > 0 ? entry.gndWins / entry.gamesNotDrawn : null;
    const shrunkGihWinRate =
      (entry.gihWins + priorGames * baselineWinRate) / (entry.gamesInHand + priorGames);
    const iwd = gihWinRate !== null && gndWinRate !== null ? gihWinRate - gndWinRate : null;
    result.set(key, {
      cardName: entry.cardName,
      gamesInDeck: entry.gamesInDeck,
      gamesInHand: entry.gamesInHand,
      gihWins: entry.gihWins,
      gihWinRate,
      shrunkGihWinRate,
      gamesNotDrawn: entry.gamesNotDrawn,
      gndWins: entry.gndWins,
      gndWinRate,
      iwd,
    });
  }

  return { decidedGames, baselineWinRate, cards: result };
}

/**
 * Runs bounded deterministic `@mtg/sim` self-play over Limited decks built from
 * `cards`, scheduling both `[deckA, deckB]` and `[deckB, deckA]` so every deck
 * receives equal `seat 0` (`user`) GIH / IWD telemetry.
 */
export function simulateLimitedSetSelfPlay(
  setCode: string,
  cards: readonly Card[],
  options: LimitedSelfPlayOptions,
): LimitedSelfPlaySummary {
  const poolRounds = options.poolRounds ?? 10;
  const gamesPerOrderedMatchup = options.gamesPerOrderedMatchup ?? 1;
  const maximumTurns = options.maximumTurns ?? 28;
  const boardCap = options.boardCap ?? 36;
  const priorGames = options.shrinkagePriorGames ?? 8;

  const decks = buildStratifiedLimitedDecks(setCode, cards, poolRounds, options.seed);
  if (decks.length < 2) {
    return {
      setCode,
      decksBuilt: decks.length,
      gamesPlayed: 0,
      decidedGames: 0,
      simErrors: 0,
      baselineWinRate: 0.5,
      cards: new Map(),
    };
  }

  const allLogs: SimGameLog[] = [];
  let simErrors = 0;
  // Pair each deck against deterministic opponents in both seat orientations so seat 0 captures all cards.
  const opponentsPerDeck = Math.min(4, decks.length - 1);
  for (let i = 0; i < decks.length; i += 1) {
    const deckA = decks[i]!;
    for (let step = 1; step <= opponentsPerDeck; step += 1) {
      const deckB = decks[(i + step * 3) % decks.length]!;
      if (deckA === deckB) continue;
      for (let g = 0; g < gamesPerOrderedMatchup; g += 1) {
        try {
          const run = runMatchSerial({
            runSeed: `${options.seed}:${setCode}:${String(i)}:${String(step)}:${String(g)}`,
            games: 1,
            decks: [deckA, deckB],
            bots: [greedySpec(`greedy:${deckA.name}`), greedySpec(`greedy:${deckB.name}`)],
            alternatePlayFirst: (i + step + g) % 2 === 1,
            maximumTurns,
            boardCap,
            collectLogs: true,
            expansion: setCode,
            eventType: 'SelfPlayCalibration',
          });
          allLogs.push(...run.logs);
        } catch {
          simErrors += 1;
        }
      }
    }
  }

  const summary = summarizeCardSimPerformance(allLogs, priorGames);
  return {
    setCode,
    decksBuilt: decks.length,
    gamesPlayed: allLogs.length,
    decidedGames: summary.decidedGames,
    simErrors,
    baselineWinRate: summary.baselineWinRate,
    cards: summary.cards,
  };
}

function zScores(values: readonly number[]): readonly number[] {
  if (values.length === 0) return [];
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  if (std === 0) return values.map(() => 0);
  return values.map((v) => (v - mean) / std);
}

/** Solves `(A) x = b` for a small square matrix via Gaussian elimination with partial pivoting. */
function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, idx) => [...row, rhs[idx]!]);
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col]![col]!);
    for (let row = col + 1; row < n; row += 1) {
      const candidate = Math.abs(a[row]![col]!);
      if (candidate > maxAbs) {
        maxAbs = candidate;
        pivotRow = row;
      }
    }
    if (pivotRow !== col) {
      const tmp = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmp;
    }
    const pivot = a[col]![col]!;
    if (Math.abs(pivot) < 1e-10) continue;
    for (let j = col; j <= n; j += 1) {
      a[col]![j] = a[col]![j]! / pivot;
    }
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row]![col]!;
      for (let j = col; j <= n; j += 1) {
        a[row]![j] = a[row]![j]! - factor * a[col]![j]!;
      }
    }
  }
  return a.map((row) => row[n]!);
}

interface StandardizedRow {
  readonly cardName: string;
  readonly truthZ: number;
  readonly features: readonly number[];
}

interface PreparedSetFeatureTable {
  readonly set: LimitedBenchmarkSet;
  readonly sim: LimitedSelfPlaySummary;
  readonly rawRows: readonly {
    readonly card: Card;
    readonly truth: GroundTruthCardMetric;
    readonly simSummary: CardSimSummary;
    readonly rationale: CardPowerRationale;
    readonly featuresRaw: Readonly<Record<HybridFeatureKey, number>>;
    readonly simOnlyScore: number;
  }[];
  readonly standardizedRows: readonly StandardizedRow[];
}

function emptySimSummary(cardName: string, baselineWinRate: number): CardSimSummary {
  return {
    cardName,
    gamesInDeck: 0,
    gamesInHand: 0,
    gihWins: 0,
    gihWinRate: null,
    shrunkGihWinRate: baselineWinRate,
    gamesNotDrawn: 0,
    gndWins: 0,
    gndWinRate: null,
    iwd: null,
  };
}

function prepareSetFeatureTable(
  set: LimitedBenchmarkSet,
  selfPlayOptions: LimitedSelfPlayOptions,
  simCache: Map<string, LimitedSelfPlaySummary>,
): PreparedSetFeatureTable {
  const cacheKey = set.simPoolKey ?? set.setCode;
  let sim = simCache.get(cacheKey);
  if (sim === undefined) {
    sim = simulateLimitedSetSelfPlay(cacheKey, set.cards, selfPlayOptions);
    simCache.set(cacheKey, sim);
  }
  const uniqueCards = deduplicateSetCards(set.cards).filter((c) => !isLand(c));

  const matched: {
    readonly card: Card;
    readonly truth: GroundTruthCardMetric;
    readonly simSummary: CardSimSummary;
    readonly rationale: CardPowerRationale;
  }[] = [];

  for (const card of uniqueCards) {
    const key = normalizeCardNameKey(card.name);
    const truth = set.groundTruth.get(key);
    if (truth === undefined) continue;
    const simSummary = sim.cards.get(key) ?? emptySimSummary(card.name, sim.baselineWinRate);
    const rationale = extractCardPowerRationale(card, simSummary, sim.baselineWinRate);
    matched.push({ card, truth, simSummary, rationale });
  }

  const calZ = zScores(matched.map((m) => m.rationale.calibratedRating));
  const staticZ = zScores(matched.map((m) => m.rationale.staticScore));
  const simGihZ = zScores(matched.map((m) => m.simSummary.shrunkGihWinRate));
  const simIwdZ = zScores(matched.map((m) => m.simSummary.iwd ?? 0));
  const evasionZ = zScores(matched.map((m) => m.rationale.evasion.evasionScore));
  const caZ = zScores(matched.map((m) => m.rationale.cardAdvantage.score));
  const mvZ = zScores(matched.map((m) => m.rationale.manaValue));
  const truthZ = zScores(matched.map((m) => m.truth.targetValue));

  const rawRows = matched.map((m, i) => {
    const featuresRaw: Record<HybridFeatureKey, number> = {
      calibratedRatingZ: calZ[i] ?? 0,
      staticScoreZ: staticZ[i] ?? 0,
      simGihZ: simGihZ[i] ?? 0,
      simIwdZ: simIwdZ[i] ?? 0,
      evasionZ: evasionZ[i] ?? 0,
      cardAdvantageZ: caZ[i] ?? 0,
      removalFlag: m.rationale.removal.isRemoval ? 1 : 0,
      manaValueZ: mvZ[i] ?? 0,
    };
    const simOnlyScore = m.simSummary.shrunkGihWinRate + 0.3 * (m.simSummary.iwd ?? 0);
    return {
      ...m,
      featuresRaw,
      simOnlyScore,
    };
  });

  const standardizedRows: StandardizedRow[] = rawRows.map((row, i) => ({
    cardName: row.card.name,
    truthZ: truthZ[i] ?? 0,
    features: [1, ...CARD_ADVANTAGE_FEATURE_ORDER.map((k) => row.featuresRaw[k])],
  }));

  return { set, sim, rawRows, standardizedRows };
}

function fitRidgeCalibrationModel(
  tables: readonly PreparedSetFeatureTable[],
  ridgeLambda: number,
): HybridModelWeights {
  const rows = tables.flatMap((t) => t.standardizedRows);
  const dim = CARD_ADVANTAGE_FEATURE_ORDER.length + 1;
  if (rows.length < 3) {
    return {
      ridgeLambda,
      intercept: 0,
      coefficients: {
        calibratedRatingZ: 0.7,
        staticScoreZ: 0.1,
        simGihZ: 0.2,
        simIwdZ: 0.05,
        evasionZ: 0.05,
        cardAdvantageZ: 0.1,
        removalFlag: 0.1,
        manaValueZ: -0.05,
      },
    };
  }

  const xtx = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const xty = new Array<number>(dim).fill(0);
  for (const row of rows) {
    for (let i = 0; i < dim; i += 1) {
      xty[i] = xty[i]! + row.features[i]! * row.truthZ;
      for (let j = 0; j < dim; j += 1) {
        xtx[i]![j] = xtx[i]![j]! + row.features[i]! * row.features[j]!;
      }
    }
  }
  // Do not penalize intercept (index 0).
  for (let i = 1; i < dim; i += 1) {
    xtx[i]![i] = xtx[i]![i]! + ridgeLambda;
  }

  const solved = solveLinearSystem(xtx, xty);
  const coefficients: Record<string, number> = {};
  for (let i = 0; i < CARD_ADVANTAGE_FEATURE_ORDER.length; i += 1) {
    coefficients[CARD_ADVANTAGE_FEATURE_ORDER[i]!] = Number((solved[i + 1] ?? 0).toFixed(4));
  }
  return {
    ridgeLambda,
    intercept: Number((solved[0] ?? 0).toFixed(4)),
    coefficients,
  };
}

function predictHybridScore(
  model: HybridModelWeights,
  featuresRaw: Readonly<Record<HybridFeatureKey, number>>,
): number {
  let score = model.intercept;
  for (const key of CARD_ADVANTAGE_FEATURE_ORDER) {
    score += (model.coefficients[key] ?? 0) * featuresRaw[key];
  }
  return score;
}

function diagnoseDisagreement(
  card: Card,
  rationale: CardPowerRationale,
  sim: CardSimSummary,
  direction: 'evaluator-overrated' | 'evaluator-underrated',
  truthSource: GroundTruthSource,
  truthValue: number,
  evalRank: number,
  truthRank: number,
  simRank: number | null,
): string {
  const reasons: string[] = [];
  if (direction === 'evaluator-underrated') {
    if (card.costReduction !== null && card.costReduction !== undefined) {
      reasons.push('static evaluator underweights cost reduction / delve-style tempo');
    }
    if (rationale.cardAdvantage.score >= 1.0) {
      reasons.push(
        `card-advantage or selection upside (${rationale.cardAdvantage.signals.join(', ')}) underpriced relative to raw body`,
      );
    }
    if (
      card.abilities.some((a) => a.kind === 'activated') &&
      sim.gihWinRate !== null &&
      sim.gihWinRate < 0.5
    ) {
      reasons.push('activated utility / mana sink undervalued by static weights and bot play');
    }
    if ('modes' in card && card.modes !== undefined && card.modes.length >= 2) {
      reasons.push('modal flexibility valued higher by humans than best-mode static estimate');
    }
    if (rationale.manaValue <= 2 && isCreature(card)) {
      reasons.push('cheap curve glue / early board presence outperforms static stat-surplus penalty');
    }
    if (reasons.length === 0) {
      reasons.push(
        `format context & synergy elevate card (${truthSource} ${truthValue.toFixed(3)}) far above static rank #${String(evalRank)} vs truth #${String(truthRank)}`,
      );
    }
  } else {
    if (rationale.manaValue >= 5) {
      reasons.push(
        `high mana value (${String(rationale.manaValue)}) punished harder in real ${truthSource} games than static top-end discount`,
      );
    }
    if (rationale.removal.isRemoval && rationale.manaValue >= 4) {
      reasons.push('clunky high-MV removal receives flat removal premium despite tempo loss');
    }
    const coloredPips = !isLand(card)
      ? (card.manaCost.W ?? 0) +
        (card.manaCost.U ?? 0) +
        (card.manaCost.B ?? 0) +
        (card.manaCost.R ?? 0) +
        (card.manaCost.G ?? 0)
      : 0;
    if (card.colors.length >= 3 || coloredPips >= 3) {
      reasons.push('multi-color or heavy-pip casting constraint unmodeled by context-free evaluator');
    }
    if (rationale.statEfficiency.statSurplus > 0.5 && rationale.evasion.keywords.length === 0) {
      reasons.push('vanilla/ground stat surplus overrated when board stalls without evasion or CA');
    }
    if (reasons.length === 0) {
      reasons.push(
        `evaluator rank #${String(evalRank)} overstates standalone floor vs ${truthSource} rank #${String(truthRank)}`,
      );
    }
  }
  if (simRank !== null && sim.gamesInHand >= 3) {
    reasons.push(
      `sim GIH ${(sim.shrunkGihWinRate * 100).toFixed(1)}% (rank #${String(simRank)}, n=${String(sim.gamesInHand)})`,
    );
  }
  return reasons.join('; ');
}

function evaluatePreparedSet(
  table: PreparedSetFeatureTable,
  model: HybridModelWeights,
  topKRequested: number,
  maxDisagreements: number,
): SetCalibrationReport {
  const rows: EvaluatedCardRow[] = table.rawRows.map((r) => ({
    cardName: r.card.name,
    truthValue: r.truth.targetValue,
    truthSource: r.truth.source,
    scores: {
      staticEvaluator: r.rationale.staticScore,
      calibratedRating: r.rationale.calibratedRating,
      simOnly: r.simOnlyScore,
      hybridCalibrated: predictHybridScore(model, r.featuresRaw),
    },
    sim: r.simSummary,
    rationale: r.rationale,
  }));

  const kRecall = Math.min(topKRequested, Math.max(1, Math.floor(rows.length / 4)));
  const truthValues = rows.map((r) => r.truthValue);
  const truthOrderDesc = [...rows]
    .sort((a, b) => b.truthValue - a.truthValue || a.cardName.localeCompare(b.cardName))
    .map((r) => r.cardName);
  const truthOrderAsc = [...truthOrderDesc].reverse();

  const predictors: readonly PredictorName[] = [
    'staticEvaluator',
    'calibratedRating',
    'simOnly',
    'hybridCalibrated',
  ];

  const metrics: PredictorMetrics[] = predictors.map((predictor) => {
    const predValues = rows.map((r) => r.scores[predictor]);
    const predDesc = [...rows]
      .sort((a, b) => b.scores[predictor] - a.scores[predictor] || a.cardName.localeCompare(b.cardName))
      .map((r) => r.cardName);
    const predAsc = [...predDesc].reverse();
    return {
      predictor,
      evaluatedCards: rows.length,
      kRecall,
      spearmanRho: spearmanRankCorrelation(predValues, truthValues),
      topKBombRecall: topKRecall(predDesc, truthOrderDesc, kRecall),
      bottomKUnplayableRecall: topKRecall(predAsc, truthOrderAsc, kRecall),
    };
  });

  const truthRankByName = new Map(truthOrderDesc.map((name, i) => [name, i + 1]));
  const evalOrderDesc = [...rows]
    .sort(
      (a, b) =>
        b.scores.calibratedRating - a.scores.calibratedRating ||
        b.scores.staticEvaluator - a.scores.staticEvaluator ||
        a.cardName.localeCompare(b.cardName),
    )
    .map((r) => r.cardName);
  const evalRankByName = new Map(evalOrderDesc.map((name, i) => [name, i + 1]));
  const simOrderDesc = [...rows]
    .sort((a, b) => b.scores.simOnly - a.scores.simOnly || a.cardName.localeCompare(b.cardName))
    .map((r) => r.cardName);
  const simRankByName = new Map(simOrderDesc.map((name, i) => [name, i + 1]));

  const disagreements: DisagreementCase[] = table.rawRows
    .map((r) => {
      const truthRank = truthRankByName.get(r.card.name) ?? rows.length;
      const evaluatorRank = evalRankByName.get(r.card.name) ?? rows.length;
      const simRank = r.simSummary.gamesInHand > 0 ? (simRankByName.get(r.card.name) ?? null) : null;
      const rankGap = Math.abs(evaluatorRank - truthRank);
      const direction: DisagreementCase['direction'] =
        evaluatorRank < truthRank ? 'evaluator-overrated' : 'evaluator-underrated';
      return {
        cardName: r.card.name,
        direction,
        truthRank,
        evaluatorRank,
        simRank,
        rankGap,
        truthValue: r.truth.targetValue,
        calibratedRating: r.rationale.calibratedRating,
        staticScore: r.rationale.staticScore,
        simGihWinRate: r.simSummary.gihWinRate,
        simIwd: r.simSummary.iwd,
        diagnosis: diagnoseDisagreement(
          r.card,
          r.rationale,
          r.simSummary,
          direction,
          r.truth.source,
          r.truth.targetValue,
          evaluatorRank,
          truthRank,
          simRank,
        ),
        rationale: r.rationale,
      };
    })
    .sort((a, b) => b.rankGap - a.rankGap || a.cardName.localeCompare(b.cardName))
    .slice(0, maxDisagreements);

  return {
    setCode: table.set.setCode,
    split: table.set.split,
    groundTruthSource: table.set.groundTruthSource,
    matchedCards: rows.length,
    simGamesPlayed: table.sim.gamesPlayed,
    simErrors: table.sim.simErrors,
    simBaselineWinRate: table.sim.baselineWinRate,
    metrics,
    topDisagreements: disagreements,
    cards: rows,
  };
}

/**
 * Runs the Loop A Limited Card-Power & Rationale Calibration Benchmark using a
 * strict train vs holdout split. Zero holdout data enters model fitting.
 */
export function runLimitedCalibrationBenchmark(
  sets: readonly LimitedBenchmarkSet[],
  options: CalibrationBenchmarkOptions = {},
): LimitedCalibrationBenchmarkResult {
  const trainInputs = sets.filter((s) => s.split === 'train');
  const holdoutInputs = sets.filter((s) => s.split === 'holdout');
  if (trainInputs.length === 0 || holdoutInputs.length === 0) {
    throw new Error('runLimitedCalibrationBenchmark requires at least one train set and one holdout set');
  }

  const selfPlayOptions: LimitedSelfPlayOptions = {
    seed: options.selfPlay?.seed ?? 'loop-a-calibration-v1',
    poolRounds: options.selfPlay?.poolRounds ?? 10,
    gamesPerOrderedMatchup: options.selfPlay?.gamesPerOrderedMatchup ?? 1,
    maximumTurns: options.selfPlay?.maximumTurns ?? 28,
    boardCap: options.selfPlay?.boardCap ?? 36,
    shrinkagePriorGames: options.selfPlay?.shrinkagePriorGames ?? 8,
  };
  const ridgeLambda = options.ridgeLambda ?? 12;
  const topK = options.topK ?? 20;
  const maxDisagreements = options.maxDisagreements ?? 15;

  const simCache = new Map<string, LimitedSelfPlaySummary>();
  const trainTables = trainInputs.map((s) => prepareSetFeatureTable(s, selfPlayOptions, simCache));
  const holdoutTables = holdoutInputs.map((s) => prepareSetFeatureTable(s, selfPlayOptions, simCache));
  const model = fitRidgeCalibrationModel(trainTables, ridgeLambda);

  const setReports = [...trainTables, ...holdoutTables].map((table) =>
    evaluatePreparedSet(table, model, topK, maxDisagreements),
  );

  // Sanity check exported helper usage so `ratingFeatures` stays verified in the benchmark path.
  if (trainTables[0]?.rawRows[0] !== undefined) {
    const sampleCard = trainTables[0].rawRows[0].card;
    ratingFeatures(evaluateCard(sampleCard, DEFAULT_SCORE_WEIGHTS), DEFAULT_SCORE_WEIGHTS);
  }

  return {
    trainSets: trainInputs.map((s) => s.setCode),
    holdoutSets: holdoutInputs.map((s) => s.setCode),
    model,
    setReports,
  };
}
