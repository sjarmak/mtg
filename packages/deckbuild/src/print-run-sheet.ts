/**
 * Paper-accurate circular print-run collation (track-sheet slicing).
 *
 * Real Wizards of the Coast boosters are cut sequentially from circular tracks
 * on 11x11 (121-card) uncut sheets rather than sampled independently with
 * replacement or rejection. For large sets with 101 commons, C1/C2 collation
 * splits two sheets into four runs (`A`, `B`, `C1`, `C2`), and each booster
 * pulls contiguous circular slices from a weighted layout of runs (with foil
 * packs displacing one card from a run to yield a 9-common layout).
 *
 * This module owns only the representation-neutral slicer and validator; the
 * verified factory sequences for official sets live in `official-print-runs.ts`.
 * When a sheet lacks layouts matching a requested slot count, or a partially
 * reduced card pool drops too many cards from a run to guarantee a full
 * duplicate-free draw, callers fall back cleanly to `color-balanced-sheet.ts`
 * or `weighted-sheet.ts`.
 */
import { nextInt, type Rng } from './rng';
import { SealedPoolError } from './sealed';

/** One contiguous circular slice drawn from a named factory print run. */
export interface PrintRunSlice {
  readonly run: string;
  readonly count: number;
}

/** One weighted pack-cutting configuration across named runs. */
export interface PrintRunLayout {
  readonly weight: number;
  readonly slices: readonly PrintRunSlice[];
}

/**
 * Optional factory print-run specification attached to a `CollationSheet`.
 *
 * `layouts` may hold layouts for multiple slot counts on the same sheet (for
 * example both 10-common standard packs and 9-common foil-replacement packs);
 * at draw time only layouts whose slice counts sum to the requested slot count
 * are eligible.
 */
export interface CollationPrintRuns {
  readonly runs: Readonly<Record<string, readonly string[]>>;
  readonly layouts: readonly PrintRunLayout[];
  /** Published source URL / attribution for the verified sheet reconstruction. */
  readonly source?: string | undefined;
}

interface ResolvedSlice<CardType> {
  readonly run: readonly CardType[];
  readonly count: number;
}

interface ResolvedLayout<CardType> {
  readonly weight: number;
  readonly slices: readonly ResolvedSlice<CardType>[];
}

/** Pre-resolved print-run layouts grouped by exact slot count. */
export interface ResolvedPrintRuns<CardType> {
  readonly bySlotCount: ReadonlyMap<number, readonly ResolvedLayout<CardType>[]>;
}

/** Matches `collation.ts`'s 32-bit sampler weight limit. */
const MAX_PRINT_RUN_WEIGHT = 2 ** 32;

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Checks whether every slice in `slices` is guaranteed to draw `slice.count`
 * distinct cards not already taken by earlier slices, regardless of where each
 * circular slice starts.
 *
 * For disjoint runs (such as C1/C2 common runs A, B, C1 or A, B, C2, and
 * uncommon runs A, B, C, D), every pairwise overlap is zero so this reduces to
 * `distinctInRun >= slice.count`. For overlapping runs it enforces the exact
 * worst-case remaining distinct count so `drawPrintRunSheet` can never stall or
 * return a short or duplicated draw.
 */
function slicesAlwaysFill<CardType>(
  slices: readonly { readonly distinct: ReadonlySet<CardType>; readonly count: number }[],
): boolean {
  for (let index = 0; index < slices.length; index += 1) {
    const current = slices[index];
    if (current === undefined) return false;
    let maxTakenFromCurrent = 0;
    for (let prior = 0; prior < index; prior += 1) {
      const earlier = slices[prior];
      if (earlier === undefined) return false;
      let overlap = 0;
      for (const card of earlier.distinct) {
        if (current.distinct.has(card)) overlap += 1;
      }
      maxTakenFromCurrent += Math.min(earlier.count, overlap);
    }
    if (current.distinct.size - maxTakenFromCurrent < current.count) return false;
  }
  return true;
}

/**
 * Validates the structural integrity of a sheet's `printRuns` block and maps
 * its card ids onto the resolved sheet entries.
 *
 * Structural mistakes (empty run map, empty layouts, non-positive weights or
 * counts, unknown run name, weights exceeding 2^32) throw `SealedPoolError` up
 * front. Card ids absent from `sheetCardsById` are skipped cleanly so a
 * partially reduced set either slices over the surviving cards in factory order
 * or falls back when any layout for a slot count can no longer fill cleanly.
 */
export function resolvePrintRuns<CardType>(
  sheetName: string,
  printRuns: CollationPrintRuns,
  sheetCardsById: ReadonlyMap<string, CardType>,
): ResolvedPrintRuns<CardType> {
  const rawRunEntries = Object.entries(printRuns.runs);
  if (rawRunEntries.length === 0) {
    throw new SealedPoolError(`sheet ${sheetName} printRuns defines no runs`);
  }
  if (printRuns.layouts.length === 0) {
    throw new SealedPoolError(`sheet ${sheetName} printRuns defines no layouts`);
  }

  const resolvedRuns = new Map<
    string,
    { readonly cards: readonly CardType[]; readonly distinct: ReadonlySet<CardType> }
  >();
  for (const [runName, rawIds] of rawRunEntries) {
    if (runName.length === 0) {
      throw new SealedPoolError(`sheet ${sheetName} printRuns contains an empty run name`);
    }
    if (rawIds.length === 0) {
      throw new SealedPoolError(`sheet ${sheetName} printRuns run ${runName} is empty`);
    }
    const cards: CardType[] = [];
    for (const id of rawIds) {
      const card = sheetCardsById.get(id);
      if (card !== undefined) cards.push(card);
    }
    resolvedRuns.set(runName, { cards, distinct: new Set(cards) });
  }

  // Group layouts by requested slot count; if any layout in a slot-count group
  // cannot fill cleanly on the reduced sheet, drop that slot-count group whole
  // so `canDrawPrintRun` falls back cleanly rather than distorting weights.
  const grouped = new Map<number, ResolvedLayout<CardType>[]>();
  const unusableSlotCounts = new Set<number>();

  for (const layout of printRuns.layouts) {
    if (!positiveInteger(layout.weight)) {
      throw new SealedPoolError(
        `sheet ${sheetName} printRuns layout weight ${String(layout.weight)} is not a positive whole number`,
      );
    }
    if (layout.slices.length === 0) {
      throw new SealedPoolError(`sheet ${sheetName} printRuns layout defines no slices`);
    }
    let totalCount = 0;
    const slices: ResolvedSlice<CardType>[] = [];
    const feasibility: { readonly distinct: ReadonlySet<CardType>; readonly count: number }[] = [];
    for (const slice of layout.slices) {
      const resolvedRun = resolvedRuns.get(slice.run);
      if (resolvedRun === undefined) {
        throw new SealedPoolError(
          `sheet ${sheetName} printRuns layout references unknown run ${slice.run}`,
        );
      }
      if (!positiveInteger(slice.count)) {
        throw new SealedPoolError(
          `sheet ${sheetName} printRuns slice on ${slice.run} has invalid count ${String(slice.count)}`,
        );
      }
      totalCount += slice.count;
      slices.push({ run: resolvedRun.cards, count: slice.count });
      feasibility.push({ distinct: resolvedRun.distinct, count: slice.count });
    }
    if (!slicesAlwaysFill(feasibility)) {
      unusableSlotCounts.add(totalCount);
      continue;
    }
    const bucket = grouped.get(totalCount) ?? [];
    bucket.push({ weight: layout.weight, slices });
    grouped.set(totalCount, bucket);
  }

  const bySlotCount = new Map<number, readonly ResolvedLayout<CardType>[]>();
  for (const [slotCount, layouts] of grouped) {
    if (unusableSlotCounts.has(slotCount)) continue;
    const totalWeight = layouts.reduce((sum, layout) => sum + layout.weight, 0);
    if (!positiveInteger(totalWeight) || totalWeight > MAX_PRINT_RUN_WEIGHT) {
      throw new SealedPoolError(
        `sheet ${sheetName} printRuns weights for slot count ${String(slotCount)} exceed the supported range`,
      );
    }
    bySlotCount.set(slotCount, layouts);
  }

  return { bySlotCount };
}

/** Whether `printRuns` can cleanly serve a slot of `slotCount` cards without fallback. */
export function canDrawPrintRun<CardType>(
  printRuns: ResolvedPrintRuns<CardType> | null,
  slotCount: number,
): boolean {
  if (printRuns === null) return false;
  const layouts = printRuns.bySlotCount.get(slotCount);
  return layouts !== undefined && layouts.length > 0;
}

function chooseLayout<CardType>(
  layouts: readonly ResolvedLayout<CardType>[],
  rng: Rng,
): readonly [ResolvedLayout<CardType>, Rng] {
  const total = layouts.reduce((sum, layout) => sum + layout.weight, 0);
  const [roll, advanced] = nextInt(rng, total);
  let cursor = roll;
  for (const layout of layouts) {
    cursor -= layout.weight;
    if (cursor < 0) return [layout, advanced];
  }
  const last = layouts[layouts.length - 1];
  if (last === undefined) throw new SealedPoolError('print-run sheet has no layout to choose from');
  return [last, advanced];
}

/**
 * Draws `slotCount` distinct cards by choosing a weighted layout and slicing
 * each run circularly from a uniform random start index.
 *
 * Contiguous run order is preserved in the returned slice so pack adjacency
 * matches physical factory cutting. Within one sheet draw, any card already
 * selected is skipped while advancing circularly around the run.
 */
export function drawPrintRunSheet<CardType>(
  printRuns: ResolvedPrintRuns<CardType>,
  slotCount: number,
  rng: Rng,
): readonly [readonly CardType[], Rng] {
  const layouts = printRuns.bySlotCount.get(slotCount);
  if (layouts === undefined || layouts.length === 0) {
    throw new SealedPoolError(`print-run sheet has no layout for slot count ${String(slotCount)}`);
  }
  const [layout, afterLayout] = chooseLayout(layouts, rng);
  let current = afterLayout;
  const drawn: CardType[] = [];
  const selected = new Set<CardType>();

  for (const slice of layout.slices) {
    const { run, count } = slice;
    const [start, advanced] = nextInt(current, run.length);
    current = advanced;
    let taken = 0;
    for (let step = 0; step < run.length && taken < count; step += 1) {
      const card = run[(start + step) % run.length];
      if (card === undefined || selected.has(card)) continue;
      selected.add(card);
      drawn.push(card);
      taken += 1;
    }
    if (taken < count) {
      throw new SealedPoolError(
        `print-run slice needed ${String(count)} distinct cards but drew ${String(taken)}`,
      );
    }
  }

  return [drawn, current];
}
