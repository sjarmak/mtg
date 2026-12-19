/**
 * Momir Basic pool valuation, land-target, and color-diversity helpers.
 *
 * A Momir pool is a fixed readonly array of creature cards for the lifetime of
 * a game, so per-MV expected creature values are memoized in a `WeakMap` keyed
 * by the pool reference.
 */
import type { Card, Color } from '@mtg/dsl';
import { cardManaValue, COLORS } from '@mtg/dsl';
import type { Action, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  availableMana,
  creaturesControlledBy,
  currentActivatedAbilityAt,
  landsControlledBy,
  opponentOf,
  powerOf,
  tryObject,
} from '@mtg/kernel';
import { manaValue } from '@mtg/dsl';
import { DEFAULT_GREEDY_CONFIG } from '../config';
import { printedCreatureValue } from '../evaluate';

type MomirAction = Extract<Action, { type: 'activateMomir' }>;

export interface MomirMvStats {
  readonly count: number;
  readonly expectedValue: number;
}

export interface MomirPoolStats {
  readonly byMv: ReadonlyMap<number, MomirMvStats>;
  readonly populatedMvs: readonly number[];
  readonly maxPoolMv: number;
  readonly targetLands: number;
}

/**
 * Classic Momir instant-loss or catastrophic-ETB creatures whose printed P/T
 * looks attractive to a static evaluator but loses the game on resolution.
 */
const MOMIR_TRAP_NAMES = new Set<string>(['Phage the Untouchable', 'Leveler', 'Eater of Days']);

const MOMIR_TRAP_PENALTY = 200;
const DEFAULT_MAX_TARGET_LANDS = 8;

const poolStatsCache = new WeakMap<readonly Card[], MomirPoolStats>();

function isCatastrophicMomirTrap(card: Card): boolean {
  if (MOMIR_TRAP_NAMES.has(card.name)) return true;
  for (const ability of card.abilities) {
    if (ability.kind !== 'triggered' || ability.condition !== 'selfEnters') continue;
    for (const effect of ability.effects) {
      if (effect.kind === 'loseGame') return true;
    }
  }
  return false;
}

/** Expected value of a single creature rolled from the Momir pool. */
export function momirCardValue(card: Card): number {
  const base = printedCreatureValue(DEFAULT_GREEDY_CONFIG.cast, card);
  return isCatastrophicMomirTrap(card) ? base - MOMIR_TRAP_PENALTY : base;
}

function computePoolStats(pool: readonly Card[]): MomirPoolStats {
  const sums = new Map<number, { sum: number; count: number }>();
  for (const card of pool) {
    if (card.kind !== 'creature') continue;
    const mv = cardManaValue(card);
    const entry = sums.get(mv) ?? { sum: 0, count: 0 };
    entry.sum += momirCardValue(card);
    entry.count += 1;
    sums.set(mv, entry);
  }
  const byMv = new Map<number, MomirMvStats>();
  const populatedMvs: number[] = [];
  for (const [mv, { sum, count }] of sums) {
    byMv.set(mv, { count, expectedValue: sum / count });
    populatedMvs.push(mv);
  }
  populatedMvs.sort((a, b) => a - b);
  const maxPoolMv = populatedMvs.at(-1) ?? 0;

  let targetLands = 0;
  let bestTargetEv = Number.NEGATIVE_INFINITY;
  for (const mv of populatedMvs) {
    if (mv > DEFAULT_MAX_TARGET_LANDS) break;
    const stats = byMv.get(mv);
    if (stats === undefined) continue;
    if (stats.expectedValue >= bestTargetEv) {
      bestTargetEv = stats.expectedValue;
      targetLands = mv;
    }
  }
  if (targetLands === 0 && maxPoolMv > 0) {
    targetLands = Math.min(DEFAULT_MAX_TARGET_LANDS, maxPoolMv);
  }

  return { byMv, populatedMvs, maxPoolMv, targetLands };
}

/** Memoized per-MV expected creature quality for a Momir pool. */
export function momirPoolStats(pool: readonly Card[]): MomirPoolStats {
  const cached = poolStatsCache.get(pool);
  if (cached !== undefined) return cached;
  const computed = computePoolStats(pool);
  poolStatsCache.set(pool, computed);
  return computed;
}

/** Target land count to reach before holding single-card hands for Momir activations. */
export function momirTargetLands(pool: readonly Card[]): number {
  return momirPoolStats(pool).targetLands;
}

/**
 * True when climbing above `currentLands` unlocks a populated MV with strictly
 * higher expected creature value than the best MV available at `<= currentLands`.
 */
export function shouldClimbPastTarget(pool: readonly Card[], currentLands: number): boolean {
  const stats = momirPoolStats(pool);
  let bestAtOrBelow = Number.NEGATIVE_INFINITY;
  let bestAbove = Number.NEGATIVE_INFINITY;
  for (const mv of stats.populatedMvs) {
    const ev = stats.byMv.get(mv)?.expectedValue;
    if (ev === undefined) continue;
    if (mv <= currentLands) {
      if (ev > bestAtOrBelow) bestAtOrBelow = ev;
    } else if (ev > bestAbove) {
      bestAbove = ev;
    }
  }
  return bestAbove > bestAtOrBelow;
}

/**
 * Picks the legal populated `option.x >= minX` with the highest expected
 * creature value in `pool` (breaking ties in favor of higher `x`).
 */
export function bestMomirX(pool: readonly Card[], options: readonly MomirAction[], minX = 0): number | null {
  const stats = momirPoolStats(pool);
  let bestX: number | null = null;
  let bestEv = Number.NEGATIVE_INFINITY;
  for (const option of options) {
    if (option.x < minX) continue;
    const mvStats = stats.byMv.get(option.x);
    if (mvStats === undefined) continue;
    if (
      bestX === null ||
      mvStats.expectedValue > bestEv ||
      (mvStats.expectedValue === bestEv && option.x > bestX)
    ) {
      bestX = option.x;
      bestEv = mvStats.expectedValue;
    }
  }
  return bestX;
}

/** Count of lands controlled by `player` that can produce each WUBRG color. */
export function controlledColorCounts(state: GameState, player: PlayerId): Record<Color, number> {
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const land of landsControlledBy(state, player)) {
    if (land.card.kind !== 'land') continue;
    for (const color of land.card.producesMana) {
      if (color !== 'C') counts[color] += 1;
    }
  }
  return counts;
}

/**
 * Score for playing `card` as a land drop in Momir: prioritize 5-color WUBRG
 * diversity (0 controlled first, then fewest copies).
 */
export function momirLandPlayScore(counts: Readonly<Record<Color, number>>, card: Card): number {
  if (card.kind !== 'land') return 0;
  let score = 0;
  for (const color of card.producesMana) {
    if (color === 'C') continue;
    const count = counts[color];
    score += count === 0 ? 100 : -count * 10;
  }
  return score;
}

/**
 * Score for discarding `oid` to Momir: higher means more expendable.
 * Prefers discarding lands whose colors are already represented on the
 * battlefield (especially with multiple copies) or duplicated in hand, while
 * protecting the sole copy in hand of an unrepresented WUBRG color.
 */
export function momirDiscardScore(
  state: GameState,
  _player: PlayerId,
  oid: ObjectId,
  controlledColors: Readonly<Record<Color, number>>,
  handColorCounts: Readonly<Record<Color, number>>,
): number {
  const card = tryObject(state, oid)?.card;
  if (card === undefined) return 0;
  if (card.kind !== 'land') return -50;
  let score = 0;
  let hasColor = false;
  for (const color of COLORS) {
    if (!card.producesMana.includes(color)) continue;
    hasColor = true;
    const onBoard = controlledColors[color];
    const inHand = handColorCounts[color];
    if (onBoard === 0) {
      // Protect the last copy in hand of a missing color; a duplicate is safer to pitch.
      score += inHand > 1 ? 10 : -100;
    } else {
      score += 40 + onBoard * 10 + (inHand - 1) * 5;
    }
  }
  return hasColor ? score : 20;
}

const POST_MAIN_STEPS = new Set<string>(['endStep', 'cleanup']);

/**
 * How much mana to reserve for this turn's Momir activation on `player`'s own
 * turn before Momir has been activated. Returns `0` when Momir is not active,
 * already used this turn, it is not `player`'s turn, we are past the last main
 * phase, or the seat does not intend to activate Momir this turn.
 */
export function plannedMomirManaReserve(state: GameState, player: PlayerId): number {
  const momir = state.momir;
  if (momir === undefined) return 0;
  if (state.turn.active !== player) return 0;
  if (momir.lastActivationTurn === state.turn.number) return 0;
  if (POST_MAIN_STEPS.has(state.turn.step)) return 0;

  const stats = momirPoolStats(momir.pool);
  if (stats.populatedMvs.length === 0) return 0;

  const hand = state.players[player].hand;
  const lands = landsControlledBy(state, player).length;
  const target = stats.targetLands;
  const hasLandInHand = hand.some((oid) => tryObject(state, oid)?.card.kind === 'land');
  const plansLandDrop = state.turn.landsPlayed === 0 && hasLandInHand && lands < target;
  const projectedLands = lands + (plansLandDrop ? 1 : 0);
  const projectedHand = hand.length - (plansLandDrop ? 1 : 0);
  if (projectedHand < 1) return 0;

  const economyMet = projectedHand + projectedLands >= target + 1;
  const opp = opponentOf(player);
  const myCreatures = creaturesControlledBy(state, player);
  let oppPower = 0;
  for (const creature of creaturesControlledBy(state, opp)) {
    oppPower += Math.max(0, powerOf(state, creature.oid));
  }
  const myLife = state.players[player].life;
  const desperate = oppPower > 0 && myLife <= oppPower * 3;
  const underPressure = oppPower >= 3 && myCreatures.length === 0;
  if (!economyMet && !desperate && !underPressure) return 0;

  const minX = desperate ? 1 : Math.min(2, stats.maxPoolMv);
  let bestX = 0;
  let bestEv = Number.NEGATIVE_INFINITY;
  for (const mv of stats.populatedMvs) {
    if (mv < minX || mv > projectedLands) continue;
    const ev = stats.byMv.get(mv)?.expectedValue;
    if (ev === undefined) continue;
    if (ev > bestEv || (ev === bestEv && mv > bestX)) {
      bestEv = ev;
      bestX = mv;
    }
  }
  return bestX;
}

/**
 * True when paying for `option` would spend mana needed for this turn's
 * planned Momir activation.
 */
export function stealsMomirMana(
  state: GameState,
  player: PlayerId,
  option: Extract<Action, { type: 'activateAbility' }>,
): boolean {
  const reserve = plannedMomirManaReserve(state, player);
  if (reserve <= 0) return false;
  const ability = currentActivatedAbilityAt(state, option.oid, option.abilityIndex);
  if (ability === undefined) return false;
  const costMana = manaValue(ability.cost.mana) + (option.x ?? 0) * (ability.cost.mana.xSymbols ?? 1);
  if (costMana <= 0) return false;
  const lands = landsControlledBy(state, player).length;
  const target = momirTargetLands(state.momir!.pool);
  const hasLandInHand = state.players[player].hand.some((oid) => tryObject(state, oid)?.card.kind === 'land');
  const extraLand = state.turn.landsPlayed === 0 && hasLandInHand && lands < target ? 1 : 0;
  return availableMana(state, player) + extraLand - costMana < reserve;
}
