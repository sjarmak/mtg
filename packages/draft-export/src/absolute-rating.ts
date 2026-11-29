/**
 * The absolute rating: one card's evaluation -> a 0-5 number that means the
 * same thing in every set.
 *
 * `rateCards` used to min-max the deck builder's score over the set being
 * rated, so the best card of any set read 5.0 however ordinary it was. This
 * module replaces that with a fixed map, fitted once on real printed cards
 * against Forge's own Limited pick order (`./rating-calibration.ts` holds the
 * table and says where it came from). A card's rating is a function of that
 * card alone, so it cannot move when the rest of the set changes.
 *
 * The map has two stages.
 *
 * 1. **An index over the evaluation's components.** `evaluateCard`'s total
 *    score correlates with Forge's pick order at only 0.27-0.44 on a held-out
 *    set: it prices a card against its mana cost for a deck that already wants
 *    it, so a vanilla bear and Baneslayer Angel both read as fair rates. The
 *    *parts* of the score carry more than their sum does — a keyword, a
 *    loyalty counter or a removal clause is a stronger pick signal than the
 *    stat surplus beside it — so the index re-weights six groups of
 *    components, plus whether the card is a creature and whether it answers
 *    one. `evaluateCard`'s own weights are untouched; the deck builder still
 *    reads the score it always did.
 * 2. **A monotone piecewise-linear map from that index to a pick
 *    percentile**, isotonic over binned real cards, so the result is bounded
 *    and never reorders two cards the index separated. The rating is five
 *    times that percentile (`rating.ts`): a 4.0 is a card real drafters take
 *    ahead of about four in five cards of a real set.
 *
 * Rarity is deliberately not a feature, although it would lift the held-out
 * correlation to about 0.65. In a printed set it is a proxy for power that
 * Wizards assigned; in a set being designed it is the designer's own label,
 * and a rating that rose when a card moved to rare would hide exactly the
 * overpowered common the number is for finding.
 */
import type { CardEvaluation, CardScoreWeights } from '@mtg/deckbuild';
import { isRemovalCard } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import { isCreature } from '@mtg/dsl';
import { RATING_CALIBRATION } from './rating-calibration';

/** The inputs the index is a linear function of. */
export interface RatingFeatures {
  readonly creature: number;
  readonly removal: number;
  /** `keywords` and `keywordAbilities`. */
  readonly keywords: number;
  /** The printed body: stat surplus, the creature premium, a vanilla artifact's or battle's baseline. */
  readonly body: number;
  /** Loyalty: what a planeswalker makes an opponent spend. */
  readonly loyalty: number;
  /** Mana cost and reachability. */
  readonly cost: number;
  /** The answer premium and instant speed. */
  readonly answer: number;
  /** Everything else the score holds: abilities, effects, auras, and any component added later. */
  readonly text: number;
}

export type RatingFeature = keyof RatingFeatures;

/**
 * A fitted calibration: the index's intercept and coefficients, and the knots
 * of the index -> pick-percentile map, ascending in both columns.
 */
export interface RatingCalibration {
  readonly intercept: number;
  readonly coefficients: Readonly<Record<RatingFeature, number>>;
  readonly knots: readonly (readonly [index: number, pickPercentile: number])[];
}

/**
 * Which feature each named score component feeds. A component not named here
 * is `text`, so the features always partition the whole score and a component
 * added to `evaluateCard` later is counted rather than dropped.
 */
const COMPONENT_FEATURE: Readonly<Record<string, Exclude<RatingFeature, 'creature' | 'removal' | 'text'>>> = {
  keywords: 'keywords',
  keywordAbilities: 'keywords',
  statSurplus: 'body',
  creaturePremium: 'body',
  vanillaArtifactBaseline: 'body',
  defense: 'body',
  loyalty: 'loyalty',
  manaPenalty: 'cost',
  topEndUnreachable: 'cost',
  costReduction: 'cost',
  removalPremium: 'answer',
  instantSpeed: 'answer',
};

/**
 * Signed log: keeps a component's sign and order while damping the long tail,
 * where one evaluator outlier (a twenty-point ability) would otherwise own the
 * whole linear fit.
 */
function signedLog(value: number): number {
  return Math.sign(value) * Math.log1p(Math.abs(value));
}

/** The rating features of one evaluation, context-free or deck-conditioned alike. */
export function ratingFeatures(evaluation: CardEvaluation, weights: CardScoreWeights): RatingFeatures {
  const sums = { keywords: 0, body: 0, loyalty: 0, cost: 0, answer: 0, text: 0 };
  for (const component of evaluation.components) {
    sums[COMPONENT_FEATURE[component.name] ?? 'text'] += component.value;
  }
  const card: Card = evaluation.card;
  return {
    creature: isCreature(card) ? 1 : 0,
    removal: isRemovalCard(card, weights) ? 1 : 0,
    keywords: signedLog(sums.keywords),
    body: signedLog(sums.body),
    loyalty: signedLog(sums.loyalty),
    cost: signedLog(sums.cost),
    answer: signedLog(sums.answer),
    text: signedLog(sums.text),
  };
}

export const RATING_FEATURES: readonly RatingFeature[] = [
  'creature',
  'removal',
  'keywords',
  'body',
  'loyalty',
  'cost',
  'answer',
  'text',
];

/** Stage one: the linear index. */
export function ratingIndex(
  features: RatingFeatures,
  calibration: RatingCalibration = RATING_CALIBRATION,
): number {
  return RATING_FEATURES.reduce(
    (total, feature) => total + calibration.coefficients[feature] * features[feature],
    calibration.intercept,
  );
}

/**
 * Stage two: the pick percentile an index maps to, interpolated between the
 * table's knots and held at its two ends. The knots ascend in both columns,
 * so the map is monotone and bounded by construction.
 */
export function pickPercentileOf(index: number, calibration: RatingCalibration = RATING_CALIBRATION): number {
  const knots = calibration.knots;
  const first = knots[0];
  const last = knots[knots.length - 1];
  if (first === undefined || last === undefined) throw new Error('rating calibration has no knots');
  if (index <= first[0]) return first[1];
  if (index >= last[0]) return last[1];
  for (let at = 1; at < knots.length; at += 1) {
    const high = knots[at];
    const low = knots[at - 1];
    if (high === undefined || low === undefined || index > high[0]) continue;
    return low[1] + ((index - low[0]) / (high[0] - low[0])) * (high[1] - low[1]);
  }
  return last[1];
}

/**
 * The pick percentile one evaluation maps to. The evaluation may be
 * context-free or priced against a deck; the same table reads both, which is
 * what lets a build-around rating sit on the same scale as the typical one.
 */
export function evaluationPickPercentile(
  evaluation: CardEvaluation,
  weights: CardScoreWeights,
  calibration: RatingCalibration = RATING_CALIBRATION,
): number {
  return pickPercentileOf(ratingIndex(ratingFeatures(evaluation, weights), calibration), calibration);
}
