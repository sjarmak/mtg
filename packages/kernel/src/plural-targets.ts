import type { Effect, TargetedEffect, TargetSpec } from '@mtg/dsl';
import {
  canonicalJson,
  hasTarget,
  isLiteralAmount,
  isMultipleTargetSpec,
  isTargetedBite,
  isTargetedFight,
  targetCountChosenX,
  targetCountDevotionOf,
  targetCountOf,
  targetMinimumOf,
  targetsAnyNumber,
  targetsChosenX,
} from '@mtg/dsl';
import { devotionAmount } from './amount-evaluation';
import type { ObjectId, PlayerId } from './ids';
import { survivingMultipleTargets } from './effects';
import type { ProtectionSource } from './keyword-abilities';
import { multipleTargetCandidates } from './target-choices';
import type { DamageAllocations, GameState, PendingPluralTargets, Target } from './state';

export interface PluralChoice {
  readonly multiTargets: Readonly<Record<number, readonly Target[]>>;
  readonly damageAllocations: DamageAllocations;
}

function isMoveCounterPair(effect: Effect): boolean {
  return effect.kind === 'moveCounter' && effect.destination === 'otherTargetSameController';
}

/** A side-channel target tuple: homogeneous counted targets, ordered fight pair, or player + graveyard cards. */
export function isPluralTargetEffect(effect: Effect): effect is TargetedEffect {
  return (
    (hasTarget(effect) && isMultipleTargetSpec(effect.target)) ||
    isTargetedFight(effect) ||
    isTargetedBite(effect) ||
    isMoveCounterPair(effect) ||
    effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary' ||
    effect.kind === 'dealDamageToTargetAndControlledCreature'
  );
}

export type PluralStage =
  | { readonly kind: 'targets'; readonly index: number }
  | { readonly kind: 'allocation'; readonly index: number; readonly total: number };

export function pluralTargetIndexes(effects: readonly Effect[]): readonly number[] {
  return effects.flatMap((effect, index) => (isPluralTargetEffect(effect) ? [index] : []));
}

export function hasPluralTargets(effects: readonly Effect[]): boolean {
  return pluralTargetIndexes(effects).length > 0;
}

/** True when an ordinary action is the request to begin staged plural targeting. */
export function shouldStagePluralTargets(
  effects: readonly Effect[],
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  damageAllocations: DamageAllocations | undefined,
): boolean {
  return hasPluralTargets(effects) && multiTargets === undefined && damageAllocations === undefined;
}

export function allocationTotal(effect: Effect, x?: number | null): number | null {
  if (effect.kind === 'dealDamage' && effect.division?.kind === 'asYouChoose') {
    if (isLiteralAmount(effect.amount)) return effect.amount;
    if (effect.amount.kind === 'chosenX') return Math.max(0, x ?? 0);
    return null;
  }
  if (effect.kind === 'putCounters' && effect.division?.kind === 'asYouChoose') {
    if (isLiteralAmount(effect.count)) return effect.count;
    if (effect.count.kind === 'chosenX') return Math.max(0, x ?? 0);
    return null;
  }
  if (
    effect.kind === 'pareto43bCommanderWave4Action' &&
    effect.mode === 'dealDividedDamageAmongCreaturesAndPlaneswalkers'
  ) {
    return effect.count ?? 4;
  }
  return null;
}

export function nextPluralStage(
  effects: readonly Effect[],
  pending: PendingPluralTargets,
): PluralStage | null {
  const indexes = pluralTargetIndexes(effects);
  for (const index of indexes) {
    if (!pending.finishedTargetSlots.includes(index)) return { kind: 'targets', index };
  }
  for (const index of indexes) {
    const total = allocationTotal(effects[index] as Effect, pending.x);
    if (total === null) continue;
    const members = pending.multiTargets[index] ?? [];
    if ((pending.damageAllocations[index]?.length ?? 0) < members.length) {
      return { kind: 'allocation', index, total };
    }
  }
  return null;
}

function minimumMembers(effect: Effect, x?: number | null): number {
  if (isTargetedFight(effect) || isTargetedBite(effect) || isMoveCounterPair(effect)) return 2;
  if (effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary') return 1;
  if (effect.kind === 'dealDamageToTargetAndControlledCreature') return 1;
  if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target)) return 0;
  return pluralTargetMinimum(effect, x);
}

function minimumAllocation(total: number, count: number): readonly number[] {
  if (count === 0) return [];
  return [total - count + 1, ...Array.from({ length: count - 1 }, () => 1)];
}

export function minimumPluralChoice(
  state: GameState,
  effects: readonly Effect[],
  controller: 0 | 1,
  source: ProtectionSource,
  x?: number | null,
): PluralChoice | null {
  let multiTargets: Readonly<Record<number, readonly Target[]>> = {};
  let damageAllocations: DamageAllocations = {};
  for (const index of pluralTargetIndexes(effects)) {
    const effect = effects[index] as Effect;
    const count = minimumMembers(effect, x);
    let members: Target[];
    if (isTargetedFight(effect) || isTargetedBite(effect) || isMoveCounterPair(effect)) {
      const first = multipleTargetCandidates(state, effect, controller, source, 0)[0];
      const second =
        first === undefined
          ? undefined
          : multipleTargetCandidates(state, effect, controller, source, 1, [first])[0];
      members = [first, second].filter((target): target is Target => target !== undefined);
    } else {
      members =
        effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary' ||
        effect.kind === 'dealDamageToTargetAndControlledCreature'
          ? multipleTargetCandidates(state, effect, controller, source, 0).slice(0, 1)
          : multipleTargetCandidates(state, effect, controller, source).slice(0, count);
    }
    if (members.length !== count) return null;
    multiTargets = { ...multiTargets, [index]: members };
    const total = allocationTotal(effect, x);
    if (total !== null) {
      if (count > total) return null;
      damageAllocations = { ...damageAllocations, [index]: minimumAllocation(total, count) };
    }
  }
  return { multiTargets, damageAllocations };
}

function validateKeys(
  actual: readonly string[],
  expected: readonly number[],
  label: 'multiTargets' | 'damageAllocations',
): string | null {
  if (actual.length !== expected.length) return `${label} must name every applicable slot and no other slot`;
  for (const key of actual) {
    const index = Number(key);
    if (!Number.isInteger(index) || String(index) !== key || !expected.includes(index)) {
      return `${label} names inapplicable effect ${key}`;
    }
  }
  return null;
}

function validateAllocation(
  effect: Effect,
  index: number,
  members: readonly Target[],
  allocations: readonly number[] | undefined,
  x?: number | null,
): string | null {
  const total = allocationTotal(effect, x);
  if (total === null)
    return allocations === undefined ? null : `effect ${String(index)} does not allocate damage`;
  if (members.length === 0 && pluralTargetMinimum(effect, x) === 0) {
    return allocations === undefined || allocations.length === 0
      ? null
      : `effect ${String(index)} needs one allocation per target`;
  }
  if (allocations?.length !== members.length)
    return `effect ${String(index)} needs one allocation per target`;
  if (allocations.some((amount) => !Number.isSafeInteger(amount) || amount <= 0)) {
    return `effect ${String(index)} damage allocations must be positive safe integers`;
  }
  return allocations.reduce((sum, amount) => sum + amount, 0) === total
    ? null
    : `effect ${String(index)} damage allocations must total ${String(total)}`;
}

export function resolvedTargetCount(
  state: GameState,
  spec: TargetSpec,
  controller: PlayerId,
  x?: number | null,
): number | null {
  if (targetCountChosenX(spec)) return x ?? 0;
  if (targetCountChosenX(spec)) return Math.max(0, x ?? 0);
  const devotionColor = targetCountDevotionOf(spec);
  if (devotionColor !== null) return devotionAmount(state, controller, devotionColor);
  if (targetsChosenX(spec)) return Math.max(0, x ?? 0);
  return targetCountOf(spec);
}

function validateMembers(
  state: GameState,
  effect: Effect,
  index: number,
  members: readonly Target[],
  controller: 0 | 1,
  source: ProtectionSource,
  excludedOid?: ObjectId,
  x?: number | null,
): string | null {
  if (isTargetedFight(effect) || isTargetedBite(effect) || isMoveCounterPair(effect)) {
    if (members.length !== 2) return `effect ${String(index)} needs exactly two targets`;
    if (
      (isMoveCounterPair(effect) ||
        ((isTargetedFight(effect) || isTargetedBite(effect)) && effect.target.distinct === true)) &&
      canonicalJson(members[0]) === canonicalJson(members[1])
    ) {
      return `effect ${String(index)} repeats a target`;
    }
    for (const [position, member] of members.entries()) {
      const candidates = new Set(
        multipleTargetCandidates(state, effect, controller, source, position, members).map(canonicalJson),
      );
      if (!candidates.has(canonicalJson(member))) return `illegal target for effect ${String(index)}`;
    }
    return null;
  }
  if (effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary') {
    if (members.length < 1) return `effect ${String(index)} needs a target player`;
    if (members.length > 1 + effect.upTo) return `effect ${String(index)} has too many targets`;
    const playerCandidates = new Set(
      multipleTargetCandidates(state, effect, controller, source, 0).map(canonicalJson),
    );
    if (!playerCandidates.has(canonicalJson(members[0]))) return `illegal target for effect ${String(index)}`;
    const cards = members.slice(1);
    if (new Set(cards.map(canonicalJson)).size !== cards.length) {
      return `effect ${String(index)} repeats a target`;
    }
    const cardCandidates = new Set(
      multipleTargetCandidates(state, effect, controller, source, 1, members, excludedOid).map(canonicalJson),
    );
    if (cards.some((card) => !cardCandidates.has(canonicalJson(card)))) {
      return `illegal target for effect ${String(index)}`;
    }
    return null;
  }
  if (effect.kind === 'dealDamageToTargetAndControlledCreature') {
    if (members.length < 1) return `effect ${String(index)} needs a target opponent or planeswalker`;
    if (members.length > 2) return `effect ${String(index)} has too many targets`;
    const firstCandidates = new Set(
      multipleTargetCandidates(state, effect, controller, source, 0).map(canonicalJson),
    );
    if (!firstCandidates.has(canonicalJson(members[0]))) return `illegal target for effect ${String(index)}`;
    if (members.length === 2) {
      const creatureCandidates = new Set(
        multipleTargetCandidates(state, effect, controller, source, 1, members).map(canonicalJson),
      );
      if (!creatureCandidates.has(canonicalJson(members[1]))) {
        return `illegal target for effect ${String(index)}`;
      }
    }
    return null;
  }
  if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target))
    return `effect ${String(index)} is not plural`;
  const maximum = resolvedTargetCount(state, effect.target, controller, x);
  const total = allocationTotal(effect, x);
  const effectiveMax = maximum === null ? total : total === null ? maximum : Math.min(maximum, total);
  if (members.length < pluralTargetMinimum(effect, x)) return `effect ${String(index)} has too few targets`;
  if (effectiveMax !== null && members.length > effectiveMax)
    return `effect ${String(index)} has too many targets`;
  if (new Set(members.map(canonicalJson)).size !== members.length)
    return `effect ${String(index)} repeats a target`;
  const candidates = new Set(multipleTargetCandidates(state, effect, controller, source).map(canonicalJson));
  if (members.some((member) => !candidates.has(canonicalJson(member)))) {
    return `illegal target for effect ${String(index)}`;
  }
  return survivingMultipleTargets(state, effect, members, controller, source).length === members.length
    ? null
    : `illegal target for effect ${String(index)}`;
}

export function validatePluralTargets(
  state: GameState,
  effects: readonly Effect[],
  targets: readonly (Target | null)[],
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  damageAllocations: DamageAllocations | undefined,
  controller: 0 | 1,
  source: ProtectionSource,
  excludedOid?: ObjectId,
  x?: number | null,
): string | null {
  const indexes = pluralTargetIndexes(effects);
  const allocations = indexes.filter((index) => {
    const effect = effects[index] as Effect;
    if (allocationTotal(effect, x) === null) return false;
    const members = multiTargets?.[index] ?? [];
    return members.length > 0 || pluralTargetMinimum(effect, x) > 0;
  });
  const optionalEmptyAllocations = new Set(
    indexes.filter((index) => {
      const effect = effects[index] as Effect;
      const members = multiTargets?.[index] ?? [];
      return (
        allocationTotal(effect, x) !== null && members.length === 0 && pluralTargetMinimum(effect, x) === 0
      );
    }),
  );
  const omitsOnlyOptionalTargets =
    multiTargets === undefined &&
    indexes.every((index) => {
      const effect = effects[index];
      return (
        effect !== undefined &&
        !isTargetedFight(effect) &&
        !isTargetedBite(effect) &&
        !isMoveCounterPair(effect) &&
        effect.kind !== 'shuffleTargetCardsFromGraveyardIntoLibrary' &&
        effect.kind !== 'dealDamageToTargetAndControlledCreature' &&
        hasTarget(effect) &&
        pluralTargetMinimum(effect, x) === 0
      );
    });
  if (!omitsOnlyOptionalTargets) {
    const keyError = validateKeys(Object.keys(multiTargets ?? {}), indexes, 'multiTargets');
    if (keyError !== null) return keyError;
  }
  const actualAllocationKeys = Object.keys(damageAllocations ?? {}).filter(
    (key) => !optionalEmptyAllocations.has(Number(key)),
  );
  const allocationKeyError = validateKeys(actualAllocationKeys, allocations, 'damageAllocations');
  if (allocationKeyError !== null) return allocationKeyError;
  for (const index of indexes) {
    if (targets[index] !== null && targets[index] !== undefined) return `effect ${String(index)} is plural`;
    const effect = effects[index] as Effect;
    const members = multiTargets?.[index] ?? [];
    const memberError = validateMembers(state, effect, index, members, controller, source, excludedOid, x);
    if (memberError !== null) return memberError;
    const allocationError = validateAllocation(effect, index, members, damageAllocations?.[index], x);
    if (allocationError !== null) return allocationError;
  }
  return null;
}

export function pluralTargetLimit(
  state: GameState,
  effect: Effect,
  controller: PlayerId,
  candidateCount: number,
  x?: number | null,
): number {
  if (isTargetedFight(effect) || isTargetedBite(effect) || isMoveCounterPair(effect)) return 2;
  if (effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary') return 1 + effect.upTo;
  if (effect.kind === 'dealDamageToTargetAndControlledCreature') return 2;
  if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target)) return 0;
  const targetLimit = resolvedTargetCount(state, effect.target, controller, x) ?? candidateCount;
  const total = allocationTotal(effect, x);
  return total === null ? targetLimit : Math.min(targetLimit, total);
}

export function pluralTargetMinimum(effect: Effect, x?: number | null): number {
  if (isTargetedFight(effect) || isTargetedBite(effect) || isMoveCounterPair(effect)) return 2;
  if (effect.kind === 'shuffleTargetCardsFromGraveyardIntoLibrary') return 1;
  if (effect.kind === 'dealDamageToTargetAndControlledCreature') return 1;
  if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target)) return 0;
  if (targetCountChosenX(effect.target)) return x ?? 0;
  if (
    effect.kind === 'dealDamage' &&
    effect.division?.kind === 'asYouChoose' &&
    !isLiteralAmount(effect.amount) &&
    effect.amount.kind === 'chosenX' &&
    targetsAnyNumber(effect.target)
  ) {
    return 0;
  }
  if (targetsChosenX(effect.target)) return Math.max(0, x ?? 0);
  if (targetCountChosenX(effect.target)) return Math.max(0, x ?? 0);
  return Math.max(targetMinimumOf(effect.target), allocationTotal(effect, x) === null ? 0 : 1);
}

export function damageAllocationRange(
  total: number,
  members: number,
  allocations: readonly number[],
): { readonly minimum: number; readonly maximum: number } {
  const remaining = total - allocations.reduce((sum, amount) => sum + amount, 0);
  const after = members - allocations.length - 1;
  return { minimum: after === 0 ? remaining : 1, maximum: remaining - after };
}
