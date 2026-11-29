/**
 * The build-around rating: how strong a card is in a deck built for it, on
 * the same absolute scale as its typical rating (`./rating.ts`).
 *
 * `evaluateCard` prices a card with no deck in hand, and for most cards that
 * is the whole story: a vanilla body or a burn spell is worth the same in
 * every deck. The cards it is not the whole story for are the ones
 * `@mtg/deckbuild`'s `readsTheDeck` names — a subtype lord, a conditional
 * static, a sacrifice outlet, a counter payoff, a clone — and the cards that
 * feed them, which the deck builder credits through `priceAgainstDeck`'s
 * unlock term. This module asks the deck builder's own question of each of
 * those cards once per deck the set could build around it, and keeps the best
 * answer.
 *
 * ## The decks
 *
 * One per color pair the card can be cast in (its own colors, for a card of
 * three or more), drawn from the set itself, because the set is the whole of
 * what a drafter of it can be passed. A deck built for the card holds, first,
 * every card of the pair that makes the card better on its own — a partner,
 * found by pricing the card against a deck of that one card — best partner
 * first; then the pair's best cards by context-free score, to the deck's
 * spell count. One copy of each card: a drafter could see more, and could
 * also see fewer, so the set's own list is the stated assumption.
 *
 * The card is priced as a member of that deck by `priceAgainstDeck`, which is
 * both directions the deck builder counts: what the deck does for the card,
 * and what the card turns on in the deck. The rating of that evaluation goes
 * through the same calibration as the typical rating.
 *
 * ## When it equals the typical rating
 *
 * Exactly when no card of the set gains it anything: no partner, no deck, the
 * typical rating returned unchanged. And never below it, because a deck built
 * for a card can always be the deck that ignores it — a removal spell priced
 * into a deck of twenty-two other answers rates lower, and that deck is not
 * the one anybody builds around the removal spell.
 */
import type { CardScoreWeights, DeckBuildConfig, PoolCard } from '@mtg/deckbuild';
import {
  cardColors,
  COLOR_PAIRS,
  comparePoolCards,
  DEFAULT_DECK_BUILD_CONFIG,
  DEFAULT_SCORE_WEIGHTS,
  evaluatePool,
  priceAgainstDeck,
  readsTheDeck,
  spellCount,
} from '@mtg/deckbuild';
import type { Card, Color } from '@mtg/dsl';
import { isLand } from '@mtg/dsl';
import { ratingOfEvaluation } from './rating';

/** One card's two ratings, both in [0, 5]. */
export interface BuildAroundRating {
  readonly card: Card;
  /** `evaluateCard`'s context-free score, which `typical` reads. */
  readonly score: number;
  /** `rateCard`'s rating: the card in no deck in particular. */
  readonly typical: number;
  /** The card in the best deck its set can build around it; never below `typical`. */
  readonly buildAround: number;
  /** The colors of that deck, WUBRG order, or `null` when no deck beat the typical rating. */
  readonly colors: string | null;
}

/** A score gain below this is float noise rather than a partner. */
const PARTNER_EPSILON = 1e-9;

function castableIn(card: Card, colors: readonly Color[]): boolean {
  return cardColors(card).every((color) => colors.includes(color));
}

/** The color groups a deck built around `card` could be: each pair it fits, or its own colors past two. */
function deckColorsFor(card: Card): readonly (readonly Color[])[] {
  const pairs = COLOR_PAIRS.filter((pair) => castableIn(card, pair));
  return pairs.length > 0 ? pairs : [cardColors(card)];
}

/** Partners of `subject` in `spells`, best first: the cards that raise its price as a deck of one. */
function partnersOf(
  subject: PoolCard,
  spells: readonly PoolCard[],
  config: DeckBuildConfig,
): readonly PoolCard[] {
  const subjectReads = readsTheDeck(subject.card, config.weights);
  const alone = priceAgainstDeck([subject], [], config)[0]?.score ?? subject.score;
  const gains: { readonly partner: PoolCard; readonly gain: number }[] = [];
  for (const partner of spells) {
    if (partner.poolIndex === subject.poolIndex) continue;
    // A card that reads nothing gains only by turning on a partner that does.
    if (!subjectReads && !readsTheDeck(partner.card, config.weights)) continue;
    const gain = (priceAgainstDeck([subject], [partner], config)[0]?.score ?? alone) - alone;
    if (gain > PARTNER_EPSILON) gains.push({ partner, gain });
  }
  return gains
    .sort((a, b) => b.gain - a.gain || a.partner.poolIndex - b.partner.poolIndex)
    .map((entry) => entry.partner);
}

function deckFor(
  subject: PoolCard,
  partners: readonly PoolCard[],
  ranked: readonly PoolCard[],
  colors: readonly Color[],
  size: number,
): readonly PoolCard[] {
  const chosen = partners.filter((partner) => castableIn(partner.card, colors)).slice(0, size);
  const taken = new Set(chosen.map((pick) => pick.poolIndex));
  const fill = ranked.filter(
    (pick) =>
      pick.poolIndex !== subject.poolIndex && !taken.has(pick.poolIndex) && castableIn(pick.card, colors),
  );
  return [...chosen, ...fill.slice(0, size - chosen.length)];
}

function rateOne(
  subject: PoolCard,
  spells: readonly PoolCard[],
  ranked: readonly PoolCard[],
  config: DeckBuildConfig,
): BuildAroundRating {
  const typical = ratingOfEvaluation(subject, config.weights);
  const unchanged: BuildAroundRating = {
    card: subject.card,
    score: subject.score,
    typical,
    buildAround: typical,
    colors: null,
  };
  if (isLand(subject.card)) return unchanged;
  const partners = partnersOf(subject, spells, config);
  if (partners.length === 0) return unchanged;
  // The card itself is the deck's last spell slot.
  const size = spellCount(config) - 1;
  let best = unchanged;
  for (const colors of deckColorsFor(subject.card)) {
    const deck = deckFor(subject, partners, ranked, colors, size);
    const priced = priceAgainstDeck([subject], deck, config)[0];
    if (priced === undefined) continue;
    const rating = ratingOfEvaluation(priced, config.weights);
    if (rating > best.buildAround) best = { ...unchanged, buildAround: rating, colors: colors.join('') };
  }
  return best;
}

/**
 * Both ratings for every card of a set, in the set's order. The set is the
 * pool every deck is drawn from, so unlike `rateCards` this one does read the
 * rest of the list — that is what a build-around is.
 */
export function rateBuildAround(
  cards: readonly Card[],
  weights: CardScoreWeights = DEFAULT_SCORE_WEIGHTS,
): readonly BuildAroundRating[] {
  const config: DeckBuildConfig = { ...DEFAULT_DECK_BUILD_CONFIG, weights };
  const pool = evaluatePool(cards, weights);
  const spells = pool.filter((entry) => !isLand(entry.card));
  const ranked = [...spells].sort(comparePoolCards);
  return pool.map((subject) => rateOne(subject, spells, ranked, config));
}
