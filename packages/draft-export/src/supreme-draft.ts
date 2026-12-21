/**
 * Supreme Draft: 18 fresh packs, pick 2 cards per pack, discard the rest.
 *
 * Solo fast-play format with zero waiting on bot seats during the draft. Each
 * round opens a fresh collated (or rarity-collated) booster from a deterministic
 * stream; the player takes two cards and discards the remainder, building a
 * 36-card drafted pool for a 40-card Limited deck.
 */
import type { BoosterRecipe, CardScoreWeights, PackCollation } from '@mtg/deckbuild';
import { DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import { resolvePackDealSource, resolvePackSource } from './draft';
import type { DraftPick } from './draft';
import { DraftError } from './errors';
import {
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DRAFTMANCER_SIMPLE_BOT_POLICY,
  nativeDraftPick,
  type NativeDraftBotPolicy,
} from './native-draft-bot';
import type { EvaluatorRating } from './rating';
import { rateCards } from './rating';
import { createRng } from './rng';
import { simpleBotPick } from './simple-bot';

/** Classic Supreme Draft: 18 fresh boosters. */
export const SUPREME_DRAFT_PACKS = 18;

/** Take 2 cards from each fresh booster and discard the rest. */
export const SUPREME_DRAFT_PICKS_PER_PACK = 2;

/** Total cards drafted in a standard Supreme Draft (18 × 2 = 36). */
export const SUPREME_DRAFT_TOTAL_PICKS = SUPREME_DRAFT_PACKS * SUPREME_DRAFT_PICKS_PER_PACK;

export const DEFAULT_SUPREME_DRAFT_SEED = 'supreme-draft/v0';

export interface SupremeDraftOptions {
  readonly seed?: string;
  readonly packs?: number;
  readonly picksPerPack?: number;
  readonly recipe?: BoosterRecipe;
  readonly collation?: PackCollation;
  readonly weights?: CardScoreWeights;
  /** Card ids chosen in pick order (0..36 for standard 18x2 Supreme Draft). */
  readonly picks?: readonly string[];
  /** Optional 0-based pack indices in pick order to disambiguate duplicate copies. */
  readonly pickIndices?: readonly (number | null)[];
}

export interface SupremeDraftChoice {
  /** 1-based booster number (1..18). */
  readonly round: number;
  /** 1-based pick within this booster (1..2). */
  readonly pickNumber: number;
  readonly totalPacks: number;
  readonly picksPerPack: number;
  readonly packSize: number;
  readonly cards: readonly Card[];
  readonly foils?: readonly boolean[] | null;
}

export interface SupremeDraftProgress {
  readonly seed: string;
  readonly picks: readonly string[];
  /** Recorded picks in `DraftPick` shape (seat 0), compatible with draft review. */
  readonly picked: readonly DraftPick[];
  readonly pool: readonly Card[];
  readonly totalPacks: number;
  readonly picksPerPack: number;
  readonly totalPicks: number;
  readonly ratings: readonly EvaluatorRating[];
  readonly nextPick: SupremeDraftChoice | null;
  readonly complete: boolean;
}

function assertSupremeParams(packs: number, picksPerPack: number): void {
  if (!Number.isInteger(packs) || packs <= 0) {
    throw new DraftError(`Supreme Draft pack count must be a positive integer, got ${String(packs)}`);
  }
  if (!Number.isInteger(picksPerPack) || picksPerPack <= 0) {
    throw new DraftError(
      `Supreme Draft picks per pack must be a positive integer, got ${String(picksPerPack)}`,
    );
  }
}

/**
 * Replays a solo Supreme Draft from seed + human pick log.
 *
 * Zero bot seats run during picking: every pick returns immediately with either
 * the second pick from the same fresh pack or the next fresh pack.
 */
export function runHumanSupremeDraft(
  cards: readonly Card[],
  options: SupremeDraftOptions = {},
): SupremeDraftProgress {
  if (cards.length === 0) throw new DraftError('cannot run Supreme Draft on an empty set');
  const totalPacks = options.packs ?? SUPREME_DRAFT_PACKS;
  const picksPerPack = options.picksPerPack ?? SUPREME_DRAFT_PICKS_PER_PACK;
  assertSupremeParams(totalPacks, picksPerPack);

  const seed = options.seed ?? DEFAULT_SUPREME_DRAFT_SEED;
  const picks = options.picks ?? [];
  const pickIndices = options.pickIndices ?? [];
  const openPack = resolvePackDealSource(cards, {
    ...(options.collation === undefined ? {} : { collation: options.collation }),
    ...(options.recipe === undefined ? {} : { recipe: options.recipe }),
  });
  const ratings = rateCards(cards, options.weights);
  const picked: DraftPick[] = [];
  const totalPicks = totalPacks * picksPerPack;
  let logIndex = 0;

  for (let round = 1; round <= totalPacks; round += 1) {
    const stream = `${seed}/supreme/pack/${String(round)}`;
    const deal = openPack(stream);
    let remaining = [...deal.cards];
    let remainingFoils = deal.foils === null ? null : [...deal.foils];
    if (remaining.length < picksPerPack) {
      throw new DraftError(
        `Supreme Draft pack ${String(round)} has ${String(remaining.length)} cards, fewer than the ${String(picksPerPack)} picks required`,
      );
    }
    for (let pickNumber = 1; pickNumber <= picksPerPack; pickNumber += 1) {
      const cardId = picks[logIndex];
      if (cardId === undefined) {
        return {
          seed,
          picks,
          picked,
          pool: picked.map((entry) => entry.card),
          totalPacks,
          picksPerPack,
          totalPicks,
          ratings,
          nextPick: {
            round,
            pickNumber,
            totalPacks,
            picksPerPack,
            packSize: remaining.length,
            cards: remaining,
            foils: remainingFoils,
          },
          complete: false,
        };
      }
      const expectedIndex = pickIndices[logIndex];
      const at =
        expectedIndex !== undefined &&
        expectedIndex !== null &&
        expectedIndex >= 0 &&
        expectedIndex < remaining.length &&
        remaining[expectedIndex]?.id === cardId
          ? expectedIndex
          : remaining.findIndex((card) => card.id === cardId);
      if (at < 0) {
        throw new DraftError(
          `Supreme Draft pick ${String(logIndex + 1)} (${cardId}) is not in pack ${String(round)}, pick ${String(pickNumber)}`,
        );
      }
      const chosen = remaining[at];
      if (chosen === undefined) throw new DraftError('Supreme Draft chose a card its pack does not hold');
      const foil = remainingFoils === null ? undefined : (remainingFoils[at] ?? false);
      picked.push({
        round,
        pickNumber,
        seat: 0,
        card: chosen,
        packSize: remaining.length,
        offered: remaining,
        openedBy: 0,
        ...(foil === undefined ? {} : { foil }),
      });
      remaining = remaining.filter((_unused, index) => index !== at);
      remainingFoils =
        remainingFoils === null ? null : remainingFoils.filter((_unused, index) => index !== at);
      logIndex += 1;
    }
  }

  if (picks.length > logIndex) {
    throw new DraftError(
      `Supreme Draft pick log has ${String(picks.length - logIndex)} extra entry after all ${String(totalPicks)} picks finished`,
    );
  }

  return {
    seed,
    picks,
    picked,
    pool: picked.map((entry) => entry.card),
    totalPacks,
    picksPerPack,
    totalPicks,
    ratings,
    nextPick: null,
    complete: true,
  };
}

export interface SupremeDraftBotOptions extends Omit<SupremeDraftOptions, 'picks'> {
  readonly botPolicy?: NativeDraftBotPolicy;
}

/**
 * Drafts a deterministic 1-seat Supreme Draft pool (18 fresh packs × 2 picks)
 * for the opponent across the table.
 */
export function runSupremeDraftBot(
  cards: readonly Card[],
  options: SupremeDraftBotOptions = {},
): readonly Card[] {
  if (cards.length === 0) throw new DraftError('cannot run Supreme Draft bot on an empty set');
  const totalPacks = options.packs ?? SUPREME_DRAFT_PACKS;
  const picksPerPack = options.picksPerPack ?? SUPREME_DRAFT_PICKS_PER_PACK;
  assertSupremeParams(totalPacks, picksPerPack);

  const seed = options.seed ?? `${DEFAULT_SUPREME_DRAFT_SEED}/opponent`;
  const botPolicy = options.botPolicy ?? DEFAULT_NATIVE_DRAFT_BOT_POLICY;
  const weights = options.weights ?? DEFAULT_SCORE_WEIGHTS;
  const openPack = resolvePackSource(cards, {
    ...(options.collation === undefined ? {} : { collation: options.collation }),
    ...(options.recipe === undefined ? {} : { recipe: options.recipe }),
  });
  const ratings = rateCards(cards, weights);
  const byId = new Map(ratings.map((rated) => [rated.card.id, rated]));
  const contextFree = new Map(cards.map((card) => [card.id, evaluateCard(card, weights)]));
  const pool: Card[] = [];

  for (let round = 1; round <= totalPacks; round += 1) {
    let remaining = [...openPack(`${seed}/supreme/pack/${String(round)}`)];
    if (remaining.length < picksPerPack) {
      throw new DraftError(
        `Supreme Draft bot pack ${String(round)} has ${String(remaining.length)} cards, fewer than the ${String(picksPerPack)} picks required`,
      );
    }
    for (let pickNumber = 1; pickNumber <= picksPerPack; pickNumber += 1) {
      const rated = remaining.map((card) => {
        const entry = byId.get(card.id);
        if (entry === undefined) {
          throw new DraftError(`no rating for ${card.id}; Supreme pack holds a card outside the set`);
        }
        return entry;
      });
      const rng = createRng(`${seed}/supreme/pick/${String(round)}/${String(pickNumber)}`);
      const [index] =
        botPolicy === DRAFTMANCER_SIMPLE_BOT_POLICY
          ? simpleBotPick(rated, pool, rng)
          : nativeDraftPick(rated, pool, rng, { ratings: byId, contextFree, weights });
      const chosen = remaining[index];
      if (chosen === undefined) throw new DraftError('Supreme Draft bot chose a card its pack does not hold');
      pool.push(chosen);
      remaining = remaining.filter((_unused, at) => at !== index);
    }
  }

  return pool;
}
