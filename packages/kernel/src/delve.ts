import { type Card, type ManaCost } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { canPay } from './mana';
import type { GameState } from './state';
import { tryObject } from './zones';

/** CR 702.66a: only the caster's own graveyard pays, and never the spell being cast. */
function inGraveyard(
  state: GameState,
  player: PlayerId,
  castOid: ObjectId | undefined,
  oid: ObjectId,
): boolean {
  return (
    oid !== castOid &&
    state.players[player].graveyard.includes(oid) &&
    tryObject(state, oid)?.zone === 'graveyard'
  );
}

/** Number of graveyard cards `player` may exile to pay Delve for `castOid` (CR 702.66a). */
export function delveFodderCount(state: GameState, player: PlayerId, castOid?: ObjectId): number {
  let count = 0;
  for (const oid of state.players[player].graveyard) {
    if (inGraveyard(state, player, castOid, oid)) count += 1;
  }
  return count;
}

/**
 * The residual cost after the exiled cards pay for generic mana, or null when the choice is illegal.
 * Each card pays for {1} and only generic mana can be paid this way (CR 702.66a).
 */
export function costAfterDelve(
  state: GameState,
  player: PlayerId,
  castOid: ObjectId,
  cost: ManaCost,
  exiled: readonly ObjectId[],
): ManaCost | null {
  if (new Set(exiled).size !== exiled.length) return null;
  if (exiled.length > cost.generic) return null;
  if (!exiled.every((oid) => inGraveyard(state, player, castOid, oid))) return null;
  return { ...cost, generic: cost.generic - exiled.length };
}

/**
 * Every payable choice of graveyard cards, fewest cards first, up to the action budget.
 *
 * Cards with the same printed identity are interchangeable, so a choice is a count per identity
 * rather than a subset of objects; the earliest-listed cards of that identity stand for it.
 */
export function delvePayments(
  state: GameState,
  player: PlayerId,
  castOid: ObjectId,
  cost: ManaCost,
  cap: number,
  card: Card,
  excludedSources: readonly ObjectId[] = [],
): { readonly items: readonly (readonly ObjectId[])[]; readonly complete: boolean } {
  const groups = new Map<string, ObjectId[]>();
  for (const oid of state.players[player].graveyard) {
    if (!inGraveyard(state, player, castOid, oid)) continue;
    const identity = tryObject(state, oid)?.card.id;
    if (identity === undefined) continue;
    groups.set(identity, [...(groups.get(identity) ?? []), oid]);
  }
  const lists = [...groups.values()];
  const suffix = new Array<number>(lists.length + 1).fill(0);
  for (let index = lists.length - 1; index >= 0; index -= 1) {
    suffix[index] = suffix[index + 1]! + lists[index]!.length;
  }
  const most = Math.min(cost.generic, suffix[0]!);
  const items: (readonly ObjectId[])[] = [];
  let budget = Math.max(512, cap * 32);
  let complete = true;
  const search = (group: number, left: number, chosen: readonly ObjectId[]): void => {
    if (!complete) return;
    if (left === 0) {
      if (items.length >= cap) {
        complete = false;
        return;
      }
      items.push(chosen);
      return;
    }
    if (budget-- <= 0 || items.length >= cap) {
      complete = false;
      return;
    }
    const list = lists[group];
    if (list === undefined || suffix[group]! < left) return;
    const maxTake = Math.min(left, list.length);
    const minTake = Math.max(0, left - suffix[group + 1]!);
    for (let take = maxTake; take >= minTake; take -= 1) {
      search(group + 1, left - take, take === 0 ? chosen : [...chosen, ...list.slice(0, take)]);
      if (!complete) return;
    }
  };
  for (let count = 0; count <= most && complete; count += 1) {
    // Payability depends only on how many generic pips are paid, not which graveyard cards pay them.
    // Skipping unpayable counts up front prevents large graveyards from exhausting the search budget
    // before reaching the minimum payable Delve count.
    if (!canPay(state, player, { ...cost, generic: cost.generic - count }, excludedSources, card)) continue;
    search(0, count, []);
  }
  return { items, complete };
}
