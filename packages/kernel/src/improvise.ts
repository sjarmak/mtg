import { printedCardTypes, type Card, type CastableCard, type ManaCost } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { characteristicsOf, controllerOf } from './layers';
import { canPay } from './mana';
import { staticPlayerRuleApplies } from './player-rules';
import type { GameState } from './state';
import { tryObject } from './zones';

/** CR 702.126a: true when the spell prints improvise or a live rule grants it (Inspiring Statuary). */
export function cardHasImprovise(state: GameState, player: PlayerId, card: CastableCard): boolean {
  if (card.improvise === true) return true;
  if (state.nextSpellHasImproviseThisTurn?.includes(player) === true) return true;
  if (printedCardTypes(card).includes('artifact')) return false;
  return staticPlayerRuleApplies(state, player, 'nonartifactSpellsHaveImprovise');
}

/** CR 702.126a: any untapped artifact you control may be tapped for Improvise (summoning sickness does not apply). */
function eligibleArtifact(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  excluded?: ReadonlySet<ObjectId>,
): boolean {
  if (excluded?.has(oid) === true) return false;
  const object = tryObject(state, oid);
  return (
    object?.zone === 'battlefield' &&
    !object.tapped &&
    controllerOf(state, oid) === player &&
    characteristicsOf(state, oid).cardTypes.includes('artifact')
  );
}

/** Number of untapped artifacts `player` may tap for Improvise. */
export function improviseArtifactCount(
  state: GameState,
  player: PlayerId,
  excluded: readonly ObjectId[] = [],
): number {
  const excludedSet = excluded.length === 0 ? undefined : new Set(excluded);
  let count = 0;
  for (const oid of state.battlefield) {
    if (eligibleArtifact(state, player, oid, excludedSet)) count += 1;
  }
  return count;
}

/**
 * The residual cost after the tapped artifacts pay for generic mana, or null when the choice is illegal.
 * Each artifact pays for {1} and only generic mana can be paid this way (CR 702.126a).
 */
export function costAfterImprovise(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  tapped: readonly ObjectId[],
): ManaCost | null {
  if (new Set(tapped).size !== tapped.length) return null;
  if (tapped.length > cost.generic) return null;
  if (!tapped.every((oid) => eligibleArtifact(state, player, oid))) return null;
  return { ...cost, generic: cost.generic - tapped.length };
}

/**
 * Every payable choice of untapped artifacts to tap for Improvise, fewest artifacts first,
 * up to the action budget. Identical non-mana artifacts (e.g. Servo tokens) are grouped by
 * card identity so large token boards stay compact.
 */
export function improvisePayments(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  cap: number,
  card: Card,
  excludedSources: readonly ObjectId[] = [],
  genericReserve = 0,
): { readonly items: readonly (readonly ObjectId[])[]; readonly complete: boolean } {
  const excludedSet = excludedSources.length === 0 ? undefined : new Set(excludedSources);
  const groups = new Map<string, ObjectId[]>();
  for (const oid of state.battlefield) {
    if (!eligibleArtifact(state, player, oid, excludedSet)) continue;
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    const key =
      obj.card.kind === 'land' ||
      (obj.card.abilities ?? []).some(
        (a) => a.kind === 'activated' && a.effects.some((e) => e.kind === 'addMana'),
      )
        ? `mana:${oid}`
        : `id:${obj.card.id}`;
    groups.set(key, [...(groups.get(key) ?? []), oid]);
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
      const residualGeneric = Math.max(0, cost.generic - chosen.length - genericReserve);
      const payable = { ...cost, generic: residualGeneric };
      const allExcluded = excludedSources.length === 0 ? chosen : [...excludedSources, ...chosen];
      if (canPay(state, player, payable, allExcluded, card)) {
        items.push(chosen);
      }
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
    const residualGeneric = Math.max(0, cost.generic - count - genericReserve);
    if (!canPay(state, player, { ...cost, generic: residualGeneric }, excludedSources, card)) continue;
    search(0, count, []);
  }
  return { items, complete };
}
