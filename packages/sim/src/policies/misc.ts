/**
 * The two small decisions: damage-assignment order and cleanup discard.
 */
import { cardManaValue } from '@mtg/dsl';
import type { AttackerOrdering, Block, BlockerOrdering, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  availableMana,
  freeCastFromHandPermissionApplies,
  getObject,
  hasKeyword,
  hasKeywordAbility,
  hasQuickEmblem,
  lethalDamageFor,
  powerOf,
} from '@mtg/kernel';
import type { CastPolicyConfig, DiscardPolicyConfig } from '../config';
import { DEFAULT_GREEDY_CONFIG } from '../config';
import { boardCreatureValue } from '../evaluate';

const MAX_EXACT_KILL_SUBSET = 12;
const VALUE_EPSILON = 1e-9;

interface DamageRecipient {
  readonly oid: ObjectId;
  readonly lethal: number;
  readonly indestructible: boolean;
  readonly value: number;
}

function compareByValueThenLethal(a: DamageRecipient, b: DamageRecipient): number {
  const valueDiff = b.value - a.value;
  if (Math.abs(valueDiff) > VALUE_EPSILON) return valueDiff;
  const lethalDiff = a.lethal - b.lethal;
  if (lethalDiff !== 0) return lethalDiff;
  return a.oid.localeCompare(b.oid);
}

function selectExactKillSubset(
  candidates: readonly DamageRecipient[],
  budget: number,
): ReadonlySet<ObjectId> {
  let bestMask = 0;
  let bestValue = 0;
  let bestCount = 0;
  let bestCost = 0;

  const limit = 1 << candidates.length;
  for (let mask = 1; mask < limit; mask++) {
    let cost = 0;
    let value = 0;
    let count = 0;
    for (let i = 0; i < candidates.length; i++) {
      if ((mask & (1 << i)) === 0) continue;
      const item = candidates[i];
      if (item === undefined) continue;
      cost += item.lethal;
      if (cost > budget) break;
      value += item.value;
      count++;
    }
    if (cost > budget) continue;

    const betterValue = value > bestValue + VALUE_EPSILON;
    const tiedValue = Math.abs(value - bestValue) <= VALUE_EPSILON;
    const betterCount = tiedValue && count > bestCount;
    const betterCost = tiedValue && count === bestCount && cost < bestCost;
    if (betterValue || betterCount || betterCost) {
      bestMask = mask;
      bestValue = value;
      bestCount = count;
      bestCost = cost;
    }
  }

  const chosen = new Set<ObjectId>();
  for (let i = 0; i < candidates.length; i++) {
    if ((bestMask & (1 << i)) === 0) continue;
    const item = candidates[i];
    if (item !== undefined) chosen.add(item.oid);
  }
  return chosen;
}

function selectGreedyKillSubset(
  candidates: readonly DamageRecipient[],
  budget: number,
): ReadonlySet<ObjectId> {
  const ranked = [...candidates].sort((a, b) => {
    const ratioDiff = b.value / Math.max(1, b.lethal) - a.value / Math.max(1, a.lethal);
    if (Math.abs(ratioDiff) > VALUE_EPSILON) return ratioDiff;
    return compareByValueThenLethal(a, b);
  });
  const chosen = new Set<ObjectId>();
  let spent = 0;
  for (const item of ranked) {
    if (spent + item.lethal > budget) continue;
    spent += item.lethal;
    chosen.add(item.oid);
  }
  return chosen;
}

/**
 * Orders opposing creatures in a multi-block so lethal damage kills the highest
 * total `boardCreatureValue` achievable within `source`'s damage budget, with
 * the most valuable kill placed first in case combat tricks intervene.
 */
function orderDamageRecipients(
  state: GameState,
  source: ObjectId,
  recipients: readonly ObjectId[],
  castConfig: CastPolicyConfig,
): readonly ObjectId[] {
  if (recipients.length <= 1) return [...recipients];

  const deathtouch = hasKeyword(state, source, 'deathtouch');
  const budget =
    Math.max(0, powerOf(state, source)) * (hasKeywordAbility(state, source, 'doubleStrike') ? 2 : 1);

  const items: DamageRecipient[] = recipients.map((oid) => {
    const indestructible = hasKeywordAbility(state, oid, 'indestructible');
    return {
      oid,
      lethal: Math.max(0, lethalDamageFor(state, oid, deathtouch)),
      indestructible,
      value: indestructible ? 0 : boardCreatureValue(castConfig, state, oid),
    };
  });

  const killable = items.filter((item) => !item.indestructible && item.lethal <= budget);
  const chosenIds =
    killable.length <= MAX_EXACT_KILL_SUBSET
      ? selectExactKillSubset(killable, budget)
      : selectGreedyKillSubset(killable, budget);

  const killed = items.filter((item) => chosenIds.has(item.oid)).sort(compareByValueThenLethal);
  const remaining = items
    .filter((item) => !chosenIds.has(item.oid))
    .sort((a, b) => {
      if (a.indestructible !== b.indestructible) return a.indestructible ? 1 : -1;
      return compareByValueThenLethal(a, b);
    });

  return [...killed, ...remaining].map((item) => item.oid);
}

/**
 * Damage-assignment order for multi-blocked attackers: maximize killed board value.
 */
export function chooseBlockerOrder(
  state: GameState,
  blocks: readonly Block[],
  castConfig: CastPolicyConfig = DEFAULT_GREEDY_CONFIG.cast,
): readonly BlockerOrdering[] {
  return blocks.map((block) => ({
    attacker: block.attacker,
    blockers: orderDamageRecipients(state, block.attacker, block.blockers, castConfig),
  }));
}

/**
 * Damage-assignment order for multi-blocking defenders: maximize killed board value.
 */
export function chooseAttackerOrder(
  state: GameState,
  blocks: readonly AttackerOrdering[],
  castConfig: CastPolicyConfig = DEFAULT_GREEDY_CONFIG.cast,
): readonly AttackerOrdering[] {
  return blocks.map((block) => ({
    blocker: block.blocker,
    attackers: orderDamageRecipients(state, block.blocker, block.attackers, castConfig),
  }));
}

/** The most expensive thing in hand; what the land count is still climbing toward. */
function highestCostInHand(state: GameState, hand: readonly ObjectId[]): number {
  let highest = 0;
  for (const oid of hand) {
    const card = getObject(state, oid).card;
    if (card.kind === 'land') continue;
    highest = Math.max(highest, cardManaValue(card));
  }
  return highest;
}

/**
 * Keep value of a card in hand at cleanup. A spell is worth its mana value,
 * discounted hard by how far out of reach it still is, so a stranded bomb goes
 * before a castable cheap card. A land is worth keeping while the hand still
 * has something we cannot pay for, and close to nothing once it does not.
 *
 * A spell we can cast this turn never falls below `castableSpellFloor`, because
 * mana value stops standing in for worth at zero: a free spell scored 0 and was
 * pitched ahead of a land the hand had already established it did not need.
 */
function keepValue(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  hand: readonly ObjectId[],
  config: DiscardPolicyConfig,
): number {
  const card = getObject(state, oid).card;
  const freeFromHand = freeCastFromHandPermissionApplies(state, player);
  const reach = availableMana(state, player) + (hasQuickEmblem(state, 'treasure-per-upkeep') ? 1 : 0);
  if (card.kind === 'land') {
    if (freeFromHand) return config.surplusLandKeepValue;
    return highestCostInHand(state, hand) > reach ? config.landKeepValue : config.surplusLandKeepValue;
  }
  const cost = cardManaValue(card);
  if (freeFromHand) return Math.max(cost, config.castableSpellFloor);
  const shortfall = Math.max(0, cost - reach);
  if (shortfall > 0) return cost - shortfall * config.uncastablePenalty;
  return Math.max(cost, config.castableSpellFloor);
}

/** The `count` least valuable cards in hand, deterministically ordered. */
export function chooseDiscards(
  state: GameState,
  player: PlayerId,
  hand: readonly ObjectId[],
  count: number,
  config: DiscardPolicyConfig,
): readonly ObjectId[] {
  if (count <= 0) return [];
  const ranked = [...hand].sort((a, b) => {
    const delta = keepValue(state, player, a, hand, config) - keepValue(state, player, b, hand, config);
    return delta !== 0 ? delta : a.localeCompare(b);
  });
  return ranked.slice(0, count);
}
