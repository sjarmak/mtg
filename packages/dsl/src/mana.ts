/**
 * Structured mana costs. A cost is never a string in the DSL — it is a
 * generic amount, fixed-color counters, and optional flexible-symbol counts,
 * so mana value, color identity and Forge-script emission are mechanical.
 */
import { z } from 'zod';
import type { Color } from './vocabulary';
import { COLORS, sortColors } from './vocabulary';

/**
 * The ten canonical two-color hybrid shards, in stable print order.
 *
 * This remains narrower than every flexible symbol Magic has printed:
 * monocolored hybrid, Phyrexian and snow each have different payment and mana
 * value rules, so treating them as this shape would erase rules information.
 */
export const HYBRID_MANA_PAIRS = [
  'W/U',
  'U/B',
  'B/R',
  'R/G',
  'G/W',
  'W/B',
  'U/R',
  'B/G',
  'R/W',
  'G/U',
] as const;

export const HybridManaPairSchema = z.enum(HYBRID_MANA_PAIRS);
export type HybridManaPair = z.infer<typeof HybridManaPairSchema>;

export const HYBRID_MANA_COLORS: Readonly<Record<HybridManaPair, readonly [Color, Color]>> = {
  'W/U': ['W', 'U'],
  'U/B': ['U', 'B'],
  'B/R': ['B', 'R'],
  'R/G': ['R', 'G'],
  'G/W': ['G', 'W'],
  'W/B': ['W', 'B'],
  'U/R': ['U', 'R'],
  'B/G': ['B', 'G'],
  'R/W': ['R', 'W'],
  'G/U': ['G', 'U'],
};

const HybridManaCountsSchema = z
  .partialRecord(HybridManaPairSchema, z.int().positive())
  .refine((counts) => Object.keys(counts).length > 0, 'hybrid mana must contain at least one symbol');

const PhyrexianManaCountsSchema = z
  .partialRecord(z.enum(['W', 'U', 'B', 'R', 'G']), z.int().positive())
  .refine((counts) => Object.keys(counts).length > 0, 'Phyrexian mana must contain at least one symbol');

/**
 * CR 107.4e: monocolored hybrid ("two-brid") symbols `{2/W}`, `{2/U}`, `{2/B}`,
 * `{2/R}`, `{2/G}`, each payable with either two mana of any type or one mana of
 * that color, contributing 2 to mana value (CR 202.3f) and adding that color to
 * the object's color (CR 202.2).
 */
const TwobridManaCountsSchema = z
  .partialRecord(z.enum(['W', 'U', 'B', 'R', 'G']), z.int().positive())
  .refine((counts) => Object.keys(counts).length > 0, 'twobrid mana must contain at least one symbol');

export const ManaCostSchema = z.strictObject({
  generic: z.int().default(0),
  W: z.int().default(0),
  U: z.int().default(0),
  B: z.int().default(0),
  R: z.int().default(0),
  G: z.int().default(0),
  /**
   * CR 107.4c: explicit colorless mana pips (`{C}`), payable only with colorless
   * mana (`pool.C`), never colored mana. Optional with no default so every
   * pre-`{C}` card, event, and replay keeps its exact byte shape.
   */
  C: z.int().positive().optional(),
  /**
   * CR 107.3f / 601.2b: this cost has an `{X}` component whose value the
   * caster announces when casting. `false` on every cost DSL v0 could print
   * before this field existed, which is what keeps a state written before X
   * existed byte-identical after it.
   *
   * X never contributes to `generic` here — CR 707.3 sets it to 0 for any
   * object not on the stack, and a cost with `hasX: true` and no chosen value
   * is exactly that object. `resolveX` is the one place a chosen value is
   * folded in, and only for the cast in progress.
   */
  hasX: z.boolean().default(false),
  /**
   * CR 107.3: the printed cost holds `{X}` two or three times, as in `{X}{X}` or
   * `{X}{X}{X}` (Astral Cornucopia), so each point of the one announced X is paid
   * multiple times. Absent means one `{X}` symbol, which keeps every cost printed
   * before this field existed byte-identical. It means nothing without `hasX`.
   */
  xSymbols: z.union([z.literal(2), z.literal(3)]).optional(),
  /**
   * Two-color hybrid symbols, counted by printed pair.
   *
   * Optional with no default so every pre-hybrid card, event and replay keeps
   * its byte shape. A symbol is one disjunctive obligation, never generic mana.
   */
  hybrid: HybridManaCountsSchema.optional(),
  phyrexian: PhyrexianManaCountsSchema.optional(),
  twobrid: TwobridManaCountsSchema.optional(),
});

export type ManaCost = z.infer<typeof ManaCostSchema>;
export type ManaCostInput = z.input<typeof ManaCostSchema>;

export const ZERO_MANA_COST: ManaCost = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };

/**
 * `ManaCostSchema` minus engine-only `hasX` and `hybrid`: the cost shape offered to a model, for
 * every prompt that puts a cost in front of one, whether it is pricing a
 * spell (`packages/setgen/src/filled.ts`) or an activation
 * (`ModelActivationCostSchema` below). Reusing the full schema in either place
 * would rename every recorded fixture that shows it a field the prompt never
 * teaches the model to use — the model would be guessing, and a guess that
 * happened to say `true` would print an `{X}` no design note asked for.
 *
 * One definition rather than two: `filled.ts` used to derive this locally,
 * but `ModelActivationCostSchema` needed the identical omission on its nested
 * `mana` field, and a second derivation is a second chance for the two to
 * drift apart the next time `ManaCostSchema` grows a field neither prompt is
 * ready to offer.
 */
export const ModelManaCostSchema = ManaCostSchema.omit({
  C: true,
  hasX: true,
  hybrid: true,
  xSymbols: true,
  phyrexian: true,
  twobrid: true,
});
export type ModelManaCost = z.infer<typeof ModelManaCostSchema>;

/** Hostile-input ceiling for a value chosen while casting an X spell. */
export const MAX_CHOSEN_X = 20;

export function addManaCost(base: ManaCost, extra: ManaCost, times = 1): ManaCost {
  if (times === 0) return base;
  const hybrid: Partial<Record<HybridManaPair, number>> = { ...base.hybrid };
  for (const [pair, count] of Object.entries(extra.hybrid ?? {}) as [HybridManaPair, number][]) {
    hybrid[pair] = (hybrid[pair] ?? 0) + count * times;
  }
  const c = (base.C ?? 0) + (extra.C ?? 0) * times;
  return {
    generic: base.generic + extra.generic * times,
    W: base.W + extra.W * times,
    U: base.U + extra.U * times,
    B: base.B + extra.B * times,
    R: base.R + extra.R * times,
    G: base.G + extra.G * times,
    ...(c > 0 ? { C: c } : {}),
    hasX: base.hasX,
    ...(Object.keys(hybrid).length === 0 ? {} : { hybrid }),
    ...phyrexianSum(base, extra, times),
    ...twobridSum(base, extra, times),
  };
}

function phyrexianSum(base: ManaCost, extra: ManaCost, times: number): Pick<ManaCost, 'phyrexian'> {
  const total: Partial<Record<Color, number>> = { ...base.phyrexian };
  for (const color of COLORS) {
    const added = (extra.phyrexian?.[color] ?? 0) * times;
    if (added > 0) total[color] = (total[color] ?? 0) + added;
  }
  return Object.keys(total).length === 0 ? {} : { phyrexian: total };
}

function twobridSum(base: ManaCost, extra: ManaCost, times: number): Pick<ManaCost, 'twobrid'> {
  const total: Partial<Record<Color, number>> = { ...base.twobrid };
  for (const color of COLORS) {
    const added = (extra.twobrid?.[color] ?? 0) * times;
    if (added > 0) total[color] = (total[color] ?? 0) + added;
  }
  return Object.keys(total).length === 0 ? {} : { twobrid: total };
}

/** Builds a complete cost from a partial one; every unset counter is 0. */
export function mana(parts: ManaCostInput = {}): ManaCost {
  const hybrid = parts.hybrid;
  return {
    generic: parts.generic ?? 0,
    W: parts.W ?? 0,
    U: parts.U ?? 0,
    B: parts.B ?? 0,
    R: parts.R ?? 0,
    G: parts.G ?? 0,
    ...(parts.C !== undefined && parts.C > 0 ? { C: parts.C } : {}),
    hasX: parts.hasX ?? false,
    ...(parts.xSymbols === undefined ? {} : { xSymbols: parts.xSymbols }),
    ...(hybrid === undefined ? {} : { hybrid: { ...hybrid } }),
    ...(parts.phyrexian === undefined ? {} : { phyrexian: { ...parts.phyrexian } }),
    ...(parts.twobrid === undefined ? {} : { twobrid: { ...parts.twobrid } }),
  };
}

/**
 * Folds the caster's announced X into `generic` (CR 601.2b announces X before
 * anything else is paid; CR 107.3f: X is the value chosen, never negative).
 *
 * Pure and total: a cost with no X returns unchanged, so every caller can run
 * this over every cost rather than branching on `hasX` itself.
 */
export function resolveX(cost: ManaCost, chosen: number, symbols = cost.xSymbols ?? 1): ManaCost {
  if (!cost.hasX) return cost;
  const { xSymbols: _xSymbols, ...rest } = cost;
  return {
    ...rest,
    generic: cost.generic + Math.max(0, chosen) * Math.max(1, symbols),
    hasX: false,
    ...(cost.hybrid === undefined ? {} : { hybrid: { ...cost.hybrid } }),
    ...(cost.phyrexian === undefined ? {} : { phyrexian: { ...cost.phyrexian } }),
    ...(cost.twobrid === undefined ? {} : { twobrid: { ...cost.twobrid } }),
  };
}

/** Total converted cost: generic plus every colored pip (CR 202.3f: each `{2/C}` contributes 2). */
export function manaValue(cost: ManaCost): number {
  return (
    cost.generic +
    (cost.C ?? 0) +
    COLORS.reduce((sum, color) => sum + cost[color], 0) +
    hybridPips(cost).reduce((sum, [, count]) => sum + count, 0) +
    phyrexianPips(cost).length +
    twobridPips(cost).reduce((sum, [, count]) => sum + count * 2, 0)
  );
}

/** Number of colored pips per color, in WUBRG order. */
export function colorPips(cost: ManaCost): ReadonlyArray<readonly [Color, number]> {
  return COLORS.map((color) => [color, cost[color]] as const);
}

/** Color identity implied by the cost, WUBRG-sorted. Empty for colorless costs. */
export function colorsFromCost(cost: ManaCost): Color[] {
  const colors = new Set<Color>(COLORS.filter((color) => cost[color] > 0));
  for (const [pair] of hybridPips(cost)) {
    for (const color of HYBRID_MANA_COLORS[pair]) colors.add(color);
  }
  for (const color of phyrexianPips(cost)) colors.add(color);
  for (const [color] of twobridPips(cost)) colors.add(color);
  return sortColors([...colors]);
}

export function phyrexianPips(cost: ManaCost): readonly Color[] {
  return COLORS.flatMap((color) => Array.from({ length: cost.phyrexian?.[color] ?? 0 }, () => color));
}

/** Present monocolored two-brid counts in canonical WUBRG order. */
export function twobridPips(cost: ManaCost): ReadonlyArray<readonly [Color, number]> {
  const counts = cost.twobrid;
  if (counts === undefined) return [];
  return COLORS.flatMap((color) => {
    const count = counts[color];
    return count === undefined ? [] : [[color, count] as const];
  });
}

export function settlePhyrexian(cost: ManaCost, lifePaid: readonly Color[] = []): ManaCost | null {
  if (cost.phyrexian === undefined) return lifePaid.length === 0 ? cost : null;
  const { phyrexian, ...rest } = cost;
  const settled: Record<Color, number> = { W: rest.W, U: rest.U, B: rest.B, R: rest.R, G: rest.G };
  const owed = new Map<Color, number>();
  for (const color of lifePaid) owed.set(color, (owed.get(color) ?? 0) + 1);
  for (const color of COLORS) {
    const printed = phyrexian[color] ?? 0;
    const byLife = owed.get(color) ?? 0;
    if (byLife > printed) return null;
    settled[color] += printed - byLife;
  }
  return { ...rest, ...settled };
}

/** Present hybrid pair counts in their one canonical order. */
export function hybridPips(cost: ManaCost): ReadonlyArray<readonly [HybridManaPair, number]> {
  const counts = cost.hybrid;
  if (counts === undefined) return [];
  return HYBRID_MANA_PAIRS.flatMap((pair) => {
    const count = counts[pair];
    return count === undefined ? [] : [[pair, count] as const];
  });
}

/**
 * Canonical printed cost, e.g. `{1}{R}` or `{0}` for a free colorless cost.
 * `{X}` prints first (CR 202.3), ahead of generic, exactly as Magic templates
 * it — "{X}{R}", never "{R}{X}".
 */
export function formatManaCost(cost: ManaCost): string {
  const colorless = Array.from({ length: Math.max(0, cost.C ?? 0) }, () => '{C}');
  const pips = COLORS.flatMap((color) =>
    Array.from({ length: Math.max(0, cost[color]) }, () => `{${color}}`),
  );
  const x = cost.hasX ? Array.from({ length: cost.xSymbols ?? 1 }, () => '{X}') : [];
  const hybrid = [
    ...twobridPips(cost).flatMap(([color, count]) => Array.from({ length: count }, () => `{2/${color}}`)),
    ...hybridPips(cost).flatMap(([pair, count]) => Array.from({ length: count }, () => `{${pair}}`)),
    ...phyrexianPips(cost).map((color) => `{${color}/P}`),
  ];
  const generic =
    cost.generic > 0 || (colorless.length === 0 && pips.length === 0 && hybrid.length === 0 && x.length === 0)
      ? [`{${cost.generic}}`]
      : [];
  return [...x, ...generic, ...colorless, ...pips, ...hybrid].join('');
}

/** True when the cost has no colored pips at all. */
export function isColorless(cost: ManaCost): boolean {
  return (
    COLORS.every((color) => cost[color] === 0) &&
    hybridPips(cost).length === 0 &&
    phyrexianPips(cost).length === 0 &&
    twobridPips(cost).length === 0
  );
}

/**
 * Every fixed-color cost that can pay the same two-color hybrid and monocolored
 * two-brid (`{2/C}`) symbols.
 *
 * Counts expand by allocations rather than individual bits: `{W/U}{W/U}` has
 * three distinct fixed costs, not four paths with `{W}{U}` duplicated. Pair
 * groups still backtrack against one another, which is required for a cost such
 * as `{W/U}{W/B}` with only an Island and a Plains available. Each `{2/C}`
 * symbol expands to either `{C}` (first, cheaper) or `{2}`.
 */
export function concreteManaCosts(cost: ManaCost): readonly ManaCost[] {
  const pairs = hybridPips(cost);
  const twobrids = twobridPips(cost);
  if (pairs.length === 0 && twobrids.length === 0) return [cost];

  const { hybrid: _hybrid, twobrid: _twobrid, ...fixed } = cost;
  let choices: ManaCost[] = [fixed];
  for (const [pair, count] of pairs) {
    const [first, second] = HYBRID_MANA_COLORS[pair];
    choices = choices.flatMap((choice) =>
      Array.from({ length: count + 1 }, (_, secondCount): ManaCost => ({
        ...choice,
        [first]: choice[first] + count - secondCount,
        [second]: choice[second] + secondCount,
      })),
    );
  }
  for (const [color, count] of twobrids) {
    choices = choices.flatMap((choice) =>
      Array.from({ length: count + 1 }, (_, genericPips): ManaCost => ({
        ...choice,
        generic: choice.generic + genericPips * 2,
        [color]: choice[color] + count - genericPips,
      })),
    );
  }

  const unique = new Map<string, ManaCost>();
  for (const choice of choices) {
    const key = `${choice.generic}:${COLORS.map((color) => choice[color]).join('/')}`;
    if (!unique.has(key)) unique.set(key, choice);
  }
  return [...unique.values()];
}
