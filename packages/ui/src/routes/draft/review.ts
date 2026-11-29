/**
 * A finished draft read back one pick at a time: what was taken, and what else
 * that pack held.
 *
 * Read-only by construction. The input is what the draft loop already kept
 * (`@mtg/draft-export`'s `DraftPick.offered`), and nothing here can record a
 * pick or touch the stored session, so looking back at a draft cannot change it.
 *
 * Generic over the card type for the same reason `./DraftPack.ts`'s surface is:
 * a kernel set drafts DSL cards and the Legacy Cube drafts catalog entries, and
 * each hands its own `DraftCardPresentation` to one shared screen. A format
 * reaches the review by turning its picks into `ReviewPickInput`s, which is the
 * whole of the wiring.
 *
 * # A rating is a fact with a source, never advice
 *
 * Each card carries the rating the presentation states for it, under the
 * source that rating came from (ADR-0005: no bare numbers). `passedHigher`
 * counts the cards in a pack that the same source rated above the card taken.
 * It says that, and only that: a rating is a measure of a card on its own, and
 * a pick that passed a higher number for a color the pool was already in is
 * often the right pick. So the screen states the count and draws no verdict.
 */
import type { DraftCardRating } from './DraftPack';
import { packOrderByRating } from './pack-order';

/** One pick as the review needs it. */
export interface ReviewPickInput<CardType> {
  /** 1-based pack round. */
  readonly round: number;
  /** 1-based pick within the round. */
  readonly pickNumber: number;
  /** The pack as it was offered, in dealt order, the card taken included. */
  readonly offered: readonly CardType[];
  /** Which card of `offered` was taken, by position. */
  readonly takenIndex: number;
}

export interface ReviewCard<CardType> {
  readonly card: CardType;
  /** Position in the dealt pack, so two copies of one common stay two cards. */
  readonly index: number;
  /** `null` when the format states no rating source at all. */
  readonly rating: DraftCardRating | null;
}

export interface ReviewRow<CardType> {
  readonly round: number;
  readonly pickNumber: number;
  readonly taken: ReviewCard<CardType>;
  /** The rest of the pack, best rated first, unrated last, then by rarity and deal. */
  readonly others: readonly ReviewCard<CardType>[];
  /** How many of `others` the same source rated strictly above the card taken. */
  readonly passedHigher: number;
}

function valueOf(rating: DraftCardRating | null): number | null {
  return rating === null ? null : rating.value;
}

/**
 * Builds the review rows, in pick order.
 *
 * Throws on a pick whose `takenIndex` is outside its pack: that is a caller
 * handing over a transcript that does not describe a draft, and a review drawn
 * from it would name a card nobody took.
 */
export function draftReview<CardType>(
  picks: readonly ReviewPickInput<CardType>[],
  options: {
    readonly ratingOf?: (card: CardType) => DraftCardRating | null;
    readonly rarityOf: (card: CardType) => string | null;
  },
): readonly ReviewRow<CardType>[] {
  const rate = options.ratingOf ?? ((): null => null);
  return picks.map((pick) => {
    const takenCard = pick.offered[pick.takenIndex];
    if (takenCard === undefined) {
      throw new Error(
        `pack ${String(pick.round)} pick ${String(pick.pickNumber)} took position ${String(pick.takenIndex)} of a ${String(pick.offered.length)}-card pack`,
      );
    }
    const ratings = pick.offered.map((card) => rate(card));
    const taken: ReviewCard<CardType> = {
      card: takenCard,
      index: pick.takenIndex,
      rating: ratings[pick.takenIndex] ?? null,
    };
    const others = packOrderByRating(pick.offered, (card) => valueOf(rate(card)), options.rarityOf)
      .filter((position) => position.index !== pick.takenIndex)
      .map((position): ReviewCard<CardType> => ({
        card: position.card,
        index: position.index,
        rating: ratings[position.index] ?? null,
      }));
    const takenValue = valueOf(taken.rating);
    const passedHigher = others.filter((other) => {
      const value = valueOf(other.rating);
      return value !== null && (takenValue === null || value > takenValue);
    }).length;
    return { round: pick.round, pickNumber: pick.pickNumber, taken, others, passedHigher };
  });
}

/**
 * The kernel draft's picks for one seat, or `null` when any of them was built
 * without its pack (a hand-made pick, which `DraftPick.offered` allows).
 *
 * The card taken is found by identity: the loop stores the very object it took
 * out of `offered`, so identity names the copy that was taken even in a pack
 * holding two of it.
 */
export function reviewInputsOf<CardType>(
  picks: readonly {
    readonly round: number;
    readonly pickNumber: number;
    readonly card: CardType;
    readonly offered?: readonly CardType[];
  }[],
): readonly ReviewPickInput<CardType>[] | null {
  const inputs: ReviewPickInput<CardType>[] = [];
  for (const pick of picks) {
    if (pick.offered === undefined) return null;
    const takenIndex = pick.offered.indexOf(pick.card);
    if (takenIndex < 0) return null;
    inputs.push({ round: pick.round, pickNumber: pick.pickNumber, offered: pick.offered, takenIndex });
  }
  return inputs;
}
