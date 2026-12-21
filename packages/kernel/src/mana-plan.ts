import type { Card, Color, ManaCost } from '@mtg/dsl';
import { addManaCost, COLORS, concreteManaCosts, isCastable, manaValue } from '@mtg/dsl';
import type { ObjectId } from './ids';
import type { ManaColor, ManaPool } from './state';

export function poolTotal(pool: ManaPool): number {
  return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
}

export function addMana(
  pool: ManaPool,
  color: ManaColor,
  amount: number,
  restricted = false,
  hasted = false,
  restrictedCreatureType?: string,
  restrictedSubtype?: string,
  restrictedEntry?: NonNullable<ManaPool['restrictedMana']>[number],
): ManaPool {
  const addedTypes =
    restrictedCreatureType === undefined
      ? []
      : Array.from({ length: amount }, () => ({ color, subtype: restrictedCreatureType }));
  const nextSubtype =
    restrictedSubtype === undefined || amount <= 0
      ? pool.restrictedSubtype
      : (() => {
          const existing = pool.restrictedSubtype ?? [];
          const index = existing.findIndex(
            (entry) => entry.subtype === restrictedSubtype && entry.color === color,
          );
          if (index === -1) return [...existing, { subtype: restrictedSubtype, color, amount }];
          return existing.map((entry, idx) =>
            idx === index ? { ...entry, amount: entry.amount + amount } : entry,
          );
        })();
  return {
    ...pool,
    [color]: pool[color] + amount,
    ...(restricted && restrictedEntry === undefined ? { restrictedC: (pool.restrictedC ?? 0) + amount } : {}),
    ...(hasted ? { hasteC: (pool.hasteC ?? 0) + amount } : {}),
    ...(addedTypes.length > 0
      ? { restrictedCreatureTypes: [...(pool.restrictedCreatureTypes ?? []), ...addedTypes] }
      : {}),
    ...(nextSubtype === undefined ? {} : { restrictedSubtype: nextSubtype }),
    ...(restrictedEntry === undefined
      ? {}
      : { restrictedMana: [...(pool.restrictedMana ?? []), restrictedEntry] }),
  };
}

function restrictedSubtypeCount(pool: ManaPool, color: ManaColor, spendSubtypes: readonly string[]): number {
  let blocked = 0;
  for (const entry of pool.restrictedSubtype ?? []) {
    if (entry.color === color && !spendSubtypes.includes(entry.subtype)) {
      blocked += entry.amount;
    }
  }
  return blocked;
}

function afterSpendingSubtypeMana(
  pool: ManaPool,
  color: ManaColor,
  spend: number,
  spendSubtypes: readonly string[],
): ManaPool {
  const entries = pool.restrictedSubtype;
  if (entries === undefined || entries.length === 0 || spend <= 0) return pool;
  let remaining = spend;
  const next: { readonly subtype: string; readonly color: ManaColor; readonly amount: number }[] = [];
  for (const entry of entries) {
    if (entry.color === color && spendSubtypes.includes(entry.subtype) && remaining > 0) {
      const taken = Math.min(entry.amount, remaining);
      remaining -= taken;
      if (entry.amount - taken > 0) next.push({ ...entry, amount: entry.amount - taken });
    } else {
      next.push(entry);
    }
  }
  if (next.length === 0) {
    const { restrictedSubtype: _, ...clean } = pool;
    return clean;
  }
  return { ...pool, restrictedSubtype: next };
}

function afterSpendingHasteMana(
  pool: ManaPool,
  hasteBefore: number,
  unmarkedBefore: number,
  spend: number,
  creatureSpell: boolean,
): ManaPool {
  const marked = creatureSpell ? Math.min(spend, hasteBefore) : Math.max(0, spend - unmarkedBefore);
  const { hasteC: _, ...unmarked } = pool;
  return hasteBefore - marked > 0 ? { ...unmarked, hasteC: hasteBefore - marked } : unmarked;
}

function spendableTotal(
  pool: ManaPool,
  nonartifactSpell: boolean,
  spendSubtypes: readonly string[] = [],
  spellCreatureSubtypes?: readonly string[] | null,
): number {
  const blockedTypes =
    spellCreatureSubtypes === undefined
      ? 0
      : (pool.restrictedCreatureTypes ?? []).filter(
          (entry) => spellCreatureSubtypes === null || !spellCreatureSubtypes.includes(entry.subtype),
        ).length;
  let blockedSubtype = 0;
  for (const entry of pool.restrictedSubtype ?? []) {
    if (!spendSubtypes.includes(entry.subtype)) blockedSubtype += entry.amount;
  }
  return poolTotal(pool) - (nonartifactSpell ? (pool.restrictedC ?? 0) : 0) - blockedTypes - blockedSubtype;
}

function blockedCreatureTypeCounts(
  pool: ManaPool,
  spellCreatureSubtypes?: readonly string[] | null,
): Partial<Record<ManaColor, number>> {
  if (spellCreatureSubtypes === undefined || pool.restrictedCreatureTypes === undefined) return {};
  const blocked: Partial<Record<ManaColor, number>> = {};
  for (const entry of pool.restrictedCreatureTypes) {
    if (spellCreatureSubtypes === null || !spellCreatureSubtypes.includes(entry.subtype)) {
      blocked[entry.color] = (blocked[entry.color] ?? 0) + 1;
    }
  }
  return blocked;
}

function removeSpentCreatureTypeMana(
  pool: ManaPool,
  color: ManaColor,
  spent: number,
  spellCreatureSubtypes?: readonly string[] | null,
): ManaPool {
  if (spent <= 0 || pool.restrictedCreatureTypes === undefined) return pool;
  const remaining: { readonly color: ManaColor; readonly subtype: string }[] = [];
  let need = spent;
  const totalOfColor = pool[color] + spent;
  const restrictedOfColor = pool.restrictedCreatureTypes.filter((entry) => entry.color === color).length;
  const unrestrictedOfColor = totalOfColor - restrictedOfColor;
  let restrictedToDrop = Math.max(0, need - Math.max(0, unrestrictedOfColor));
  for (const entry of pool.restrictedCreatureTypes) {
    const allowed =
      spellCreatureSubtypes === undefined ||
      (spellCreatureSubtypes !== null && spellCreatureSubtypes.includes(entry.subtype));
    if (entry.color === color && allowed && restrictedToDrop > 0) {
      restrictedToDrop -= 1;
      need -= 1;
      continue;
    }
    remaining.push(entry);
  }
  const { restrictedCreatureTypes: _, ...rest } = pool;
  return remaining.length > 0 ? { ...rest, restrictedCreatureTypes: remaining } : rest;
}

/**
 * Spends a cost out of a pool, or returns `null` when the pool cannot cover it.
 * Colored pips come from their own color; generic is paid colorless-first,
 * then WUBRG, which cannot strand a needed pip because pips are taken first.
 */
function payFixedFromPool(
  pool: ManaPool,
  cost: ManaCost,
  nonartifactSpell: boolean,
  creatureSpell = false,
  preferredColors: readonly Color[] = [],
  spendSubtypes: readonly string[] = [],
  spellCreatureSubtypes?: readonly string[] | null,
): ManaPool | null {
  let remaining: ManaPool = pool;
  const blocked = blockedCreatureTypeCounts(remaining, spellCreatureSubtypes);
  const restrictedUsable = (entry: NonNullable<ManaPool['restrictedMana']>[number]): boolean => {
    if (entry.restriction === 'creatureSpells') return creatureSpell;
    if (!creatureSpell || entry.chosenType === undefined) return false;
    return (
      spendSubtypes.includes(entry.chosenType) ||
      (spellCreatureSubtypes !== null &&
        spellCreatureSubtypes !== undefined &&
        spellCreatureSubtypes.includes(entry.chosenType))
    );
  };
  const blockedRestrictedMana = (color: ManaColor): number => {
    let sum = 0;
    for (const entry of remaining.restrictedMana ?? []) {
      if (entry.color === color && !restrictedUsable(entry)) sum += entry.amount;
    }
    return sum;
  };
  const consumeRestricted = (color: ManaColor, spend: number): void => {
    if (spend <= 0 || (remaining.restrictedMana?.length ?? 0) === 0) return;
    let left = spend;
    const nextEntries: NonNullable<ManaPool['restrictedMana']>[number][] = [];
    for (const entry of remaining.restrictedMana ?? []) {
      if (left > 0 && entry.color === color && restrictedUsable(entry)) {
        const take = Math.min(left, entry.amount);
        left -= take;
        if (entry.amount > take) nextEntries.push({ ...entry, amount: entry.amount - take });
      } else {
        nextEntries.push(entry);
      }
    }
    const { restrictedMana: _, ...without } = remaining;
    remaining = nextEntries.length > 0 ? { ...without, restrictedMana: nextEntries } : without;
  };
  for (const color of COLORS) {
    const need = cost[color];
    const blockedSub = restrictedSubtypeCount(remaining, color, spendSubtypes);
    const blockedMana = blockedRestrictedMana(color);
    const usable = remaining[color] - (blocked[color] ?? 0) - blockedSub - blockedMana;
    if (usable < need) return null;
    const unrestrictedAvail = Math.max(
      0,
      remaining[color] -
        blockedMana -
        (remaining.restrictedMana ?? [])
          .filter((e) => e.color === color && restrictedUsable(e))
          .reduce((s, e) => s + e.amount, 0),
    );
    const useRestricted = Math.max(0, need - unrestrictedAvail);
    remaining = removeSpentCreatureTypeMana(
      { ...remaining, [color]: remaining[color] - need },
      color,
      need,
      spellCreatureSubtypes,
    );
    remaining = afterSpendingSubtypeMana(remaining, color, need, spendSubtypes);
    consumeRestricted(color, useRestricted);
    const noGen = remaining.noGenericMana?.[color] ?? 0;
    if (noGen > 0 && need > 0) {
      const nextNoGen: Partial<Record<Color, number>> = { ...remaining.noGenericMana };
      const left = Math.max(0, noGen - need);
      if (left === 0) delete nextNoGen[color];
      else nextNoGen[color] = left;
      const { noGenericMana: _ng, ...rest } = remaining;
      remaining = Object.keys(nextNoGen).length > 0 ? { ...rest, noGenericMana: nextNoGen } : rest;
    }
  }
  const needC = cost.C ?? 0;
  if (needC > 0) {
    const restrictedC = remaining.restrictedC ?? 0;
    const blockedSubC = restrictedSubtypeCount(remaining, 'C', spendSubtypes);
    const blockedManaC = blockedRestrictedMana('C');
    const usableC =
      remaining.C - (nonartifactSpell ? restrictedC : 0) - (blocked.C ?? 0) - blockedSubC - blockedManaC;
    if (usableC < needC) return null;
    const unrestrictedAvailC = Math.max(
      0,
      remaining.C -
        (nonartifactSpell ? restrictedC : 0) -
        blockedManaC -
        (remaining.restrictedMana ?? [])
          .filter((e) => e.color === 'C' && restrictedUsable(e))
          .reduce((s, e) => s + e.amount, 0),
    );
    const useRestrictedC = Math.max(0, needC - unrestrictedAvailC);
    const hasteBefore = remaining.hasteC ?? 0;
    const unmarkedBefore = remaining.C - hasteBefore;
    if (restrictedC > 0 && !nonartifactSpell) {
      const { restrictedC: _, ...unmarked } = remaining;
      remaining = { ...unmarked, C: remaining.C - needC };
      if (restrictedC > needC) remaining = { ...remaining, restrictedC: restrictedC - needC };
    } else {
      remaining = { ...remaining, C: remaining.C - needC };
    }
    remaining = removeSpentCreatureTypeMana(remaining, 'C', needC, spellCreatureSubtypes);
    remaining = afterSpendingSubtypeMana(remaining, 'C', needC, spendSubtypes);
    consumeRestricted('C', useRestrictedC);
    if (hasteBefore > 0) {
      remaining = afterSpendingHasteMana(remaining, hasteBefore, unmarkedBefore, needC, creatureSpell);
    }
  }
  let generic = cost.generic;
  // Spend at most one pip of each preferred color first (for "if {C} was spent to cast this spell")
  // when that color wasn't already required as a colored pip.
  for (const color of preferredColors) {
    if (generic <= 0) break;
    const blockedSub = restrictedSubtypeCount(remaining, color, spendSubtypes);
    const noGen = remaining.noGenericMana?.[color] ?? 0;
    const usable =
      remaining[color] - (blocked[color] ?? 0) - blockedSub - blockedRestrictedMana(color) - noGen;
    if (cost[color] > 0 || usable <= 0) continue;
    remaining = removeSpentCreatureTypeMana(
      { ...remaining, [color]: remaining[color] - 1 },
      color,
      1,
      spellCreatureSubtypes,
    );
    remaining = afterSpendingSubtypeMana(remaining, color, 1, spendSubtypes);
    consumeRestricted(color, 1);
    generic -= 1;
  }
  for (const source of ['C', ...COLORS] as const) {
    if (generic <= 0) break;
    const restricted = source === 'C' ? (remaining.restrictedC ?? 0) : 0;
    const blockedCount =
      (blocked[source] ?? 0) +
      restrictedSubtypeCount(remaining, source, spendSubtypes) +
      blockedRestrictedMana(source) +
      (source === 'C' ? 0 : (remaining.noGenericMana?.[source] ?? 0));
    const spend = Math.min(
      generic,
      Math.max(0, remaining[source] - (nonartifactSpell ? restricted : 0) - blockedCount),
    );
    if (spend <= 0) continue;
    const hasteBefore = source === 'C' ? (remaining.hasteC ?? 0) : 0;
    const unmarkedBefore = remaining.C - hasteBefore;
    if (restricted > 0 && !nonartifactSpell) {
      const { restrictedC: _, ...unmarked } = remaining;
      remaining = { ...unmarked, C: remaining.C - spend };
      if (restricted > spend) remaining = { ...remaining, restrictedC: restricted - spend };
    } else {
      remaining = { ...remaining, [source]: remaining[source] - spend };
    }
    remaining = removeSpentCreatureTypeMana(remaining, source, spend, spellCreatureSubtypes);
    remaining = afterSpendingSubtypeMana(remaining, source, spend, spendSubtypes);
    consumeRestricted(source, spend);
    if (hasteBefore > 0 && spend > 0) {
      remaining = afterSpendingHasteMana(remaining, hasteBefore, unmarkedBefore, spend, creatureSpell);
    }
    generic -= spend;
  }
  return generic > 0 ? null : remaining;
}

/**
 * Spends either a fixed cost or the first payable fixed expansion of a hybrid
 * cost. The same expansion order drives source planning below.
 */
export function payFromPool(
  pool: ManaPool,
  cost: ManaCost,
  nonartifactSpell = false,
  creatureSpell = false,
  preferredColors: readonly Color[] = [],
  spendSubtypes: readonly string[] = [],
  spellCreatureSubtypes?: readonly string[] | null,
): ManaPool | null {
  for (const fixed of concreteManaCosts(cost)) {
    const paid = payFixedFromPool(
      pool,
      fixed,
      nonartifactSpell,
      creatureSpell,
      preferredColors,
      spendSubtypes,
      spellCreatureSubtypes,
    );
    if (paid !== null) return paid;
  }
  return null;
}

export interface PaymentPlan {
  /** Sources to tap, in the order they are tapped. */
  readonly taps: readonly ObjectId[];
  /** Color each tapped source is asked to produce, parallel to `taps`. */
  readonly produces: readonly ManaColor[];
  /**
   * How much of that color each tap adds, parallel to `taps`.
   *
   * Carried on the plan rather than re-read off the card by `executePayment`,
   * because a second derivation of the amount is a second chance for the plan
   * and the pool to disagree — which is the bug this field was added to close.
   */
  readonly amounts: readonly number[];
  readonly restrictedTaps?: readonly ObjectId[];
  readonly restrictedCreatureTypeTaps?: Readonly<Record<ObjectId, string>>;
  /**
   * What each tap's activation charges and adds beyond a plain tap, parallel
   * to `taps`, and `null` for a tap that costs only itself. Present only on a
   * plan that activates a priced source, so every plan that has no such source
   * keeps its earlier shape. `executePayment` spends the cost out of the pool
   * immediately before the tap, which is the order the plan was checked in.
   */
  readonly activations?: readonly (PricedActivation | null)[];
}

/** A priced source's activation inside a plan. */
export interface PricedActivation {
  readonly cost: ManaCost;
  /** Every pip a fixed bundle adds, such as a Signet's `{W}{U}`; absent for one color. */
  readonly bundle?: readonly ManaColor[];
}

/**
 * What one untapped permanent promises the planner: a choice of colors, and how
 * many of the one chosen color arrive.
 *
 * `amount` is never a sum across `colors`. A Forest is `['G']` and one; a dual
 * is `['W','U']` and one; Gilded Lotus is the five colors and three. Exactly
 * one color is chosen, which is the same shape `addMana` prints and the same
 * shape `activateManaAbility` has always carried.
 */
export interface Candidate {
  readonly oid: ObjectId;
  readonly colors: readonly ManaColor[];
  readonly amount: number;
  readonly bonusMana?: Readonly<Partial<Record<ManaColor, number>>>;
  readonly restricted?: true;
  readonly restrictedCreatureType?: string;
}

function bonusColorsOf(candidate: Candidate): readonly ManaColor[] {
  if (candidate.bonusMana === undefined) return [];
  const colors: ManaColor[] = [];
  for (const [color, amount] of Object.entries(candidate.bonusMana)) {
    if ((amount ?? 0) > 0) colors.push(color as ManaColor);
  }
  return colors;
}

/** Total additional mana promised by attached/controlled triggered mana bonuses. */
export function bonusManaTotal(bonusMana?: Readonly<Partial<Record<ManaColor, number>>>): number {
  if (bonusMana === undefined) return 0;
  let sum = 0;
  for (const amount of Object.values(bonusMana)) sum += amount ?? 0;
  return sum;
}

function candidateTotalAmount(candidate: Candidate): number {
  return candidate.amount + bonusManaTotal(candidate.bonusMana);
}

function producibleColorsOf(candidate: Candidate): readonly ManaColor[] {
  if (candidate.bonusMana === undefined) return candidate.colors;
  const seen = new Set<ManaColor>(candidate.colors);
  for (const color of bonusColorsOf(candidate)) seen.add(color);
  return [...seen];
}

function colorChoiceFor(candidate: Candidate, color: ManaColor): ManaColor {
  return candidate.colors.includes(color) ? color : (candidate.colors[0] ?? 'C');
}

/**
 * A source whose activation costs `{T}` and a fixed amount of mana: a filter
 * such as `{1}, {T}: Add {G}{G}`, or Cabal Coffers. `cost` is what has to be
 * in the pool when it is activated.
 */
export interface PricedCandidate extends Candidate {
  readonly cost: ManaCost;
  /** A fixed bundle's pips; `colors` are then those pips and `amount` their count. */
  readonly bundle?: readonly ManaColor[];
}

export type ColorReserve = Readonly<Record<Color, number>>;

export const NO_RESERVE: ColorReserve = { W: 0, U: 0, B: 0, R: 0, G: 0 };

export const firstOfEquals = (): number => 0;

/** Compares two ranking keys element by element; shorter keys never occur. */
function compareKeys(left: readonly number[], right: readonly number[]): number {
  for (const [index, value] of left.entries()) {
    const other = right[index] ?? 0;
    if (value !== other) return value - other;
  }
  return 0;
}

function sourcesPerColor(available: readonly Candidate[]): Record<Color, number> {
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const candidate of available) {
    for (const color of producibleColorsOf(candidate)) {
      if (color !== 'C') counts[color] += 1;
    }
  }
  return counts;
}

/**
 * How many of the hand's reservations tapping this land would break.
 *
 * `remaining` is counted over the lands still standing, this one included, so
 * `remaining <= reserve` is exactly "one fewer would drop below what the hand
 * wants". A land that produces a color nothing in hand needs, or a color there
 * is a spare source of, breaks nothing and is the one to spend.
 */
function reservationsBroken(
  candidate: Candidate,
  remaining: Readonly<Record<Color, number>>,
  reserve: ColorReserve,
): number {
  let broken = 0;
  for (const color of producibleColorsOf(candidate)) {
    if (color === 'C') continue;
    if (reserve[color] > 0 && remaining[color] <= reserve[color]) broken += 1;
  }
  return broken;
}

/** The lowest-ranked candidate, with ties handed to `tiebreak`. */
function pickBy(
  candidates: readonly Candidate[],
  key: (candidate: Candidate) => readonly number[],
  tiebreak: (count: number) => number,
): Candidate | undefined {
  let bestKey: readonly number[] | null = null;
  let tied: Candidate[] = [];
  for (const candidate of candidates) {
    const rank = key(candidate);
    const order = bestKey === null ? -1 : compareKeys(rank, bestKey);
    if (order < 0) {
      bestKey = rank;
      tied = [candidate];
    } else if (order === 0) {
      tied.push(candidate);
    }
  }
  return tied[tiebreak(tied.length)];
}

/**
 * Builds a plan for `cost` out of `sources`, or returns `null` when they cannot
 * cover it.
 *
 * Colored pips are satisfied first and by the most constrained land, which is
 * the payability heuristic and stays the primary key: spending a dual on a pip
 * a mono land could have paid is how a plan strands the other pip. `reserve` is
 * the secondary key there and the primary one for generic, where nothing about
 * the cost in front of us says which land to spend.
 *
 * The final `payFromPool` is not a formality. `executePayment` throws when a
 * plan does not cover its cost, so a plan that does not is returned as `null`
 * here — an unpayable plan is never a preference the caller has to unpick.
 */
function buildPlan(
  startingPool: ManaPool,
  sources: readonly Candidate[],
  cost: ManaCost,
  reserve: ColorReserve,
  tiebreak: (count: number) => number,
  nonartifactSpell: boolean,
  spellCreatureSubtypes?: readonly string[] | null,
  spendSubtypes: readonly string[] = [],
): PaymentPlan | null {
  let pool = startingPool;
  const available = sources.filter((source) => !nonartifactSpell || !source.restricted);
  const taps: ObjectId[] = [];
  const produces: ManaColor[] = [];
  const amounts: number[] = [];
  const restrictedTaps: ObjectId[] = [];
  const restrictedCreatureTypeTaps: Record<ObjectId, string> = {};

  const tapFor = (candidate: Candidate, color: ManaColor): void => {
    taps.push(candidate.oid);
    produces.push(color);
    amounts.push(candidate.amount);
    if (candidate.restricted) restrictedTaps.push(candidate.oid);
    if (candidate.restrictedCreatureType !== undefined) {
      restrictedCreatureTypeTaps[candidate.oid] = candidate.restrictedCreatureType;
    }
    pool = addMana(
      pool,
      color,
      candidate.amount,
      candidate.restricted,
      false,
      candidate.restrictedCreatureType,
    );
    if (candidate.bonusMana !== undefined) {
      for (const [bonusColor, bonusAmount] of Object.entries(candidate.bonusMana)) {
        if ((bonusAmount ?? 0) > 0) {
          pool = addMana(pool, bonusColor as ManaColor, bonusAmount);
        }
      }
    }
    const index = available.findIndex((entry) => entry.oid === candidate.oid);
    if (index >= 0) available.splice(index, 1);
  };

  for (const color of COLORS) {
    while (pool[color] < cost[color]) {
      const remaining = sourcesPerColor(available);
      const candidate = pickBy(
        available.filter((entry) => producibleColorsOf(entry).includes(color)),
        (entry) => [
          producibleColorsOf(entry).length,
          reservationsBroken(entry, remaining, reserve),
          candidateTotalAmount(entry),
        ],
        tiebreak,
      );
      if (candidate === undefined) return null;
      tapFor(candidate, colorChoiceFor(candidate, color));
    }
  }

  const colorlessAvailable = (): number =>
    Math.max(0, pool.C - (nonartifactSpell ? (pool.restrictedC ?? 0) : 0));
  while (colorlessAvailable() < (cost.C ?? 0)) {
    const remaining = sourcesPerColor(available);
    const candidate = pickBy(
      available.filter((entry) => producibleColorsOf(entry).includes('C')),
      (entry) => [
        producibleColorsOf(entry).length,
        reservationsBroken(entry, remaining, reserve),
        candidateTotalAmount(entry),
      ],
      tiebreak,
    );
    if (candidate === undefined) return null;
    tapFor(candidate, colorChoiceFor(candidate, 'C'));
  }

  const afterPips = payFixedFromPool(
    pool,
    { ...cost, generic: 0 },
    nonartifactSpell,
    false,
    [],
    spendSubtypes,
    spellCreatureSubtypes,
  );
  if (afterPips === null) return null;
  let genericShort =
    cost.generic - spendableTotal(afterPips, nonartifactSpell, spendSubtypes, spellCreatureSubtypes);
  while (genericShort > 0) {
    const remaining = sourcesPerColor(available);
    const candidate = pickBy(
      available,
      (entry) => {
        const total = candidateTotalAmount(entry);
        const fit = total >= genericShort ? total - genericShort : 1000 - total;
        return [reservationsBroken(entry, remaining, reserve), producibleColorsOf(entry).length, fit];
      },
      tiebreak,
    );
    if (candidate === undefined) return null;
    tapFor(candidate, candidate.colors[0] ?? 'C');
    genericShort -= candidateTotalAmount(candidate);
  }

  return payFixedFromPool(pool, cost, nonartifactSpell, false, [], spendSubtypes, spellCreatureSubtypes) ===
    null
    ? null
    : {
        taps,
        produces,
        amounts,
        ...(restrictedTaps.length ? { restrictedTaps } : {}),
        ...(Object.keys(restrictedCreatureTypeTaps).length > 0 ? { restrictedCreatureTypeTaps } : {}),
      };
}

interface ConcretePaymentPlan {
  readonly cost: ManaCost;
  readonly plan: PaymentPlan;
}

/** How much of the hand's color reserve a completed plan consumes. */
function planReserveShortfall(
  plan: PaymentPlan,
  sources: readonly Candidate[],
  reserve: ColorReserve,
): number {
  const tapped = new Set(plan.taps);
  const remaining = sourcesPerColor(sources.filter((source) => !tapped.has(source.oid)));
  return COLORS.reduce((sum, color) => sum + Math.max(0, reserve[color] - remaining[color]), 0);
}

/** Best payable fixed expansion; canonical expansion order breaks exact ties. */
export function buildPlanForCost(
  startingPool: ManaPool,
  sources: readonly Candidate[],
  cost: ManaCost,
  reserve: ColorReserve,
  tiebreak: (count: number) => number,
  nonartifactSpell = false,
  spellCreatureSubtypes?: readonly string[] | null,
  spendSubtypes: readonly string[] = [],
): ConcretePaymentPlan | null {
  let best: ConcretePaymentPlan | null = null;
  let bestShortfall = Number.POSITIVE_INFINITY;
  for (const fixed of concreteManaCosts(cost)) {
    const plan = buildPlan(
      startingPool,
      sources,
      fixed,
      reserve,
      tiebreak,
      nonartifactSpell,
      spellCreatureSubtypes,
      spendSubtypes,
    );
    if (plan === null) continue;
    const shortfall = planReserveShortfall(plan, sources, reserve);
    if (shortfall < bestShortfall) {
      best = { cost: fixed, plan };
      bestShortfall = shortfall;
    }
  }
  return best;
}

function combineManaCosts(a: ManaCost, b: ManaCost): ManaCost {
  const combined = addManaCost(a, b);
  return combined.hasX ? { ...combined, hasX: false } : combined;
}

function firstPayableExpansion(
  pool: ManaPool,
  sources: readonly Candidate[],
  candidateCost: ManaCost,
  spendingCost?: ManaCost,
): ManaCost | null {
  if (spendingCost === undefined) {
    return buildPlanForCost(pool, sources, candidateCost, NO_RESERVE, firstOfEquals)?.cost ?? null;
  }
  const spendingExpansions = concreteManaCosts(spendingCost);
  for (const candidateFixed of concreteManaCosts(candidateCost)) {
    for (const spendingFixed of spendingExpansions) {
      const combined = combineManaCosts(spendingFixed, candidateFixed);
      if (buildPlanForCost(pool, sources, combined, NO_RESERVE, firstOfEquals) !== null) {
        return candidateFixed;
      }
    }
  }
  return null;
}

export function handReserve(
  hand: readonly Card[],
  pool: ManaPool,
  sources: readonly Candidate[],
  activationCosts: readonly ManaCost[] = [],
  spendingCost?: ManaCost,
): ColorReserve {
  const reserve: Record<Color, number> = { ...NO_RESERVE };
  const costs = [...hand.flatMap((card) => (!isCastable(card) ? [] : [card.manaCost])), ...activationCosts];
  for (const cost of costs) {
    const payable = firstPayableExpansion(pool, sources, cost, spendingCost);
    if (payable === null) continue;
    for (const color of COLORS) {
      if (payable[color] > reserve[color]) reserve[color] = payable[color];
    }
  }
  return reserve;
}

/**
 * The most priced sources one payment activates. Real cards need one, and
 * rarely two: two filters on one board, each turning a land's mana into two.
 */
const MAX_PRICED_ACTIVATIONS = 3;

/** Every choice of up to `MAX_PRICED_ACTIVATIONS` priced sources, fewest first, in board order. */
function pricedChoices(priced: readonly PricedCandidate[]): readonly (readonly PricedCandidate[])[] {
  const choices: PricedCandidate[][] = [];
  const extend = (chosen: readonly PricedCandidate[], from: number, size: number): void => {
    if (chosen.length === size) {
      choices.push([...chosen]);
      return;
    }
    for (let index = from; index < priced.length; index += 1) {
      const next = priced[index];
      if (next !== undefined) extend([...chosen, next], index + 1, size);
    }
  };
  for (let size = 1; size <= Math.min(MAX_PRICED_ACTIVATIONS, priced.length); size += 1) {
    extend([], 0, size);
  }
  return choices;
}

/** The color of a priced source's choice the cost is shortest of, or its first. */
function pricedColor(source: PricedCandidate, pool: ManaPool, cost: ManaCost): ManaColor {
  let best: ManaColor | undefined;
  let bestShort = 0;
  for (const color of source.colors) {
    const short = color === 'C' ? (cost.C ?? 0) - pool.C : cost[color] - pool[color];
    if (short > bestShort) {
      best = color;
      bestShort = short;
    }
  }
  return best ?? source.colors[0] ?? 'C';
}

/** How many colored pips of `bundle` satisfy unmet needs in `needed`, respecting multiplicity. */
function countUsefulBundlePips(
  bundle: readonly ManaColor[],
  needed: Readonly<Record<Color, number>>,
): number {
  const left: Record<Color, number> = { ...needed };
  let useful = 0;
  for (const pip of bundle) {
    if (pip !== 'C' && left[pip] > 0) {
      left[pip] -= 1;
      useful += 1;
    }
  }
  return useful;
}

/**
 * How many needed colors on a same-permanent plain tap would be stranded if we
 * spend this permanent's `{T}` on its fixed bundle instead.
 */
function plainOverlapBroken(
  bundle: PricedCandidate,
  availablePlain: readonly Candidate[],
  shortFromPool: Readonly<Record<Color, number>>,
): number {
  const overlap = availablePlain.find((candidate) => candidate.oid === bundle.oid);
  if (overlap === undefined) return 0;
  const counts = sourcesPerColor(availablePlain);
  const bundleColors = new Set(bundle.bundle ?? bundle.colors);
  let broken = 0;
  for (const color of overlap.colors) {
    if (color === 'C') continue;
    if (shortFromPool[color] > 0 && !bundleColors.has(color) && counts[color] <= shortFromPool[color]) {
      broken += 1;
    }
  }
  return broken;
}

/** The lowest-ranked free bundle, breaking ties by first in board order. */
function pickBundle(
  candidates: readonly PricedCandidate[],
  key: (candidate: PricedCandidate) => readonly number[],
): PricedCandidate | undefined {
  let bestKey: readonly number[] | null = null;
  let best: PricedCandidate | undefined;
  for (const candidate of candidates) {
    const rank = key(candidate);
    if (bestKey === null || compareKeys(rank, bestKey) < 0) {
      bestKey = rank;
      best = candidate;
    }
  }
  return best;
}

/**
 * Pays a concrete cost using tap-only fixed bundles (`cost` zero) together with
 * plain tap-only sources, without capping the number of tapped bundles.
 */
function buildPlanWithFreeBundles(
  startingPool: ManaPool,
  plain: readonly Candidate[],
  freeBundles: readonly PricedCandidate[],
  fixed: ManaCost,
  reserve: ColorReserve,
  nonartifactSpell: boolean,
): PaymentPlan | null {
  let availablePlain = plain.filter((source) => !nonartifactSpell || !source.restricted);
  const plainOnly = buildPlan(startingPool, availablePlain, fixed, reserve, firstOfEquals, nonartifactSpell);
  if (plainOnly !== null) return plainOnly;

  let pool = startingPool;
  const remainingBundles = [...freeBundles];
  const taps: ObjectId[] = [];
  const produces: ManaColor[] = [];
  const amounts: number[] = [];
  const activations: (PricedActivation | null)[] = [];
  const costTotal = fixed.generic + (fixed.C ?? 0) + COLORS.reduce((sum, color) => sum + fixed[color], 0);

  while (remainingBundles.length > 0) {
    const shortFromPool: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    const plainCounts = sourcesPerColor(availablePlain);
    const uncoveredByPlain: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const color of COLORS) {
      const short = Math.max(0, fixed[color] - pool[color]);
      shortFromPool[color] = short;
      uncoveredByPlain[color] = Math.max(0, short - plainCounts[color]);
    }
    const plainTotal = availablePlain.reduce((sum, entry) => sum + entry.amount, 0);
    const totalShort = Math.max(0, costTotal - spendableTotal(pool, nonartifactSpell) - plainTotal);
    const remainingAll = sourcesPerColor([
      ...availablePlain,
      ...remainingBundles.filter((bundle) => !availablePlain.some((entry) => entry.oid === bundle.oid)),
    ]);

    const chosen = pickBundle(remainingBundles, (candidate) => {
      const pips = candidate.bundle ?? candidate.colors;
      return [
        -countUsefulBundlePips(pips, uncoveredByPlain),
        -countUsefulBundlePips(pips, shortFromPool),
        plainOverlapBroken(candidate, availablePlain, shortFromPool),
        reservationsBroken(candidate, remainingAll, reserve),
        Math.max(0, totalShort - candidate.amount),
        Math.max(0, candidate.amount - totalShort),
      ];
    });
    if (chosen === undefined) break;

    const index = remainingBundles.findIndex((entry) => entry.oid === chosen.oid);
    if (index >= 0) remainingBundles.splice(index, 1);
    availablePlain = availablePlain.filter((entry) => entry.oid !== chosen.oid);

    const bundle = chosen.bundle ?? chosen.colors;
    taps.push(chosen.oid);
    produces.push(bundle[0] ?? 'C');
    amounts.push(chosen.amount);
    activations.push({ cost: chosen.cost, bundle });
    pool = bundle.reduce((next, pip) => addMana(next, pip, 1), pool);

    const rest = buildPlan(pool, availablePlain, fixed, reserve, firstOfEquals, nonartifactSpell);
    if (rest !== null) {
      return {
        taps: [...taps, ...rest.taps],
        produces: [...produces, ...rest.produces],
        amounts: [...amounts, ...rest.amounts],
        activations: [...activations, ...rest.taps.map(() => null)],
        ...(rest.restrictedTaps !== undefined && rest.restrictedTaps.length > 0
          ? { restrictedTaps: rest.restrictedTaps }
          : {}),
      };
    }
  }

  return null;
}

/** Best payable fixed expansion using plain sources and tap-only fixed bundles. */
function planWithFreeBundlesForCost(
  startingPool: ManaPool,
  plain: readonly Candidate[],
  freeBundles: readonly PricedCandidate[],
  cost: ManaCost,
  reserve: ColorReserve,
  nonartifactSpell = false,
): ConcretePaymentPlan | null {
  if (freeBundles.length === 0) return null;
  const allSources = [
    ...plain,
    ...freeBundles.filter((bundle) => !plain.some((entry) => entry.oid === bundle.oid)),
  ];
  let best: ConcretePaymentPlan | null = null;
  let bestShortfall = Number.POSITIVE_INFINITY;
  for (const fixed of concreteManaCosts(cost)) {
    const plan = buildPlanWithFreeBundles(startingPool, plain, freeBundles, fixed, reserve, nonartifactSpell);
    if (plan === null) continue;
    const shortfall = planReserveShortfall(plan, allSources, reserve);
    if (shortfall < bestShortfall) {
      best = { cost: fixed, plan };
      bestShortfall = shortfall;
    }
  }
  return best;
}

interface PricedPlanState {
  readonly pool: ManaPool;
  readonly availablePlain: readonly Candidate[];
  readonly availableBundles: readonly PricedCandidate[];
  readonly taps: readonly ObjectId[];
  readonly produces: readonly ManaColor[];
  readonly amounts: readonly number[];
  readonly activations: readonly (PricedActivation | null)[];
  readonly restrictedTaps: readonly ObjectId[];
}

function appendPlanToPricedState(state: PricedPlanState, plan: PaymentPlan): PricedPlanState {
  let pool = state.pool;
  const taps = [...state.taps];
  const produces = [...state.produces];
  const amounts = [...state.amounts];
  const activations = [...state.activations];
  const restrictedTaps = [...state.restrictedTaps];
  for (const [index, oid] of plan.taps.entries()) {
    const color = plan.produces[index] ?? 'C';
    const amount = plan.amounts[index] ?? 0;
    const activation = plan.activations?.[index] ?? null;
    taps.push(oid);
    produces.push(color);
    amounts.push(amount);
    activations.push(activation);
    const restricted = plan.restrictedTaps?.includes(oid) ?? false;
    if (restricted) restrictedTaps.push(oid);
    pool =
      activation?.bundle !== undefined
        ? activation.bundle.reduce((next, pip) => addMana(next, pip, 1), pool)
        : addMana(pool, color, amount, restricted);
  }
  return {
    pool,
    availablePlain: state.availablePlain.filter((candidate) => !plan.taps.includes(candidate.oid)),
    availableBundles: state.availableBundles.filter((candidate) => !plan.taps.includes(candidate.oid)),
    taps,
    produces,
    amounts,
    activations,
    restrictedTaps,
  };
}

/**
 * Pays `cost` by activating each of `chosen` on the way, or returns `null`.
 *
 * This is the recursion a filter needs, bounded to one level: a priced
 * source's own cost is paid out of the pool, tap-only sources, and tap-only
 * fixed bundles, and no further mana-costed activation is ever planned to fund
 * it. The pool can hold mana an earlier activation in `chosen` added, which is
 * ordinary mana by then; a source's own mana never pays its own cost, because
 * it arrives after. The plan is checked in the order `executePayment` runs it:
 * the taps that fund an activation, the activation with its cost spent from the
 * pool by `payFromPool`, then the taps for the cost itself. A choice that fails
 * anywhere is `null`, never a plan that throws.
 *
 * While funding an activation, the colored pips of the cost being paid are
 * held as a reserve beside the hand's, so a filter's `{1}` is paid with a
 * Swamp rather than the Forest the green spell needs, when there is a Swamp.
 */
function planThroughPriced(
  startingPool: ManaPool,
  plain: readonly Candidate[],
  freeBundles: readonly PricedCandidate[],
  chosen: readonly PricedCandidate[],
  cost: ManaCost,
  reserve: ColorReserve,
  nonartifactSpell: boolean,
): PaymentPlan | null {
  const funding: Record<Color, number> = { ...reserve };
  for (const color of COLORS) funding[color] = Math.max(funding[color], cost[color]);
  const initial: PricedPlanState = {
    pool: startingPool,
    // A chosen source spends its `{T}` on the priced ability, never on its tap-only one too.
    availablePlain: plain.filter((candidate) => !chosen.some((source) => source.oid === candidate.oid)),
    availableBundles: freeBundles.filter(
      (candidate) => !chosen.some((source) => source.oid === candidate.oid),
    ),
    taps: [],
    produces: [],
    amounts: [],
    activations: [],
    restrictedTaps: [],
  };

  const step = (state: PricedPlanState, index: number): PaymentPlan | null => {
    const source = chosen[index];
    if (source === undefined) {
      const rest =
        buildPlanForCost(state.pool, state.availablePlain, cost, reserve, firstOfEquals, nonartifactSpell) ??
        planWithFreeBundlesForCost(
          state.pool,
          state.availablePlain,
          state.availableBundles,
          cost,
          reserve,
          nonartifactSpell,
        );
      if (rest === null) return null;
      const done = appendPlanToPricedState(state, rest.plan);
      return payFromPool(done.pool, cost, nonartifactSpell) === null
        ? null
        : {
            taps: done.taps,
            produces: done.produces,
            amounts: done.amounts,
            activations: done.activations,
            ...(done.restrictedTaps.length ? { restrictedTaps: done.restrictedTaps } : {}),
          };
    }

    const activateWith = (fund: ConcretePaymentPlan): PaymentPlan | null => {
      const funded = appendPlanToPricedState(state, fund.plan);
      const paid = payFromPool(funded.pool, source.cost);
      if (paid === null) return null;
      const next: PricedPlanState =
        source.bundle === undefined
          ? (() => {
              const color = pricedColor(source, paid, cost);
              return {
                ...funded,
                pool: addMana(paid, color, source.amount),
                taps: [...funded.taps, source.oid],
                produces: [...funded.produces, color],
                amounts: [...funded.amounts, source.amount],
                activations: [...funded.activations, { cost: source.cost }],
              };
            })()
          : {
              ...funded,
              pool: source.bundle.reduce((acc, pip) => addMana(acc, pip, 1), paid),
              taps: [...funded.taps, source.oid],
              produces: [...funded.produces, source.bundle[0] ?? 'C'],
              amounts: [...funded.amounts, source.amount],
              activations: [...funded.activations, { cost: source.cost, bundle: source.bundle }],
            };
      return step(next, index + 1);
    };

    const plainFund = buildPlanForCost(state.pool, state.availablePlain, source.cost, funding, firstOfEquals);
    if (plainFund !== null) {
      const result = activateWith(plainFund);
      if (result !== null) return result;
      if (plainFund.plan.taps.length > 0 && state.availableBundles.length > 0) {
        const bundleOnlyFund = planWithFreeBundlesForCost(
          state.pool,
          [],
          state.availableBundles,
          source.cost,
          funding,
          false,
        );
        if (bundleOnlyFund !== null) {
          const fallback = activateWith(bundleOnlyFund);
          if (fallback !== null) return fallback;
        }
      }
      return null;
    }

    const mixedFund = planWithFreeBundlesForCost(
      state.pool,
      state.availablePlain,
      state.availableBundles,
      source.cost,
      funding,
      false,
    );
    return mixedFund === null ? null : activateWith(mixedFund);
  };

  return step(initial, 0);
}

/**
 * A plan that activates tap-only fixed bundles or mana-costed priced sources,
 * tried only once no plan of plain tap-only sources pays. That order is the
 * compatibility promise: every board the planner paid before priced sources
 * existed pays with the same taps.
 */
export function planWithPriced(
  pool: ManaPool,
  plain: readonly Candidate[],
  priced: readonly PricedCandidate[],
  cost: ManaCost,
  reserve: ColorReserve,
  nonartifactSpell = false,
): PaymentPlan | null {
  const freeBundles = priced.filter((source) => manaValue(source.cost) === 0);
  const paidPriced = priced.filter((source) => manaValue(source.cost) > 0);
  if (freeBundles.length > 0) {
    const freePlan = planWithFreeBundlesForCost(pool, plain, freeBundles, cost, reserve, nonartifactSpell);
    if (freePlan !== null) return freePlan.plan;
  }
  for (const chosen of pricedChoices(paidPriced)) {
    const plan = planThroughPriced(pool, plain, freeBundles, chosen, cost, reserve, nonartifactSpell);
    if (plan !== null) return plan;
  }
  return null;
}
