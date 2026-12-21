/**
 * The pick loop: a set, eight seats, three packs each, and a pool per seat.
 *
 * `mtg-bc2.116` asked whether the loop is ours or Draftmancer's. It is ours,
 * and the reason is availability rather than preference: running a real
 * self-hosted Draftmancer against the emitted file is the shape that buys
 * evidence about the *file*, and it needs a clone and an install, neither of
 * which this environment permits. So this is the other shape — the seat model
 * and the pick loop in TypeScript over typed card semantics and the ratings
 * `rateCards` already computes. What it buys is a draft that runs in CI,
 * seeded, over the collation the export already compiles.
 *
 * Native seats default to `native-draft-bot.ts`: a versioned policy that
 * reprices each visible candidate against the observed pool and projects the
 * resulting deck. `simple-bot.ts` remains the separately named Draftmancer
 * export mirror and the replay policy for drafts created before this change.
 *
 * Seeded end to end. Two runs at one seed produce identical pick sequences, and
 * the seeding is structural rather than incidental: every pack and every
 * tie-break draws from a stream named after its position in the draft, so a
 * pick cannot move because the loop visited the seats in another order.
 *
 * Packs pass left in the first round and alternate after it, which is the
 * paper convention and Draftmancer's. All seats pick from their current pack
 * before any pack moves, so a draft is a sequence of simultaneous rounds rather
 * than a turn order.
 */
import type { BoosterRecipe, CardEvaluation, CardScoreWeights, PackCollation } from '@mtg/deckbuild';
import { boosterRecipeFor, DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';
import type { BotEvidenceEpisode } from '@mtg/bot-evidence';
import type { Card } from '@mtg/dsl';
import type { DraftmancerLayouts, DraftmancerSheet } from './collation';
import { buildLayouts, buildSheets, collationReport, formatCollationReport } from './collation';
import type { PassDirection } from './draft-structure';
import { passDirection } from './draft-structure';
import type { DraftDecisionEvidence, DraftEvidenceRequest } from './draft-evidence';
import { completedDraftEvidence, draftDecisionEvidence, draftEvidenceIdentity } from './draft-evidence';
import { DraftError } from './errors';
import {
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DRAFTMANCER_SIMPLE_BOT_POLICY,
  nativeDraftPick,
  type NativeDraftBotPolicy,
} from './native-draft-bot';
import type { PackDeal, PackDealSource, PackSource } from './pack-source';
import { collationPackDealSource, layoutPackDealSource } from './pack-source';
import type { EvaluatorRating } from './rating';
import { rateCards } from './rating';
import { createRng } from './rng';
import { simpleBotPick } from './simple-bot';

/** A full pod. Draftmancer seats eight by default and so does paper Limited. */
export const DEFAULT_SEATS = 8;

/** Packs each seat opens, one per round. Three is the format's default. */
export const DEFAULT_PACKS_PER_SEAT = 3;

export const DEFAULT_DRAFT_SEED = 'draft/v0';

export { passDirection };
export type { PassDirection };

export interface DraftOptions {
  readonly seed?: string;
  readonly seats?: number;
  /** Packs per seat; one round is opened per pack. */
  readonly packs?: number;
  /** The pack every seat opens. Defaults to the recipe derived from the set. */
  readonly recipe?: BoosterRecipe;
  /**
   * The printing's own sheets, when the set carries them. A set collated this
   * way is dealt by `openCollatedPool`, exactly as its sealed pools are, so the
   * Draft tab and the Play tab open the same pack; a set without them keeps the
   * rarity recipe. Passing both is refused rather than resolved, because a
   * recipe and a collation are two answers to one question.
   */
  readonly collation?: PackCollation;
  /** Scoring weights behind the ratings. Defaults to the deck builder's. */
  readonly weights?: CardScoreWeights;
  /** Versioned policy used by every automated seat. Defaults to strongest native play. */
  readonly botPolicy?: NativeDraftBotPolicy;
  /** Optional staged human/community ratings (0..5) keyed by `card.id` to guide bot picks. */
  readonly ratingOverrides?: ReadonlyMap<string, number>;
  /** Collect the bot's visible pick context and final pools in the shared evidence schema. */
  readonly evidence?: DraftEvidenceRequest | null;
}

/** Inputs that make one seat a person while every other seat uses the selected bot policy. */
export interface HumanDraftOptions extends Omit<DraftOptions, 'evidence'> {
  /** The seat whose choices come from `picks`. Defaults to seat zero. */
  readonly humanSeat?: number;
  /** Card ids in pick order. An omitted next entry pauses the draft for a choice. */
  readonly picks?: readonly string[];
  /** Optional 0-based pack indices in pick order to disambiguate duplicate copies (e.g. foil vs ordinary). */
  readonly pickIndices?: readonly (number | null)[];
}

export interface DraftPick {
  /** 1-based pack round. */
  readonly round: number;
  /** 1-based pick within the round: pick 1 of 12 is a different read from 12 of 12. */
  readonly pickNumber: number;
  readonly seat: number;
  readonly card: Card;
  /** Cards in the pack when this pick was made. */
  readonly packSize: number;
  /**
   * The pack as it was offered for this pick, in dealt order, the card taken
   * included, so `offered.length === packSize`. The draft loop holds this pack
   * anyway; keeping it means a review of the draft reads each pick's
   * alternatives instead of replaying the pod once per pick, which took about
   * three seconds for 36 picks under the native policy. Optional because a pick
   * built by hand, such as a test's, has no pack to state.
   */
  readonly offered?: readonly Card[];
  /**
   * The seat that opened this pack, which is a pack's identity for the round.
   * It is also where the direction of passing is legible: in a round that
   * passes to the next seat, pick `n` comes from the pack opened `n - 1` seats
   * back.
   */
  readonly openedBy: number;
  /** Whether this picked copy came off a foil sheet, omitted when the pack had no foil provenance. */
  readonly foil?: boolean;
}

export interface DraftSeat {
  readonly seat: number;
  /** Every card this seat took, in pick order. `draftedPool` is the deck seam. */
  readonly picks: readonly DraftPick[];
}

export interface DraftResult {
  readonly seed: string;
  readonly seats: readonly DraftSeat[];
  readonly rounds: number;
  /** The direction each round passed, in round order. */
  readonly directions: readonly PassDirection[];
  /** Every card in the set with the rating the bots drafted on. */
  readonly ratings: readonly EvaluatorRating[];
  readonly botPolicy: NativeDraftBotPolicy;
  /** Present only when evidence collection was requested. */
  readonly evidence?: BotEvidenceEpisode;
}

/** The pack a person must choose from before the pod can advance. */
export interface HumanDraftChoice {
  readonly round: number;
  readonly pickNumber: number;
  readonly packSize: number;
  readonly openedBy: number;
  readonly cards: readonly Card[];
  /**
   * Parallel to `cards`: `true` if that slot came off a foil sheet, `false` if ordinary,
   * or `null` when the pack had no foil provenance.
   */
  readonly foils?: readonly boolean[] | null;
}

/**
 * A draft reconstructed from its seed and accepted human choices.
 *
 * `nextPick` and `result` are complementary: the first is present only while a
 * choice is owed, and the second only after every pack is empty.
 */
export interface HumanDraftProgress {
  readonly seed: string;
  readonly humanSeat: number;
  readonly picks: readonly string[];
  readonly seats: readonly DraftSeat[];
  readonly rounds: number;
  readonly directions: readonly PassDirection[];
  readonly ratings: readonly EvaluatorRating[];
  readonly botPolicy: NativeDraftBotPolicy;
  readonly nextPick: HumanDraftChoice | null;
  readonly result: DraftResult | null;
}

/**
 * Inputs for a draft where more than one seat is a person.
 *
 * `HumanDraftOptions` above is one person against seven bots, which is a draft
 * lab with a pick log. This is the same replay with a *set* of people in it,
 * and it exists because two of them cannot be reached by that shape: a pod
 * advances a pick only when every seat has taken one, so a second person is a
 * second log the loop has to wait on rather than a second call to the first
 * function. `runHumanDraft` is now a facade over `runSeatedDraft`, so there is
 * one pick loop and the one-person case cannot drift from the two-person one.
 */
export interface SeatedDraftOptions extends Omit<DraftOptions, 'evidence'> {
  /** The seats a person sits in. Every other seat uses the selected bot policy. */
  readonly humanSeats?: readonly number[];
  /** Card ids in pick order, per seat. A seat with no log owes pick one. */
  readonly picks?: Readonly<Record<number, readonly string[]>>;
  /** Optional 0-based pack indices in pick order, per seat, to disambiguate duplicate copies. */
  readonly pickIndices?: Readonly<Record<number, readonly (number | null)[]>>;
}

/** A pack in front of one person, and the pick it is waiting on. */
export interface SeatedDraftChoice extends HumanDraftChoice {
  readonly seat: number;
}

/**
 * A draft reconstructed from its seed and every accepted choice.
 *
 * `owed` is the whole of what a caller waits on: it holds one entry per person
 * who has not answered the *current* pick, so a person who has already picked
 * simply is not in it and the draft advances when it empties. `result` is
 * present only once every pack is empty, and the two are complementary the way
 * `nextPick` and `result` are on the single-seat progress.
 */
export interface SeatedDraftProgress {
  readonly seed: string;
  readonly humanSeats: readonly number[];
  readonly picks: Readonly<Record<number, readonly string[]>>;
  readonly seats: readonly DraftSeat[];
  readonly rounds: number;
  readonly directions: readonly PassDirection[];
  readonly ratings: readonly EvaluatorRating[];
  readonly botPolicy: NativeDraftBotPolicy;
  /** Everyone who still owes the current pick. Empty when the draft is over. */
  readonly owed: readonly SeatedDraftChoice[];
  readonly result: DraftResult | null;
}

interface DraftContext {
  readonly openPackForRound: (round: number, stream: string) => PackDeal;
  readonly ratings: ReadonlyMap<string, EvaluatorRating>;
  readonly contextFree: ReadonlyMap<string, CardEvaluation>;
  readonly seed: string;
  readonly botPolicy: NativeDraftBotPolicy;
  readonly weights: CardScoreWeights | undefined;
}

/** A pack in front of a seat. It keeps the identity of its opener as it travels. */
interface Pack {
  readonly openedBy: number;
  readonly cards: readonly Card[];
  readonly foils: readonly boolean[] | null;
}

interface SeatState {
  readonly seat: number;
  readonly picks: readonly DraftPick[];
  readonly pack: Pack;
}

function ratingOf(context: DraftContext, card: Card): EvaluatorRating {
  const rated = context.ratings.get(card.id);
  if (rated === undefined) {
    throw new DraftError(`no rating for ${card.id}; the pack holds a card the set does not`);
  }
  return rated;
}

function takePick(state: SeatState, context: DraftContext, round: number, pickNumber: number): SeatState {
  const { cards } = state.pack;
  if (cards.length === 0) return state;
  const stream = `${context.seed}/pick/${String(round)}/${String(pickNumber)}/${String(state.seat)}`;
  const rated = cards.map((card) => ratingOf(context, card));
  const picked = state.picks.map((pick) => pick.card);
  const rng = createRng(stream);
  const [index] =
    context.botPolicy === DRAFTMANCER_SIMPLE_BOT_POLICY
      ? simpleBotPick(rated, picked, rng)
      : nativeDraftPick(rated, picked, rng, {
          ratings: context.ratings,
          contextFree: context.contextFree,
          ...(context.weights === undefined ? {} : { weights: context.weights }),
        });
  const card = cards[index];
  if (card === undefined) throw new DraftError('the bot chose a card its pack does not hold');
  const foil = state.pack.foils === null ? undefined : (state.pack.foils[index] ?? false);
  const pick: DraftPick = {
    round,
    pickNumber,
    seat: state.seat,
    card,
    packSize: cards.length,
    offered: cards,
    openedBy: state.pack.openedBy,
    ...(foil === undefined ? {} : { foil }),
  };
  return {
    seat: state.seat,
    picks: [...state.picks, pick],
    pack: {
      openedBy: state.pack.openedBy,
      cards: cards.filter((_unused, at) => at !== index),
      foils: state.pack.foils === null ? null : state.pack.foils.filter((_unused, at) => at !== index),
    },
  };
}

function takeHumanPick(
  state: SeatState,
  cardId: string,
  round: number,
  pickNumber: number,
  logIndex: number,
  expectedIndex?: number | null,
): SeatState {
  const index =
    expectedIndex !== undefined &&
    expectedIndex !== null &&
    expectedIndex >= 0 &&
    expectedIndex < state.pack.cards.length &&
    state.pack.cards[expectedIndex]?.id === cardId
      ? expectedIndex
      : state.pack.cards.findIndex((card) => card.id === cardId);
  if (index < 0) {
    throw new DraftError(
      `human pick ${String(logIndex + 1)} (${cardId}) is not in round ${String(round)}, pick ${String(pickNumber)}`,
    );
  }
  const card = state.pack.cards[index];
  if (card === undefined) throw new DraftError('the human chose a card its pack does not hold');
  const foil = state.pack.foils === null ? undefined : (state.pack.foils[index] ?? false);
  const pick: DraftPick = {
    round,
    pickNumber,
    seat: state.seat,
    card,
    packSize: state.pack.cards.length,
    offered: state.pack.cards,
    openedBy: state.pack.openedBy,
    ...(foil === undefined ? {} : { foil }),
  };
  return {
    seat: state.seat,
    picks: [...state.picks, pick],
    pack: {
      openedBy: state.pack.openedBy,
      cards: state.pack.cards.filter((_unused, at) => at !== index),
      foils: state.pack.foils === null ? null : state.pack.foils.filter((_unused, at) => at !== index),
    },
  };
}

/** Hands each seat the pack from the seat it receives from this round. */
function passPacks(states: readonly SeatState[], direction: PassDirection): readonly SeatState[] {
  return states.map((state, index) => {
    const source = states[(index - direction + states.length) % states.length];
    if (source === undefined) throw new DraftError('a seat has no neighbor to pass to');
    return { ...state, pack: source.pack };
  });
}

function openRound(states: readonly SeatState[], context: DraftContext, round: number): readonly SeatState[] {
  return states.map((state) => {
    const stream = `${context.seed}/pack/${String(round)}/${String(state.seat)}`;
    const deal = context.openPackForRound(round, stream);
    return {
      ...state,
      pack: { openedBy: state.seat, cards: deal.cards, foils: deal.foils },
    };
  });
}

interface DraftRoundResult {
  readonly states: readonly SeatState[];
  readonly decisions: readonly DraftDecisionEvidence[];
}

function draftRound(
  states: readonly SeatState[],
  context: DraftContext,
  round: number,
  sequence: number,
  collectEvidence: boolean,
): DraftRoundResult {
  const direction = passDirection(round);
  let current = openRound(states, context, round);
  let decisions: readonly DraftDecisionEvidence[] = [];
  for (let pickNumber = 1; current.some((state) => state.pack.cards.length > 0); pickNumber += 1) {
    const before = current;
    const chosen = current.map((state) => takePick(state, context, round, pickNumber));
    if (collectEvidence) {
      const pickDecisions = before.flatMap((state, index) => {
        if (state.pack.cards.length === 0) return [];
        const chosenState = chosen[index];
        const pick = chosenState?.picks.at(-1);
        if (pick === undefined) throw new DraftError('a bot pick disappeared before evidence collection');
        return [
          draftDecisionEvidence(
            {
              round,
              pickNumber,
              seat: state.seat,
              openedBy: state.pack.openedBy,
              pack: state.pack.cards,
              pool: state.picks.map((prior) => prior.card),
            },
            pick.card,
            sequence +
              decisions.length +
              before.slice(0, index).filter((earlier) => earlier.pack.cards.length > 0).length,
          ),
        ];
      });
      decisions = [...decisions, ...pickDecisions];
    }
    current = passPacks(chosen, direction);
  }
  return { states: current, decisions };
}

function assertPodFits(seats: number, packs: number): void {
  if (!Number.isInteger(seats) || seats < 2) {
    throw new DraftError(
      `a draft needs at least 2 seats to pass between, got ${String(seats)}; one seat opening packs is openSealedPool`,
    );
  }
  if (!Number.isInteger(packs) || packs <= 0) {
    throw new DraftError(`packs per seat must be a positive integer, got ${String(packs)}`);
  }
}

function ratingsById(ratings: readonly EvaluatorRating[]): ReadonlyMap<string, EvaluatorRating> {
  const byId = new Map(ratings.map((rated) => [rated.card.id, rated]));
  if (byId.size !== ratings.length) {
    throw new DraftError('two cards in the set share an id; a pack could not be rated unambiguously');
  }
  return byId;
}

export interface PreparedDraft {
  readonly context: DraftContext;
  readonly seats: number;
  readonly rounds: number;
  readonly ratings: readonly EvaluatorRating[];
}

const COLLATION_CACHE_IDS = new WeakMap<PackCollation, number>();
let nextCollationCacheId = 1;

function collationCacheId(collation: PackCollation | undefined): number {
  if (collation === undefined) return 0;
  let id = COLLATION_CACHE_IDS.get(collation);
  if (id === undefined) {
    id = nextCollationCacheId;
    nextCollationCacheId += 1;
    COLLATION_CACHE_IDS.set(collation, id);
  }
  return id;
}

const RATING_OVERRIDE_CACHE_IDS = new WeakMap<ReadonlyMap<string, number>, number>();
let nextRatingOverrideCacheId = 1;

function ratingOverridesCacheId(overrides: ReadonlyMap<string, number> | undefined): number {
  if (overrides === undefined) return 0;
  let id = RATING_OVERRIDE_CACHE_IDS.get(overrides);
  if (id === undefined) {
    id = nextRatingOverrideCacheId;
    nextRatingOverrideCacheId += 1;
    RATING_OVERRIDE_CACHE_IDS.set(overrides, id);
  }
  return id;
}

const PREPARED_DRAFT_CACHE = new WeakMap<readonly Card[], Map<string, PreparedDraft>>();
const MAX_CACHED_PREPARED_DRAFTS_PER_SET = 8;

export function prepareDraft(cards: readonly Card[], options: DraftOptions = {}): PreparedDraft {
  const seats = options.seats ?? DEFAULT_SEATS;
  const multiProductRounds =
    options.packs === undefined &&
    options.collation?.products !== undefined &&
    options.collation.products.length > 0 &&
    options.collation.draftRounds !== undefined &&
    options.collation.draftRounds.length > 0
      ? options.collation.draftRounds
      : undefined;
  const rounds = options.packs ?? multiProductRounds?.length ?? DEFAULT_PACKS_PER_SEAT;
  assertPodFits(seats, rounds);
  if (cards.length === 0) throw new DraftError('cannot draft an empty set');

  if (options.collation !== undefined && options.recipe !== undefined) {
    throw new DraftError("a draft takes either the printing's collation or a booster recipe, not both");
  }
  const cacheable =
    options.weights === undefined && options.recipe === undefined && options.evidence === undefined;
  const seed = options.seed ?? DEFAULT_DRAFT_SEED;
  const botPolicy = options.botPolicy ?? DEFAULT_NATIVE_DRAFT_BOT_POLICY;
  const cacheKey = cacheable
    ? `${seed}\u001f${botPolicy}\u001f${String(seats)}\u001f${String(rounds)}\u001f${String(collationCacheId(options.collation))}\u001f${String(ratingOverridesCacheId(options.ratingOverrides))}`
    : null;
  if (cacheKey !== null) {
    const hit = PREPARED_DRAFT_CACHE.get(cards)?.get(cacheKey);
    if (hit !== undefined) return hit;
  }
  const roundSources: readonly PackDealSource[] =
    multiProductRounds !== undefined
      ? multiProductRounds.map((productId) => collationPackDealSource(cards, options.collation!, productId))
      : (() => {
          const openPack = resolvePackDealSource(cards, options);
          return Array.from({ length: rounds }, () => openPack);
        })();
  const prepared = prepareDraftWithRoundSources(cards, roundSources, options);
  if (cacheKey !== null) {
    let bySet = PREPARED_DRAFT_CACHE.get(cards);
    if (bySet === undefined) {
      bySet = new Map();
      PREPARED_DRAFT_CACHE.set(cards, bySet);
    }
    if (bySet.size >= MAX_CACHED_PREPARED_DRAFTS_PER_SET) {
      const oldest = bySet.keys().next().value;
      if (oldest !== undefined) bySet.delete(oldest);
    }
    bySet.set(cacheKey, prepared);
  }
  return prepared;
}

const DEFAULT_RATINGS_CACHE = new WeakMap<readonly Card[], readonly EvaluatorRating[]>();
const DEFAULT_EVALUATIONS_CACHE = new WeakMap<readonly Card[], ReadonlyMap<string, CardEvaluation>>();

function ratingsForCards(cards: readonly Card[], weights?: CardScoreWeights): readonly EvaluatorRating[] {
  if (weights !== undefined) return rateCards(cards, weights);
  let cached = DEFAULT_RATINGS_CACHE.get(cards);
  if (cached === undefined) {
    cached = rateCards(cards);
    DEFAULT_RATINGS_CACHE.set(cards, cached);
  }
  return cached;
}

function evaluationsForCards(
  cards: readonly Card[],
  weights?: CardScoreWeights,
): ReadonlyMap<string, CardEvaluation> {
  const effectiveWeights = weights ?? DEFAULT_SCORE_WEIGHTS;
  if (weights !== undefined) {
    return new Map(cards.map((card) => [card.id, evaluateCard(card, effectiveWeights)]));
  }
  let cached = DEFAULT_EVALUATIONS_CACHE.get(cards);
  if (cached === undefined) {
    cached = new Map(cards.map((card) => [card.id, evaluateCard(card, effectiveWeights)]));
    DEFAULT_EVALUATIONS_CACHE.set(cards, cached);
  }
  return cached;
}

/** Prepares a pod where each round can open packs from its own pack source (e.g. Chaos Draft). */
export function prepareDraftWithRoundSources(
  cards: readonly Card[],
  roundSources: readonly (PackSource | PackDealSource)[],
  options: Pick<DraftOptions, 'seed' | 'seats' | 'weights' | 'botPolicy' | 'ratingOverrides'>,
): PreparedDraft {
  const seats = options.seats ?? DEFAULT_SEATS;
  const rounds = roundSources.length;
  assertPodFits(seats, rounds);
  if (cards.length === 0) throw new DraftError('cannot draft an empty set');

  const baseRatings = ratingsForCards(cards, options.weights);
  const overrides = options.ratingOverrides;
  const ratings =
    overrides === undefined || overrides.size === 0
      ? baseRatings
      : baseRatings.map((entry) => {
          const overridden = overrides.get(entry.card.id);
          return overridden === undefined ? entry : { ...entry, rating: overridden };
        });
  const weights = options.weights ?? DEFAULT_SCORE_WEIGHTS;
  return {
    seats,
    rounds,
    ratings,
    context: {
      openPackForRound: (round, stream): PackDeal => {
        const source = roundSources[round - 1];
        if (source === undefined) {
          throw new DraftError(`no pack source configured for round ${String(round)}`);
        }
        const dealt = source(stream);
        return Array.isArray(dealt) ? { cards: dealt, foils: null } : (dealt as PackDeal);
      },
      ratings: ratingsById(ratings),
      contextFree: evaluationsForCards(cards, options.weights),
      seed: options.seed ?? DEFAULT_DRAFT_SEED,
      botPolicy: options.botPolicy ?? DEFAULT_NATIVE_DRAFT_BOT_POLICY,
      weights,
    },
  };
}

function emptySeats(seats: number): readonly SeatState[] {
  return Array.from({ length: seats }, (_unused, seat) => ({
    seat,
    picks: [],
    pack: { openedBy: seat, cards: [], foils: null },
  }));
}

function draftResult(
  context: DraftContext,
  states: readonly SeatState[],
  rounds: number,
  ratings: readonly EvaluatorRating[],
): DraftResult {
  return {
    seed: context.seed,
    seats: states.map((state) => ({ seat: state.seat, picks: state.picks })),
    rounds,
    directions: Array.from({ length: rounds }, (_unused, index) => passDirection(index + 1)),
    ratings,
    botPolicy: context.botPolicy,
  };
}

/**
 * The printing's sheets when it has them, the rarity recipe when it does not.
 *
 * The recipe arm keeps `resolveLayouts`'s check, which refuses a set whose
 * sheet cannot fill its own slot before a pack is opened. The collated arm has
 * the same check inside `openCollatedPool`, which resolves every sheet and
 * every slot up front for the same reason, so neither arm discovers a short
 * pack on round three.
 */
export function resolvePackDealSource(
  cards: readonly Card[],
  options: Pick<DraftOptions, 'collation' | 'recipe'>,
): PackDealSource {
  if (options.collation !== undefined && options.recipe !== undefined) {
    throw new DraftError("a draft takes either the printing's collation or a booster recipe, not both");
  }
  if (options.collation !== undefined) return collationPackDealSource(cards, options.collation);
  const sheets = buildSheets(cards);
  return layoutPackDealSource(sheets, resolveLayouts(options.recipe ?? boosterRecipeFor(cards), sheets));
}

export function resolvePackSource(
  cards: readonly Card[],
  options: Pick<DraftOptions, 'collation' | 'recipe'>,
): PackSource {
  const deal = resolvePackDealSource(cards, options);
  return (stream: string): readonly Card[] => deal(stream).cards;
}

function resolveLayouts(recipe: BoosterRecipe, sheets: readonly DraftmancerSheet[]): DraftmancerLayouts {
  const layouts = buildLayouts(recipe, sheets);
  const report = collationReport(sheets, layouts);
  if (report.shortSlots.length > 0) {
    throw new DraftError(
      `this set cannot be drafted with this pack: ${formatCollationReport(report).join('; ')}`,
    );
  }
  if (Object.keys(layouts).length === 0) throw new DraftError('the recipe describes no pack layout');
  return layouts;
}

/**
 * Drafts a set. Every seat uses the selected versioned policy; the result is
 * the pick record `draftedPool` turns into the pool `buildDeck` takes.
 *
 * An unreachable sheet is not an error here, matching the export's own CLI: a
 * set with rares drafted from a recipe with no rare slot drafts fine, minus the
 * rares. A slot its sheet cannot fill is an error, because there is no pack.
 *
 * That tolerance is why the default recipe is `boosterRecipeFor(cards)` and not
 * a constant. Drafting fine minus the rares is the quietest way to lose a whole
 * rarity tier, and the sheet the bots never see is the tier the set was
 * generated for.
 */
export function runDraft(cards: readonly Card[], options: DraftOptions = {}): DraftResult {
  const seed = options.seed ?? DEFAULT_DRAFT_SEED;
  const botPolicy = options.botPolicy ?? DEFAULT_NATIVE_DRAFT_BOT_POLICY;
  if (
    options.evidence !== undefined &&
    options.evidence !== null &&
    options.evidence.behavior.policyId !== botPolicy
  ) {
    throw new DraftError(
      `draft evidence policy ${options.evidence.behavior.policyId} does not match runtime policy ${botPolicy}`,
    );
  }
  const identity =
    options.evidence === undefined || options.evidence === null
      ? null
      : draftEvidenceIdentity(options.evidence, seed);
  const prepared = prepareDraft(cards, options);
  let states = emptySeats(prepared.seats);
  let decisions: readonly DraftDecisionEvidence[] = [];
  for (let round = 1; round <= prepared.rounds; round += 1) {
    const result = draftRound(states, prepared.context, round, decisions.length, identity !== null);
    states = result.states;
    decisions = [...decisions, ...result.decisions];
  }
  const result = draftResult(prepared.context, states, prepared.rounds, prepared.ratings);
  if (identity === null) return result;
  return {
    ...result,
    evidence: completedDraftEvidence(identity, decisions, {
      rounds: result.rounds,
      directions: result.directions,
      seats: result.seats.map((seat) => ({
        seat: seat.seat,
        picks: seat.picks.map((pick) => pick.card.id),
      })),
    }),
  };
}

/**
 * Replays a pod until its human transcript runs out or the draft finishes.
 *
 * Recomputing from the structural RNG streams is deliberate: the durable
 * document is seed plus choices, never an opaque snapshot of seven bot seats.
 * A caller appends the chosen card id and calls again, which also validates
 * every earlier choice against the pack it claims to have come from.
 */
export function runPreparedHumanDraft(
  prepared: PreparedDraft,
  options: {
    readonly humanSeat?: number;
    readonly picks?: readonly string[];
    readonly pickIndices?: readonly (number | null)[];
  } = {},
): HumanDraftProgress {
  const humanSeat = options.humanSeat ?? 0;
  const picks = options.picks ?? [];
  const progress = runPreparedSeatedDraft(prepared, {
    humanSeats: [humanSeat],
    picks: { [humanSeat]: picks },
    ...(options.pickIndices === undefined ? {} : { pickIndices: { [humanSeat]: options.pickIndices } }),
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
            foils: owed.foils ?? null,
          },
    result: progress.result,
  };
}

export function runHumanDraft(cards: readonly Card[], options: HumanDraftOptions = {}): HumanDraftProgress {
  const { humanSeat, picks, pickIndices, ...rest } = options;
  return runPreparedHumanDraft(prepareDraft(cards, rest), {
    ...(humanSeat === undefined ? {} : { humanSeat }),
    ...(picks === undefined ? {} : { picks }),
    ...(pickIndices === undefined ? {} : { pickIndices }),
  });
}

/** A seat a person can actually sit in, checked before a pack is opened. */
function assertHumanSeat(seat: number, seats: number): void {
  if (!Number.isInteger(seat) || seat < 0 || seat >= seats) {
    throw new DraftError(`human seat must be an integer from 0 to ${String(seats - 1)}, got ${String(seat)}`);
  }
}

/**
 * Replays a pod until somebody owes a pick or every pack is empty.
 *
 * Recomputing from the structural RNG streams rather than holding a mutable
 * pod is the same decision `runHumanDraft` recorded and the reason two people
 * can draft over a wire at all: the durable document is a seed and two lists of
 * card ids, so a room that restarts, a page that reloads, or a seat that asks
 * twice all reconstruct the identical draft. It also checks every earlier
 * choice again against the pack it claims to have come from, on every call.
 *
 * Nobody picks until everybody has. That is the pod rule (`draftRound` takes
 * every seat's pick before a pack moves), and over a wire it is also what keeps
 * the two people honest with each other: the pack somebody is looking at cannot
 * have moved because the other player was quick.
 */
export function runSeatedDraft(
  cards: readonly Card[],
  options: SeatedDraftOptions = {},
): SeatedDraftProgress {
  return runPreparedSeatedDraft(prepareDraft(cards, options), options);
}

interface SeatedDraftCheckpoint {
  readonly states: readonly SeatState[];
  readonly round: number;
  readonly pickNumber: number;
  readonly logIndex: number;
}

const SEATED_CHECKPOINT_CACHE = new WeakMap<PreparedDraft, Map<string, SeatedDraftCheckpoint>>();
const MAX_CHECKPOINTS_PER_DRAFT = 64;

function checkpointKey(
  humanSeats: readonly number[],
  logs: ReadonlyMap<number, readonly string[]>,
  indexLogs: ReadonlyMap<number, readonly (number | null)[]>,
  upTo: number,
): string {
  return `${humanSeats.join(',')}|${humanSeats.map((s) => (logs.get(s) ?? []).slice(0, upTo).join('\u001f')).join('\u001e')}|${humanSeats
    .map((s) =>
      (indexLogs.get(s) ?? [])
        .slice(0, upTo)
        .map((i) => (i === null ? '' : String(i)))
        .join(','),
    )
    .join(';')}`;
}

function storeCheckpoint(
  prepared: PreparedDraft,
  humanSeats: readonly number[],
  logs: ReadonlyMap<number, readonly string[]>,
  indexLogs: ReadonlyMap<number, readonly (number | null)[]>,
  checkpoint: SeatedDraftCheckpoint,
): void {
  let byDraft = SEATED_CHECKPOINT_CACHE.get(prepared);
  if (byDraft === undefined) {
    byDraft = new Map();
    SEATED_CHECKPOINT_CACHE.set(prepared, byDraft);
  }
  const key = checkpointKey(humanSeats, logs, indexLogs, checkpoint.logIndex);
  if (!byDraft.has(key) && byDraft.size >= MAX_CHECKPOINTS_PER_DRAFT) {
    const oldest = byDraft.keys().next().value;
    if (oldest !== undefined) byDraft.delete(oldest);
  }
  byDraft.set(key, checkpoint);
}

/** Replays a prepared pod (single-set or multi-set Chaos) until a human owes a pick or every pack empties. */
export function runPreparedSeatedDraft(
  prepared: PreparedDraft,
  options: Pick<SeatedDraftOptions, 'humanSeats' | 'picks' | 'pickIndices'> = {},
): SeatedDraftProgress {
  const humanSeats = options.humanSeats ?? [0];
  if (new Set(humanSeats).size !== humanSeats.length) {
    throw new DraftError('the same seat is listed as a person twice');
  }
  for (const seat of humanSeats) assertHumanSeat(seat, prepared.seats);
  const logs = new Map<number, readonly string[]>(
    humanSeats.map((seat) => [seat, options.picks?.[seat] ?? []]),
  );
  const indexLogs = new Map<number, readonly (number | null)[]>(
    humanSeats.map((seat) => [seat, options.pickIndices?.[seat] ?? []]),
  );
  const picks: Record<number, readonly string[]> = Object.fromEntries(logs);
  const minLogLen =
    humanSeats.length === 0 ? 0 : Math.min(...humanSeats.map((seat) => logs.get(seat)?.length ?? 0));
  const cachedByDraft = SEATED_CHECKPOINT_CACHE.get(prepared);
  let hit: SeatedDraftCheckpoint | undefined;
  if (cachedByDraft !== undefined) {
    for (let upTo = minLogLen; upTo >= 0; upTo -= 1) {
      const candidate = cachedByDraft.get(checkpointKey(humanSeats, logs, indexLogs, upTo));
      if (candidate !== undefined) {
        hit = candidate;
        break;
      }
    }
  }
  let states = hit === undefined ? emptySeats(prepared.seats) : hit.states;
  let logIndex = hit === undefined ? 0 : hit.logIndex;
  const startRound = hit === undefined ? 1 : hit.round;

  const progressAt = (
    current: readonly SeatState[],
    owed: readonly SeatedDraftChoice[],
    result: DraftResult | null,
  ): SeatedDraftProgress => ({
    seed: prepared.context.seed,
    humanSeats,
    picks,
    seats: current.map((state) => ({ seat: state.seat, picks: state.picks })),
    rounds: prepared.rounds,
    directions: Array.from({ length: prepared.rounds }, (_unused, index) => passDirection(index + 1)),
    ratings: prepared.ratings,
    botPolicy: prepared.context.botPolicy,
    owed,
    result,
  });

  for (let round = startRound; round <= prepared.rounds; round += 1) {
    const resumingMidRound = hit !== undefined && round === hit.round;
    if (!resumingMidRound) {
      states = openRound(states, prepared.context, round);
    }
    const direction = passDirection(round);
    for (
      let pickNumber = hit !== undefined && round === hit.round ? hit.pickNumber : 1;
      states.some((state) => state.pack.cards.length > 0);
      pickNumber += 1
    ) {
      storeCheckpoint(prepared, humanSeats, logs, indexLogs, { states, round, pickNumber, logIndex });
      // Each person's pick is taken the moment it is logged rather than when
      // the round completes. Two things depend on it: a pick that is not in
      // that seat's pack is refused *while the person who sent it is still
      // there to be told*, and a seat that has picked can be shown as having
      // picked. The pack still does not move until nobody is owed, which is
      // the rule that keeps the round simultaneous.
      const owed: SeatedDraftChoice[] = [];
      let taken = states;
      for (const seat of humanSeats) {
        const state = taken[seat];
        if (state === undefined) throw new DraftError('a seat disappeared from the pod');
        const logged = logs.get(seat)?.[logIndex];
        if (logged === undefined) {
          owed.push({
            seat,
            round,
            pickNumber,
            packSize: state.pack.cards.length,
            openedBy: state.pack.openedBy,
            cards: state.pack.cards,
            foils: state.pack.foils,
          });
          continue;
        }
        const expectedIndex = indexLogs.get(seat)?.[logIndex];
        taken = taken.map((entry) =>
          entry.seat === seat
            ? takeHumanPick(state, logged, round, pickNumber, logIndex, expectedIndex)
            : entry,
        );
      }
      if (owed.length > 0) return progressAt(taken, owed, null);
      // The bots pick from their own packs, so taking them after the people
      // rather than beside them changes nothing either of them can see.
      const chosen = taken.map((state) =>
        logs.has(state.seat) ? state : takePick(state, prepared.context, round, pickNumber),
      );
      logIndex += 1;
      states = passPacks(chosen, direction);
    }
  }

  storeCheckpoint(prepared, humanSeats, logs, indexLogs, {
    states,
    round: prepared.rounds + 1,
    pickNumber: 1,
    logIndex,
  });

  for (const seat of humanSeats) {
    const extra = (logs.get(seat)?.length ?? 0) - logIndex;
    if (extra > 0) {
      throw new DraftError(
        `seat ${String(seat)}'s pick log has ${String(extra)} extra entry after the draft finished`,
      );
    }
  }
  return progressAt(states, [], draftResult(prepared.context, states, prepared.rounds, prepared.ratings));
}
