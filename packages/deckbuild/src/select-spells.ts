/**
 * Spell selection: pool playables -> 23 spells on a target curve.
 *
 * Three passes, in this order, because that is the order the constraints bind:
 *
 * 1. **Curve fill.** Walk the buckets in `curvePriority` (2-4 first) and take
 *    the best cards in each. Each bucket reserves part of the creature floor
 *    first, so a bucket does not fill itself entirely with spells and leave the
 *    floor unreachable later.
 * 2. **Overflow.** Buckets the pool could not fill leave slots open; fill them
 *    with the best remaining cards regardless of mana value. A deck that is 40
 *    cards with a lumpy curve beats a deck that is 36 cards with a perfect one.
 * 3. **Creature-floor repair.** If the floor is still unmet, swap the weakest
 *    selected non-creature for the strongest unselected creature, preferring a
 *    creature in the same bucket so the curve survives the swap.
 *
 * The achieved curve is recomputed from the final selection, so the reported
 * shape is always what was actually built, never what was intended.
 */
import { apportion } from '@mtg/dsl';
import type { DeckBuildConfig } from './config';
import { spellCount } from './config';
import type { CurveBucket, CurveHistogram } from './curve-bucket';
import { CURVE_BUCKETS, emptyCurveHistogram } from './curve-bucket';
import type { PoolCard } from './evaluate';
import { comparePoolCards } from './evaluate';

export interface SpellSelection {
  /** The chosen spells, best-pick first. */
  readonly spells: readonly PoolCard[];
  readonly achievedCurve: CurveHistogram;
  readonly creatureCount: number;
  /** Playables the pool offered but the deck did not take, best-first. */
  readonly leftovers: readonly PoolCard[];
}

function groupByBucket(playables: readonly PoolCard[]): ReadonlyMap<CurveBucket, PoolCard[]> {
  const groups = new Map<CurveBucket, PoolCard[]>(CURVE_BUCKETS.map((bucket) => [bucket, []]));
  for (const playable of playables) {
    groups.get(playable.bucket)?.push(playable);
  }
  for (const group of groups.values()) group.sort(comparePoolCards);
  return groups;
}

/**
 * Splits the creature floor across buckets in proportion to their curve
 * targets, so the floor is pursued where the deck actually has slots.
 */
function creatureQuotaByBucket(config: DeckBuildConfig): ReadonlyMap<CurveBucket, number> {
  const weights = CURVE_BUCKETS.map((bucket) => config.targetCurve[bucket]);
  const quotas = apportion(config.minCreatures, weights);
  return new Map(CURVE_BUCKETS.map((bucket, index) => [bucket, quotas[index] ?? 0]));
}

/**
 * The bucket a zero-cost card competes in when the curve asks for no zero-drops.
 *
 * `mtg-odaj`. Every stated curve in this package has `targetCurve[0] === 0`,
 * which was written when a zero-cost card could not exist, and `fillCurve`
 * skips a bucket it is asked for nothing from. So a free spell was structurally
 * excluded from curve fill whatever `evaluateCard` scored it, and reached a
 * deck only if the pool left slots for `fillOverflow`. A card that costs
 * nothing satisfies any slot a card costing one would, so it competes for the
 * cheapest slot the curve does ask for, on score, against the cards already
 * there. A curve that does state a zero-drop target fills bucket 0 normally and
 * this returns null.
 */
function zeroCostHost(config: DeckBuildConfig): CurveBucket | null {
  if (config.targetCurve[0] > 0) return null;
  return CURVE_BUCKETS.find((bucket) => config.targetCurve[bucket] > 0) ?? null;
}

/**
 * Maximum score deficit a MV-1 (or hosted MV-0) card may have relative to an
 * unselected MV-2/3 playable and still claim a dedicated 1-drop curve slot.
 * Strong 1-drops stay on curve; weak filler yields its slot to `fillOverflow`.
 */
const ONE_DROP_MAX_QUALITY_DELTA = 0.35;

/**
 * Maximum score deficit a non-1-drop curve candidate may have relative to the
 * best unselected on-color playable overall before yielding its curve slot to
 * `fillOverflow`. Prevents weak filler from displacing bombs or premium removal.
 */
const BUCKET_MAX_QUALITY_DELTA = 1.75;

/**
 * Maximum score drop allowed when swapping a selected non-creature for an
 * unselected creature to reach `minCreatures`. Stops the floor repair from
 * cutting premium removal or bombs for severely negative creatures.
 */
const CREATURE_FLOOR_MAX_QUALITY_DELTA = 1.75;

function fillCurve(
  groups: ReadonlyMap<CurveBucket, PoolCard[]>,
  config: DeckBuildConfig,
  taken: Set<number>,
): PoolCard[] {
  const quotas = creatureQuotaByBucket(config);
  const host = zeroCostHost(config);
  const selected: PoolCard[] = [];
  const visited = new Set<CurveBucket>();
  let yieldedSlots = 0;

  const overflowAlternative = (): PoolCard | undefined => {
    const pool: PoolCard[] = [];
    for (const bucket of CURVE_BUCKETS) {
      const cards = (groups.get(bucket) ?? []).filter((card) => !taken.has(card.poolIndex));
      if (visited.has(bucket) || config.targetCurve[bucket] <= 0) {
        pool.push(...cards);
      } else {
        // The top `targetCurve[bucket]` cards in an unvisited bucket already have
        // dedicated curve slots; only cards beyond that target compete for overflow.
        pool.push(...cards.slice(config.targetCurve[bucket]));
      }
    }
    pool.sort(comparePoolCards);
    return pool[yieldedSlots];
  };

  for (const bucket of config.curvePriority) {
    visited.add(bucket);
    const target = config.targetCurve[bucket];
    if (target <= 0) continue;
    const own = groups.get(bucket) ?? [];
    let candidates = bucket === host ? [...own, ...(groups.get(0) ?? [])].sort(comparePoolCards) : own;
    if (bucket === 1) {
      const unselectedEarlyMid = [...(groups.get(2) ?? []), ...(groups.get(3) ?? [])]
        .filter((card) => !taken.has(card.poolIndex))
        .sort(comparePoolCards);
      if (unselectedEarlyMid.length > 0) {
        const eligible: PoolCard[] = [];
        let altIndex = 0;
        for (const candidate of candidates) {
          if (taken.has(candidate.poolIndex)) continue;
          const alternative = unselectedEarlyMid[altIndex];
          if (alternative !== undefined && candidate.score + ONE_DROP_MAX_QUALITY_DELTA < alternative.score) {
            altIndex += 1;
            if (eligible.length + altIndex >= target) break;
            continue;
          }
          eligible.push(candidate);
          if (eligible.length + altIndex >= target) break;
        }
        candidates = eligible;
      }
    }
    const creatureQuota = Math.min(quotas.get(bucket) ?? 0, target);

    let picked = 0;
    for (const candidate of candidates) {
      if (picked >= creatureQuota) break;
      if (taken.has(candidate.poolIndex) || !candidate.isCreature) continue;
      if (bucket !== 1) {
        const alt = overflowAlternative();
        if (alt !== undefined && alt.score > candidate.score + BUCKET_MAX_QUALITY_DELTA) {
          yieldedSlots += 1;
          break;
        }
      }
      taken.add(candidate.poolIndex);
      selected.push(candidate);
      picked += 1;
    }
    for (const candidate of candidates) {
      if (picked >= target) break;
      if (taken.has(candidate.poolIndex)) continue;
      if (bucket !== 1) {
        const alt = overflowAlternative();
        if (alt !== undefined && alt.score > candidate.score + BUCKET_MAX_QUALITY_DELTA) {
          yieldedSlots += 1;
          break;
        }
      }
      taken.add(candidate.poolIndex);
      selected.push(candidate);
      picked += 1;
    }
  }
  return selected;
}

function fillOverflow(
  playables: readonly PoolCard[],
  wanted: number,
  taken: Set<number>,
  selected: PoolCard[],
): void {
  for (const candidate of playables) {
    if (selected.length >= wanted) return;
    if (taken.has(candidate.poolIndex)) continue;
    taken.add(candidate.poolIndex);
    selected.push(candidate);
  }
}

/**
 * Swaps the weakest selected non-creature for the strongest unselected
 * creature until the floor is met or no swap remains. Same-bucket creatures are
 * preferred so a repair does not distort the curve.
 */
function repairCreatureFloor(
  playables: readonly PoolCard[],
  config: DeckBuildConfig,
  taken: Set<number>,
  selected: PoolCard[],
): void {
  const isTaken = (candidate: PoolCard): boolean => taken.has(candidate.poolIndex);

  for (;;) {
    const creatures = selected.filter((candidate) => candidate.isCreature).length;
    if (creatures >= config.minCreatures) return;

    const nonCreatures = selected.filter((candidate) => !candidate.isCreature).sort(comparePoolCards);
    const weakest = nonCreatures[nonCreatures.length - 1];
    if (weakest === undefined) return;

    const spare = playables.filter((candidate) => candidate.isCreature && !isTaken(candidate));
    const sameBucket = spare.find((candidate) => candidate.bucket === weakest.bucket);
    const replacement =
      sameBucket !== undefined && weakest.score - sameBucket.score <= CREATURE_FLOOR_MAX_QUALITY_DELTA
        ? sameBucket
        : spare[0];
    if (replacement === undefined) return;
    if (weakest.score - replacement.score > CREATURE_FLOOR_MAX_QUALITY_DELTA) return;

    const position = selected.indexOf(weakest);
    if (position < 0) return;
    selected.splice(position, 1, replacement);
    taken.delete(weakest.poolIndex);
    taken.add(replacement.poolIndex);
  }
}

function histogramOf(cards: readonly PoolCard[]): CurveHistogram {
  const histogram = emptyCurveHistogram();
  for (const card of cards) histogram[card.bucket] += 1;
  return histogram;
}

/**
 * Selects the deck's spells from the pool cards playable in the chosen colors.
 * `playables` must already be filtered to legal colors and sorted best-first.
 */
export function selectSpells(playables: readonly PoolCard[], config: DeckBuildConfig): SpellSelection {
  const wanted = spellCount(config);
  const groups = groupByBucket(playables);
  const taken = new Set<number>();

  const selected = fillCurve(groups, config, taken);
  fillOverflow(playables, wanted, taken, selected);
  repairCreatureFloor(playables, config, taken, selected);

  const spells = [...selected].sort(comparePoolCards);
  return {
    spells,
    achievedCurve: histogramOf(spells),
    creatureCount: spells.filter((spell) => spell.isCreature).length,
    leftovers: playables.filter((candidate) => !taken.has(candidate.poolIndex)),
  };
}
