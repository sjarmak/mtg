/**
 * Chaos Draft: each pack round opens from its own set and authentic collation.
 *
 * Reuses the exact same 8-seat pod, passing directions, and native draft bot
 * loop as `./draft.ts` (`runPreparedSeatedDraft`), while resolving each round's
 * `PackSource` independently through that set's `PackCollation` (when present)
 * or derived rarity recipe.
 */
import type { BoosterRecipe, CardScoreWeights, PackCollation } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import {
  DEFAULT_PACKS_PER_SEAT,
  prepareDraftWithRoundSources,
  resolvePackSource,
  runPreparedSeatedDraft,
} from './draft';
import type { HumanDraftProgress } from './draft';
import { DraftError } from './errors';
import type { NativeDraftBotPolicy } from './native-draft-bot';
import { createRng, nextBelow } from './rng';

export const DEFAULT_CHAOS_DRAFT_SEED = 'chaos-draft/v0';

/** One pack slot in a Chaos Draft, carrying that set's cards and optional collation. */
export interface ChaosPackSet {
  readonly id: string;
  readonly name: string;
  readonly cards: readonly Card[];
  readonly collation?: PackCollation;
  readonly recipe?: BoosterRecipe;
}

export interface ChaosDraftOptions {
  readonly seed?: string;
  readonly seats?: number;
  readonly weights?: CardScoreWeights;
  readonly botPolicy?: NativeDraftBotPolicy;
  readonly humanSeat?: number;
  readonly picks?: readonly string[];
}

/** Deduplicates cards across Chaos pack sets by card id (first seen wins). */
export function combineChaosCards(packSets: readonly ChaosPackSet[]): readonly Card[] {
  const seen = new Set<string>();
  const combined: Card[] = [];
  for (const packSet of packSets) {
    for (const card of packSet.cards) {
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      combined.push(card);
    }
  }
  return combined;
}

/**
 * Deterministically selects `count` sets (default 3) for a Chaos Draft from
 * `available`. When at least `count` sets exist, draws distinct sets without
 * replacement; when fewer exist, includes every available set before repeating.
 */
export function pickRandomChaosPacks<T>(
  available: readonly T[],
  seed: string,
  count: number = DEFAULT_PACKS_PER_SEAT,
): readonly T[] {
  if (available.length === 0) {
    throw new DraftError('cannot pick random Chaos packs from an empty set list');
  }
  if (!Number.isInteger(count) || count <= 0) {
    throw new DraftError(`Chaos pack count must be a positive integer, got ${String(count)}`);
  }
  let rng = createRng(seed);
  if (available.length >= count) {
    const remaining = [...available];
    const picked: T[] = [];
    for (let index = 0; index < count; index += 1) {
      const [at, next] = nextBelow(rng, remaining.length);
      rng = next;
      const [chosen] = remaining.splice(at, 1);
      if (chosen !== undefined) picked.push(chosen);
    }
    return picked;
  }
  const pool: T[] = [...available];
  while (pool.length < count) {
    const [at, next] = nextBelow(rng, available.length);
    rng = next;
    const chosen = available[at];
    if (chosen !== undefined) pool.push(chosen);
  }
  const shuffled: T[] = [];
  while (pool.length > 0) {
    const [at, next] = nextBelow(rng, pool.length);
    rng = next;
    const [chosen] = pool.splice(at, 1);
    if (chosen !== undefined) shuffled.push(chosen);
  }
  return shuffled;
}

/**
 * Replays a Chaos Draft pod where round `i` opens boosters from `packSets[i - 1]`
 * using that set's own `PackCollation` (or rarity recipe when uncollated).
 */
export function runHumanChaosDraft(
  packSets: readonly ChaosPackSet[],
  options: ChaosDraftOptions = {},
): HumanDraftProgress {
  if (packSets.length === 0) {
    throw new DraftError('a Chaos Draft requires at least one pack set');
  }
  const roundSources = packSets.map((packSet) => {
    if (packSet.cards.length === 0) {
      throw new DraftError(`Chaos pack set ${packSet.name} (${packSet.id}) has no cards`);
    }
    return resolvePackSource(packSet.cards, {
      ...(packSet.collation === undefined ? {} : { collation: packSet.collation }),
      ...(packSet.recipe === undefined ? {} : { recipe: packSet.recipe }),
    });
  });
  const combined = combineChaosCards(packSets);
  const prepared = prepareDraftWithRoundSources(combined, roundSources, {
    seed: options.seed ?? DEFAULT_CHAOS_DRAFT_SEED,
    ...(options.seats === undefined ? {} : { seats: options.seats }),
    ...(options.weights === undefined ? {} : { weights: options.weights }),
    ...(options.botPolicy === undefined ? {} : { botPolicy: options.botPolicy }),
  });
  const humanSeat = options.humanSeat ?? 0;
  const picks = options.picks ?? [];
  const progress = runPreparedSeatedDraft(prepared, {
    humanSeats: [humanSeat],
    picks: { [humanSeat]: picks },
  });
  const owed = progress.owed[0];
  return {
    seed: progress.seed,
    humanSeat,
    picks,
    seats: progress.seats,
    rounds: progress.rounds,
    directions: progress.directions,
    ratings: progress.ratings,
    botPolicy: progress.botPolicy,
    nextPick:
      owed === undefined
        ? null
        : {
            round: owed.round,
            pickNumber: owed.pickNumber,
            packSize: owed.packSize,
            openedBy: owed.openedBy,
            cards: owed.cards,
          },
    result: progress.result,
  };
}
