/**
 * Paired-seed 1-for-1 swap comparison over opening hands and turns 1–3.
 *
 * # What this measures (and what it does not)
 *
 * This module compares two builds that differ by a single card slot (`outSlot`)
 * on opening hands and turn-1..3 mana/castability under the London mulligan
 * policy (`DEFAULT_GREEDY_CONFIG.mulligan`). It does **not** run full kernel
 * games and never claims a win-rate gain.
 *
 * # Slot-paired shuffle invariant
 *
 * Both decks keep identical card indices at every slot except `outSlot`. Each
 * matched seed and mulligan round generates `order = shuffleSequence(L, seed, m)`
 * once and applies that exact same permutation to Before (Deck A) and After
 * (Deck B). Every unrelated card stays at the exact same position in the
 * initial seven, every mulligan reshuffle, and every turn-1..3 draw.
 */
import type { Card as DslCard, ManaColor, ManaCost } from '@mtg/dsl';
import { COLORS, concreteManaCosts, manaValue } from '@mtg/dsl';
import { DEFAULT_GREEDY_CONFIG, costPayable, landsWantedFor } from '@mtg/sim/bot';
import type { CastabilityReading } from '@mtg/sim/bot';
import { HAND_SIZE, printedCastingFacts, shuffleSequence } from './sample-hand';

export const DEFAULT_SWAP_SAMPLE_SIZE = 200;
export const SWAP_HORIZON_TURNS = 3;
export const MAX_SURFACED_SEEDS = 5;

const MULLIGAN_CONFIG = DEFAULT_GREEDY_CONFIG.mulligan;
const CASTABLE_BY_TURN = MULLIGAN_CONFIG.castableByTurn;
const Z_95 = 1.959963984540054;

export type SwapCardFacts =
  | {
      readonly kind: 'land';
      readonly name: string;
      readonly produces: ReadonlySet<ManaColor>;
      readonly entersTapped: boolean;
    }
  | {
      readonly kind: 'spell';
      readonly name: string;
      readonly cost: ManaCost | null;
    };

export interface CardSlotView {
  /** Index in the deck array (`0..L-1`). */
  readonly slot: number;
  readonly name: string;
  readonly isLand: boolean;
  readonly entersTapped: boolean;
  readonly isSwappedSlot: boolean;
}

export interface TurnTrace {
  readonly turn: 1 | 2 | 3;
  readonly drawn: CardSlotView | null;
  readonly playedLand: CardSlotView | null;
  readonly enteredTapped: boolean;
  readonly totalLands: number;
  readonly untappedSources: number;
  readonly castableSpellNames: readonly string[];
  readonly onCurveSpellNames: readonly string[];
  readonly tappedBlockedSpellNames: readonly string[];
  readonly colorBlockedSpellNames: readonly string[];
}

export interface HandEvaluation {
  readonly seed: string;
  readonly mulligans: number;
  readonly initialSeven: readonly CardSlotView[];
  readonly keptCards: readonly CardSlotView[];
  readonly bottomedCards: readonly CardSlotView[];
  readonly keptOpeningSeven: boolean;
  readonly landShort: boolean;
  readonly landFlood: boolean;
  readonly earlyColorFailure: boolean;
  readonly tappedDelay: boolean;
  readonly onCurveByT3: boolean;
  readonly onCurveTurns: number;
  readonly turns: readonly TurnTrace[];
}

export type PairedVerdict = 'identical' | 'clear' | 'noisy';

export interface PairedBinaryMetric {
  readonly key: string;
  readonly label: string;
  readonly beforeCount: number;
  readonly afterCount: number;
  readonly beforeRate: number;
  readonly afterRate: number;
  /** `afterRate - beforeRate`. */
  readonly delta: number;
  /** Seeds with `before=0, after=1`. */
  readonly gained: number;
  /** Seeds with `before=1, after=0`. */
  readonly lost: number;
  readonly discordant: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly pValue: number;
  readonly verdict: PairedVerdict;
}

export interface PairedMeanMetric {
  readonly key: string;
  readonly label: string;
  readonly beforeMean: number;
  readonly afterMean: number;
  readonly delta: number;
  readonly discordant: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly verdict: PairedVerdict;
}

export type SeedOutcomeKind = 'helped' | 'hurt' | 'same';

export interface PairedSeedOutcome {
  readonly index: number;
  readonly seed: string;
  readonly verdict: SeedOutcomeKind;
  readonly reasons: readonly string[];
  readonly before: HandEvaluation;
  readonly after: HandEvaluation;
}

export interface SwapComparisonInput {
  readonly before: readonly SwapCardFacts[];
  readonly outSlot: number;
  readonly inCard: SwapCardFacts;
  readonly baseSeed: string;
  readonly sampleSize?: number;
  readonly onThePlay?: boolean;
}

export interface SwapComparisonReport {
  readonly sampleSize: number;
  readonly baseSeed: string;
  readonly onThePlay: boolean;
  readonly castableByTurn: number;
  readonly minimumLands: number;
  readonly maximumLands: number;
  readonly maximumMulligans: number;
  readonly outSlot: number;
  readonly outName: string;
  readonly inName: string;
  readonly identical: boolean;
  readonly keepRate: PairedBinaryMetric;
  readonly landShortRate: PairedBinaryMetric;
  readonly earlyColorFailureRate: PairedBinaryMetric;
  readonly tappedDelayRate: PairedBinaryMetric;
  readonly onCurveRate: PairedBinaryMetric;
  readonly onCurveTurns: PairedMeanMetric;
  readonly avgKeptCards: PairedMeanMetric;
  readonly helpedSeeds: readonly PairedSeedOutcome[];
  readonly hurtSeeds: readonly PairedSeedOutcome[];
  readonly helpedTotal: number;
  readonly hurtTotal: number;
  readonly sameTotal: number;
  readonly outcomes: readonly PairedSeedOutcome[];
}

/** Reads swap-comparison facts from a DSL card. */
export function dslSwapFacts(card: DslCard): SwapCardFacts {
  if (card.kind === 'land') {
    const entryKind = card.entryReplacement?.kind;
    return {
      kind: 'land',
      name: card.name,
      produces: new Set(card.producesMana),
      entersTapped: entryKind === 'entersTapped' || entryKind === 'entersTappedChooseColor',
    };
  }
  return {
    kind: 'spell',
    name: card.name,
    cost: 'manaCost' in card ? card.manaCost : null,
  };
}

/**
 * Conservative check for unconditional enters-tapped lands from printed oracle
 * text alone (never builds DSL cards). Excludes shocklands ("If you don't, it
 * enters tapped.") and conditional lands ("enters tapped unless...").
 */
export function printedLandEntersTapped(oracleText: string | null | undefined): boolean {
  if (oracleText === null || oracleText === undefined) return false;
  return oracleText
    .split(/\r?\n/u)
    .some(
      (line) =>
        /enters(?: the battlefield)? tapped\./iu.test(line) &&
        !/\bunless\b/iu.test(line) &&
        !/\bif you don'?t\b/iu.test(line),
    );
}

/** Reads swap-comparison facts from printed card metadata only. */
export function printedSwapFacts(card: {
  readonly name: string;
  readonly typeLine: string;
  readonly manaCost: string | null;
  readonly producedMana?: readonly ManaColor[] | null | undefined;
  readonly oracleText?: string | null | undefined;
}): SwapCardFacts {
  const base = printedCastingFacts(card);
  if (base.kind === 'land') {
    return {
      kind: 'land',
      name: card.name,
      produces: base.produces,
      entersTapped: printedLandEntersTapped(card.oracleText),
    };
  }
  return {
    kind: 'spell',
    name: card.name,
    cost: base.cost,
  };
}

/** Returns a new deck with only `outSlot` replaced, keeping all other indices identical. */
export function pairedDeckAfterSwap<T>(before: readonly T[], outSlot: number, inCard: T): readonly T[] {
  if (!Number.isInteger(outSlot) || outSlot < 0 || outSlot >= before.length) {
    throw new Error(`swap outSlot ${String(outSlot)} is out of range for deck size ${String(before.length)}`);
  }
  return before.map((card, index) => (index === outSlot ? inCard : card));
}

/** The quoted seed for the `index`-th paired hand (0-based input, 1-based label). */
export function swapSeedFor(baseSeed: string, index: number): string {
  return `${baseSeed}/swap/${String(index + 1)}`;
}

function sameManaSets(left: ReadonlySet<ManaColor>, right: ReadonlySet<ManaColor>): boolean {
  if (left.size !== right.size) return false;
  for (const color of left) {
    if (!right.has(color)) return false;
  }
  return true;
}

function sameManaCost(left: ManaCost | null, right: ManaCost | null): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (left.generic !== right.generic || left.hasX !== right.hasX) return false;
  for (const color of COLORS) {
    if (left[color] !== right[color]) return false;
  }
  const leftHybrid = left.hybrid ?? {};
  const rightHybrid = right.hybrid ?? {};
  const keys = new Set([...Object.keys(leftHybrid), ...Object.keys(rightHybrid)]);
  for (const key of keys) {
    if (
      (leftHybrid as Readonly<Record<string, number>>)[key] !==
      (rightHybrid as Readonly<Record<string, number>>)[key]
    ) {
      return false;
    }
  }
  return true;
}

/** Structural equivalence for swap facts (used to detect exact no-op swaps). */
export function sameSwapFacts(left: SwapCardFacts, right: SwapCardFacts): boolean {
  if (left.kind !== right.kind || left.name !== right.name) return false;
  if (left.kind === 'land' && right.kind === 'land') {
    return left.entersTapped === right.entersTapped && sameManaSets(left.produces, right.produces);
  }
  if (left.kind === 'spell' && right.kind === 'spell') {
    return sameManaCost(left.cost, right.cost);
  }
  return false;
}

function canPayCost(cost: ManaCost, sources: readonly ReadonlySet<ManaColor>[], available: number): boolean {
  return concreteManaCosts(cost).some((variant) => costPayable(variant, sources, available));
}

function readCastabilityFacts(cards: readonly SwapCardFacts[], byTurn: number): CastabilityReading {
  const sources = cards.flatMap((card) => (card.kind === 'land' ? [card.produces] : []));
  const available = Math.min(byTurn, sources.length);
  let castable = false;
  let affordable = false;
  for (const card of cards) {
    if (card.kind !== 'spell' || card.cost === null) continue;
    if (manaValue(card.cost) <= available) affordable = true;
    if (canPayCost(card.cost, sources, available)) {
      castable = true;
      break;
    }
  }
  return { lands: sources.length, castable, colorBlocked: !castable && affordable };
}

function slotView(deck: readonly SwapCardFacts[], slot: number, swappedSlot: number): CardSlotView {
  const card = deck[slot];
  if (card === undefined) throw new Error(`missing card at slot ${String(slot)}`);
  return {
    slot,
    name: card.name,
    isLand: card.kind === 'land',
    entersTapped: card.kind === 'land' && card.entersTapped,
    isSwappedSlot: slot === swappedSlot,
  };
}

/**
 * Deterministic London mulligan bottoming heuristic: keep a healthy land count
 * toward 3 (for 6 cards) or 2 (for 5 cards), trimming redundant/tapped excess
 * lands when flooded and highest-MV spells otherwise.
 */
function chooseBottomIndices(
  deck: readonly SwapCardFacts[],
  handSlots: readonly number[],
  bottomCount: number,
): readonly number[] {
  if (bottomCount <= 0) return [];
  const targetSize = Math.max(0, handSlots.length - bottomCount);
  const desiredLands = targetSize >= 6 ? 3 : Math.min(2, targetSize);
  const remaining = handSlots.map((slot, handPos) => ({ slot, handPos, card: deck[slot]! }));
  const bottomed: number[] = [];

  for (let step = 0; step < bottomCount && remaining.length > 0; step += 1) {
    const lands = remaining.filter((entry) => entry.card.kind === 'land');
    const spells = remaining.filter((entry) => entry.card.kind === 'spell');
    let pick: (typeof remaining)[number];
    if (lands.length > desiredLands || spells.length === 0) {
      // Bottom redundant/tapped excess land first, preserving distinct colors.
      pick = [...lands].sort((left, right) => {
        const leftCard = left.card;
        const rightCard = right.card;
        if (leftCard.kind !== 'land' || rightCard.kind !== 'land') return 0;
        const coveredByOthers = (target: typeof left): number => {
          const targetCard = target.card;
          if (targetCard.kind !== 'land') return 0;
          const others = lands.filter((other) => other.handPos !== target.handPos);
          let covered = 0;
          for (const color of targetCard.produces) {
            if (others.some((other) => other.card.kind === 'land' && other.card.produces.has(color))) {
              covered += 1;
            }
          }
          return covered === targetCard.produces.size ? 1 : 0;
        };
        const covDiff = coveredByOthers(right) - coveredByOthers(left);
        if (covDiff !== 0) return covDiff;
        const tappedDiff = Number(rightCard.entersTapped) - Number(leftCard.entersTapped);
        if (tappedDiff !== 0) return tappedDiff;
        return right.handPos - left.handPos;
      })[0]!;
    } else {
      // Bottom highest mana-value spell first (tie-break by hand position descending).
      pick = [...spells].sort((left, right) => {
        const leftMv = left.card.kind === 'spell' && left.card.cost !== null ? manaValue(left.card.cost) : 7;
        const rightMv =
          right.card.kind === 'spell' && right.card.cost !== null ? manaValue(right.card.cost) : 7;
        if (rightMv !== leftMv) return rightMv - leftMv;
        return right.handPos - left.handPos;
      })[0]!;
    }
    bottomed.push(pick.slot);
    const removeAt = remaining.findIndex((entry) => entry.handPos === pick.handPos);
    remaining.splice(removeAt, 1);
  }
  return bottomed;
}

function spellColorCoverage(
  hand: readonly { readonly card: SwapCardFacts }[],
  sources: readonly ReadonlySet<ManaColor>[],
): number {
  let covered = 0;
  for (const entry of hand) {
    if (entry.card.kind !== 'spell' || entry.card.cost === null) continue;
    if (manaValue(entry.card.cost) > 4) continue;
    for (const color of COLORS) {
      if (entry.card.cost[color] > 0 && sources.some((source) => source.has(color))) covered += 1;
    }
  }
  return covered;
}

function evaluateTurns(
  deck: readonly SwapCardFacts[],
  keptSlots: readonly number[],
  drawSlots: readonly number[],
  onThePlay: boolean,
  swappedSlot: number,
): readonly TurnTrace[] {
  const hand: { readonly slot: number; readonly card: SwapCardFacts }[] = keptSlots.map((slot) => ({
    slot,
    card: deck[slot]!,
  }));
  const inPlayLands: ReadonlySet<ManaColor>[] = [];
  const traces: TurnTrace[] = [];

  for (let turn = 1 as 1 | 2 | 3; turn <= SWAP_HORIZON_TURNS; turn = (turn + 1) as 1 | 2 | 3) {
    const drawIndex = onThePlay ? turn - 2 : turn - 1;
    const drawnSlot = drawIndex >= 0 ? (drawSlots[drawIndex] ?? null) : null;
    if (drawnSlot !== null) {
      const drawnCard = deck[drawnSlot];
      if (drawnCard !== undefined) hand.push({ slot: drawnSlot, card: drawnCard });
    }

    const landCandidates = hand.filter((entry) => entry.card.kind === 'land');
    let chosenLand: { readonly slot: number; readonly card: SwapCardFacts } | null = null;
    let bestScore: readonly [number, number, number, number, number] | null = null;

    for (const candidate of landCandidates) {
      if (candidate.card.kind !== 'land') continue;
      const allSources = [...inPlayLands, candidate.card.produces];
      const untappedSources = candidate.card.entersTapped ? inPlayLands : allSources;
      const spells = hand.filter((entry) => entry.card.kind === 'spell' && entry.card.cost !== null);
      const castsOnCurve = spells.some(
        (entry) =>
          entry.card.kind === 'spell' &&
          entry.card.cost !== null &&
          manaValue(entry.card.cost) === turn &&
          canPayCost(entry.card.cost, untappedSources, untappedSources.length),
      )
        ? 1
        : 0;
      const castsAny = spells.some(
        (entry) =>
          entry.card.kind === 'spell' &&
          entry.card.cost !== null &&
          manaValue(entry.card.cost) <= turn &&
          canPayCost(entry.card.cost, untappedSources, untappedSources.length),
      )
        ? 1
        : 0;
      // When playing untapped unlocks nothing extra this turn, sequence the tapped land now.
      const tappedFirst = candidate.card.entersTapped ? 1 : 0;
      const coverage = spellColorCoverage(hand, allSources);
      const score: readonly [number, number, number, number, number] = [
        castsOnCurve,
        castsAny,
        tappedFirst,
        coverage,
        -candidate.slot,
      ];
      if (
        bestScore === null ||
        score[0] > bestScore[0] ||
        (score[0] === bestScore[0] && score[1] > bestScore[1]) ||
        (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] > bestScore[2]) ||
        (score[0] === bestScore[0] &&
          score[1] === bestScore[1] &&
          score[2] === bestScore[2] &&
          score[3] > bestScore[3]) ||
        (score[0] === bestScore[0] &&
          score[1] === bestScore[1] &&
          score[2] === bestScore[2] &&
          score[3] === bestScore[3] &&
          score[4] > bestScore[4])
      ) {
        bestScore = score;
        chosenLand = candidate;
      }
    }

    let enteredTapped = false;
    if (chosenLand !== null && chosenLand.card.kind === 'land') {
      inPlayLands.push(chosenLand.card.produces);
      enteredTapped = chosenLand.card.entersTapped;
      const removeAt = hand.findIndex((entry) => entry.slot === chosenLand.slot);
      if (removeAt >= 0) hand.splice(removeAt, 1);
    }

    const totalLands = inPlayLands.length;
    const untappedList = enteredTapped ? inPlayLands.slice(0, -1) : inPlayLands;
    const untappedSources = untappedList.length;

    const castableSpellNames: string[] = [];
    const onCurveSpellNames: string[] = [];
    const tappedBlockedSpellNames: string[] = [];
    const colorBlockedSpellNames: string[] = [];

    for (const entry of hand) {
      if (entry.card.kind !== 'spell' || entry.card.cost === null) continue;
      const mv = manaValue(entry.card.cost);
      if (mv > totalLands || mv > turn) continue;
      const payableNow = canPayCost(entry.card.cost, untappedList, untappedSources);
      if (payableNow) {
        castableSpellNames.push(entry.card.name);
        if (mv === turn) onCurveSpellNames.push(entry.card.name);
        continue;
      }
      const payableIfUntapped = canPayCost(entry.card.cost, inPlayLands, totalLands);
      if (enteredTapped && payableIfUntapped) {
        tappedBlockedSpellNames.push(entry.card.name);
      } else {
        colorBlockedSpellNames.push(entry.card.name);
      }
    }

    traces.push({
      turn,
      drawn: drawnSlot === null ? null : slotView(deck, drawnSlot, swappedSlot),
      playedLand: chosenLand === null ? null : slotView(deck, chosenLand.slot, swappedSlot),
      enteredTapped,
      totalLands,
      untappedSources,
      castableSpellNames,
      onCurveSpellNames,
      tappedBlockedSpellNames,
      colorBlockedSpellNames,
    });
  }

  return traces;
}

/**
 * Evaluates a single seed using the exact permutation array supplied for each
 * mulligan step so paired decks share identical card ordering on all other slots.
 */
function evaluateWithSequences(
  deck: readonly SwapCardFacts[],
  sequences: readonly (readonly number[])[],
  seed: string,
  onThePlay: boolean,
  swappedSlot: number,
): HandEvaluation {
  const firstOrder = sequences[0] ?? [];
  const firstSeven = firstOrder.slice(0, HAND_SIZE);
  const firstReading = readCastabilityFacts(
    firstSeven.map((slot) => deck[slot]!),
    CASTABLE_BY_TURN,
  );
  const firstBand = landsWantedFor(firstSeven.length, HAND_SIZE, MULLIGAN_CONFIG);
  const landShort = firstReading.lands < firstBand.min;
  const landFlood = firstReading.lands > firstBand.max;
  const keptOpeningSeven = !landShort && !landFlood && firstReading.castable;

  let chosenMulligans = 0;
  let chosenHandSlots: readonly number[] = firstSeven;
  let chosenBottomSlots: readonly number[] = [];
  let chosenKeptSlots: readonly number[] = firstSeven;
  let chosenDraws: readonly number[] = firstOrder.slice(HAND_SIZE, HAND_SIZE + SWAP_HORIZON_TURNS);

  for (let m = 0; m <= MULLIGAN_CONFIG.maximumMulligans; m += 1) {
    const order = sequences[m] ?? [];
    const handSlots = order.slice(0, HAND_SIZE);
    const bottomSlots = chooseBottomIndices(deck, handSlots, m);
    const bottomSet = new Set(bottomSlots);
    const keptSlots = handSlots.filter((slot) => !bottomSet.has(slot));
    const reading = readCastabilityFacts(
      keptSlots.map((slot) => deck[slot]!),
      CASTABLE_BY_TURN,
    );
    const band = landsWantedFor(keptSlots.length, HAND_SIZE, MULLIGAN_CONFIG);
    const keepable = reading.lands >= band.min && reading.lands <= band.max && reading.castable;
    chosenMulligans = m;
    chosenHandSlots = handSlots;
    chosenBottomSlots = bottomSlots;
    chosenKeptSlots = keptSlots;
    chosenDraws = order.slice(HAND_SIZE, HAND_SIZE + SWAP_HORIZON_TURNS);
    if (keepable || m === MULLIGAN_CONFIG.maximumMulligans) break;
  }

  const turns = evaluateTurns(deck, chosenKeptSlots, chosenDraws, onThePlay, swappedSlot);
  const turn3 = turns[SWAP_HORIZON_TURNS - 1];
  const onCurveTurns = turns.filter((trace) => trace.onCurveSpellNames.length > 0).length;
  const tappedDelay = turns.some((trace) => trace.tappedBlockedSpellNames.length > 0);
  // Early color failure is strictly separated from land-short hands: the player
  // must have reached at least `minimumLands` lands by turn 3 and hold an
  // affordable spell (MV <= totalLands <= 3) that cannot be cast even ignoring
  // tapped tempo.
  const earlyColorFailure =
    turn3 !== undefined &&
    turn3.totalLands >= MULLIGAN_CONFIG.minimumLands &&
    turn3.castableSpellNames.length === 0 &&
    turn3.tappedBlockedSpellNames.length === 0 &&
    turn3.colorBlockedSpellNames.length > 0;

  return {
    seed,
    mulligans: chosenMulligans,
    initialSeven: chosenHandSlots.map((slot) => slotView(deck, slot, swappedSlot)),
    keptCards: chosenKeptSlots.map((slot) => slotView(deck, slot, swappedSlot)),
    bottomedCards: chosenBottomSlots.map((slot) => slotView(deck, slot, swappedSlot)),
    keptOpeningSeven,
    landShort,
    landFlood,
    earlyColorFailure,
    tappedDelay,
    onCurveByT3: onCurveTurns > 0,
    onCurveTurns,
    turns,
  };
}

/** Evaluates a single deck and seed standalone (mirrors `compareSwap`). */
export function evaluateHand(
  deck: readonly SwapCardFacts[],
  seed: string,
  onThePlay = true,
  swappedSlot = -1,
): HandEvaluation {
  const sequences = Array.from({ length: MULLIGAN_CONFIG.maximumMulligans + 1 }, (_, m) =>
    shuffleSequence(deck.length, seed, m),
  );
  return evaluateWithSequences(deck, sequences, seed, onThePlay, swappedSlot);
}

/** Exact two-sided McNemar binomial test over discordant pairs `(gained, lost)`. */
export function exactMcNemarPValue(gained: number, lost: number): number {
  const n = gained + lost;
  if (n === 0) return 1;
  const logFact: number[] = [0];
  for (let i = 1; i <= n; i += 1) {
    logFact.push((logFact[i - 1] ?? 0) + Math.log(i));
  }
  const kMax = Math.min(gained, lost);
  const logN = logFact[n] ?? 0;
  const logHalf = Math.log(0.5);
  let tail = 0;
  for (let k = 0; k <= kMax; k += 1) {
    tail += Math.exp(logN - (logFact[k] ?? 0) - (logFact[n - k] ?? 0) + n * logHalf);
  }
  return Math.min(1, 2 * tail);
}

function binaryMetric(
  key: string,
  label: string,
  beforeFlags: readonly boolean[],
  afterFlags: readonly boolean[],
): PairedBinaryMetric {
  const n = beforeFlags.length;
  let beforeCount = 0;
  let afterCount = 0;
  let gained = 0;
  let lost = 0;
  for (let i = 0; i < n; i += 1) {
    const b = beforeFlags[i] === true;
    const a = afterFlags[i] === true;
    if (b) beforeCount += 1;
    if (a) afterCount += 1;
    if (!b && a) gained += 1;
    else if (b && !a) lost += 1;
  }
  const discordant = gained + lost;
  const beforeRate = n === 0 ? 0 : beforeCount / n;
  const afterRate = n === 0 ? 0 : afterCount / n;
  const delta = afterRate - beforeRate;
  const se = n === 0 ? 0 : Math.sqrt(Math.max(0, discordant - ((gained - lost) * (gained - lost)) / n)) / n;
  const pValue = exactMcNemarPValue(gained, lost);
  const verdict: PairedVerdict =
    discordant === 0 ? 'identical' : discordant >= 10 && pValue < 0.05 ? 'clear' : 'noisy';
  return {
    key,
    label,
    beforeCount,
    afterCount,
    beforeRate,
    afterRate,
    delta,
    gained,
    lost,
    discordant,
    ciLow: delta - Z_95 * se,
    ciHigh: delta + Z_95 * se,
    pValue,
    verdict,
  };
}

function meanMetric(
  key: string,
  label: string,
  beforeValues: readonly number[],
  afterValues: readonly number[],
): PairedMeanMetric {
  const n = beforeValues.length;
  if (n === 0) {
    return {
      key,
      label,
      beforeMean: 0,
      afterMean: 0,
      delta: 0,
      discordant: 0,
      ciLow: 0,
      ciHigh: 0,
      verdict: 'identical',
    };
  }
  let beforeSum = 0;
  let afterSum = 0;
  let discordant = 0;
  const diffs: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const b = beforeValues[i] ?? 0;
    const a = afterValues[i] ?? 0;
    beforeSum += b;
    afterSum += a;
    const d = a - b;
    if (d !== 0) discordant += 1;
    diffs.push(d);
  }
  const beforeMean = beforeSum / n;
  const afterMean = afterSum / n;
  const delta = afterMean - beforeMean;
  const variance = n <= 1 ? 0 : diffs.reduce((acc, d) => acc + (d - delta) * (d - delta), 0) / (n - 1);
  const se = Math.sqrt(variance / n);
  const ciLow = delta - Z_95 * se;
  const ciHigh = delta + Z_95 * se;
  const verdict: PairedVerdict =
    discordant === 0 ? 'identical' : discordant >= 10 && (ciLow > 0 || ciHigh < 0) ? 'clear' : 'noisy';
  return { key, label, beforeMean, afterMean, delta, discordant, ciLow, ciHigh, verdict };
}

function classifyOutcome(
  before: HandEvaluation,
  after: HandEvaluation,
): {
  readonly verdict: SeedOutcomeKind;
  readonly reasons: readonly string[];
} {
  const reasons: string[] = [];
  let score = 0;

  if (before.earlyColorFailure && !after.earlyColorFailure) {
    reasons.push('Fixed T3 color failure');
    score += 4;
  } else if (!before.earlyColorFailure && after.earlyColorFailure) {
    reasons.push('Introduced T3 color failure');
    score -= 4;
  }

  if (!before.keptOpeningSeven && after.keptOpeningSeven) {
    reasons.push('Kept opening 7');
    score += 3;
  } else if (before.keptOpeningSeven && !after.keptOpeningSeven) {
    reasons.push('Forced mulligan');
    score -= 3;
  }

  if (after.onCurveTurns > before.onCurveTurns) {
    reasons.push(`On-curve turns ${String(before.onCurveTurns)} → ${String(after.onCurveTurns)}`);
    score += 2 * (after.onCurveTurns - before.onCurveTurns);
  } else if (after.onCurveTurns < before.onCurveTurns) {
    reasons.push(`On-curve turns ${String(before.onCurveTurns)} → ${String(after.onCurveTurns)}`);
    score -= 2 * (before.onCurveTurns - after.onCurveTurns);
  }

  if (before.tappedDelay && !after.tappedDelay) {
    reasons.push('Avoided tapped-land delay');
    score += 1;
  } else if (!before.tappedDelay && after.tappedDelay) {
    const delayedTurn = after.turns.find((trace) => trace.tappedBlockedSpellNames.length > 0)?.turn;
    reasons.push(
      delayedTurn === undefined ? 'Delayed by tapped land' : `Delayed T${String(delayedTurn)} (tapped land)`,
    );
    score -= 1;
  }

  if (before.landShort && !after.landShort) {
    reasons.push('No longer land-short');
    score += 2;
  } else if (!before.landShort && after.landShort) {
    reasons.push('Became land-short');
    score -= 2;
  }

  if (score > 0) return { verdict: 'helped', reasons };
  if (score < 0) return { verdict: 'hurt', reasons };
  if (reasons.length > 0) return { verdict: 'same', reasons };
  return { verdict: 'same', reasons: [] };
}

/**
 * Compares `before` against replacing `outSlot` with `inCard` over `sampleSize`
 * paired seeds using identical slot-paired shuffle permutations.
 */
export function compareSwap(input: SwapComparisonInput): SwapComparisonReport {
  const sampleSize = input.sampleSize ?? DEFAULT_SWAP_SAMPLE_SIZE;
  const onThePlay = input.onThePlay ?? true;
  const outCard = input.before[input.outSlot];
  if (outCard === undefined) {
    throw new Error(`compareSwap: no card at slot ${String(input.outSlot)}`);
  }
  const after = pairedDeckAfterSwap(input.before, input.outSlot, input.inCard);
  const identical = sameSwapFacts(outCard, input.inCard);

  const outcomes: PairedSeedOutcome[] = [];
  const helpedSeeds: PairedSeedOutcome[] = [];
  const hurtSeeds: PairedSeedOutcome[] = [];
  let helpedTotal = 0;
  let hurtTotal = 0;
  let sameTotal = 0;

  for (let i = 0; i < sampleSize; i += 1) {
    const seed = swapSeedFor(input.baseSeed, i);
    // Exact slot-paired shuffle: compute the permutation list ONCE per seed.
    const sequences = Array.from({ length: MULLIGAN_CONFIG.maximumMulligans + 1 }, (_, m) =>
      shuffleSequence(input.before.length, seed, m),
    );
    const beforeEval = evaluateWithSequences(input.before, sequences, seed, onThePlay, input.outSlot);
    const afterEval = identical
      ? beforeEval
      : evaluateWithSequences(after, sequences, seed, onThePlay, input.outSlot);
    const { verdict, reasons } = identical
      ? { verdict: 'same' as const, reasons: [] as const }
      : classifyOutcome(beforeEval, afterEval);
    const outcome: PairedSeedOutcome = {
      index: i,
      seed,
      verdict,
      reasons,
      before: beforeEval,
      after: afterEval,
    };
    outcomes.push(outcome);
    if (verdict === 'helped') {
      helpedTotal += 1;
      if (helpedSeeds.length < MAX_SURFACED_SEEDS) helpedSeeds.push(outcome);
    } else if (verdict === 'hurt') {
      hurtTotal += 1;
      if (hurtSeeds.length < MAX_SURFACED_SEEDS) hurtSeeds.push(outcome);
    } else {
      sameTotal += 1;
    }
  }

  return {
    sampleSize,
    baseSeed: input.baseSeed,
    onThePlay,
    castableByTurn: CASTABLE_BY_TURN,
    minimumLands: MULLIGAN_CONFIG.minimumLands,
    maximumLands: MULLIGAN_CONFIG.maximumLands,
    maximumMulligans: MULLIGAN_CONFIG.maximumMulligans,
    outSlot: input.outSlot,
    outName: outCard.name,
    inName: input.inCard.name,
    identical,
    keepRate: binaryMetric(
      'keep',
      'Keep opening 7',
      outcomes.map((o) => o.before.keptOpeningSeven),
      outcomes.map((o) => o.after.keptOpeningSeven),
    ),
    landShortRate: binaryMetric(
      'landShort',
      `Land-short (<${String(MULLIGAN_CONFIG.minimumLands)} lands)`,
      outcomes.map((o) => o.before.landShort),
      outcomes.map((o) => o.after.landShort),
    ),
    earlyColorFailureRate: binaryMetric(
      'colorFailure',
      'Early color failure (T3, enough lands)',
      outcomes.map((o) => o.before.earlyColorFailure),
      outcomes.map((o) => o.after.earlyColorFailure),
    ),
    tappedDelayRate: binaryMetric(
      'tappedDelay',
      'Tapped-land delay (T1–3)',
      outcomes.map((o) => o.before.tappedDelay),
      outcomes.map((o) => o.after.tappedDelay),
    ),
    onCurveRate: binaryMetric(
      'onCurve',
      'On-curve play (T1–3, tapped-aware)',
      outcomes.map((o) => o.before.onCurveByT3),
      outcomes.map((o) => o.after.onCurveByT3),
    ),
    onCurveTurns: meanMetric(
      'onCurveTurns',
      'Avg on-curve turns (0–3)',
      outcomes.map((o) => o.before.onCurveTurns),
      outcomes.map((o) => o.after.onCurveTurns),
    ),
    avgKeptCards: meanMetric(
      'avgKeptCards',
      'Avg kept cards (after mulligans)',
      outcomes.map((o) => o.before.keptCards.length),
      outcomes.map((o) => o.after.keptCards.length),
    ),
    helpedSeeds,
    hurtSeeds,
    helpedTotal,
    hurtTotal,
    sameTotal,
    outcomes,
  };
}
