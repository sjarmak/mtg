/**
 * The fitted calibration behind `./absolute-rating.ts`. Generated; do not edit
 * by hand.
 *
 * ## Provenance
 *
 * Fitted on every nonland card of three printed sets, cut to what this kernel
 * runs exactly (`npm run reference:reduced`), against Forge 2.0.14's Limited
 * pick order for the same set (`res/draft/rankings/<code>.rnk`, rank 1 the
 * first pick). A card's target is its pick percentile, 1 for the first pick
 * and falling linearly over the ranked list. Scored at
 * `DEFAULT_SCORE_WEIGHTS`; a caller with other weights gets a rating this
 * table was not fitted for.
 *
 * - m11: 222 nonland cards, set.json sha256 231b60a4110cea44, m11.rnk sha256 47e49985752ae0ed (229 ranked)
 * - m13: 220 nonland cards, set.json sha256 f0986b1a68242445, m13.rnk sha256 df9484ceda29e2c6 (229 ranked)
 * - rtr: 236 nonland cards, set.json sha256 a96b18423e820d13, rtr.rnk sha256 dd092651d1402842 (249 ranked)
 *
 * ## Held out
 *
 * Each set held out in turn, rated by a calibration fitted on the other two:
 *
 * - fit on m13+rtr, test on m11 (222 cards): Spearman 0.670, mean |pick error| 0.178
 * - fit on m11+rtr, test on m13 (220 cards): Spearman 0.589, mean |pick error| 0.191
 * - fit on m11+m13, test on rtr (236 cards): Spearman 0.493, mean |pick error| 0.206
 *
 * For comparison, `evaluateCard`'s raw score against the same pick order:
 *
 * - m11: Spearman 0.346
 * - m13: Spearman 0.268
 * - rtr: Spearman 0.436
 *
 * ## Anchors (held-out rating, then what Forge's pick percentile would read)
 *
 * - Baneslayer Angel (m11): held-out 4.32, Forge pick 5.00
 * - Grave Titan (m11): held-out 4.58, Forge pick 4.98
 * - Inferno Titan (m11): held-out 4.63, Forge pick 4.91
 * - Sun Titan (m11): held-out 4.13, Forge pick 4.93
 * - Frost Titan (m11): held-out 3.45, Forge pick 4.96
 * - Primeval Titan (m11): held-out 4.31, Forge pick 4.87
 * - Thundermaw Hellkite (m13): held-out 4.51, Forge pick 4.93
 * - Desecration Demon (rtr): held-out 4.85, Forge pick 4.68
 * - Doom Blade (m11): held-out 2.85, Forge pick 4.21
 * - Lightning Bolt (m11): held-out 2.84, Forge pick 4.02
 * - Pacifism (m11): held-out 3.13, Forge pick 3.86
 * - Searing Spear (m13): held-out 3.11, Forge pick 3.71
 * - Giant Spider (m11): held-out 2.48, Forge pick 2.75
 * - Silvercoat Lion (m11): held-out 2.43, Forge pick 1.77
 * - Runeclaw Bear (m11): held-out 2.43, Forge pick 1.27
 * - Walking Corpse (m13): held-out 2.31, Forge pick 1.44
 * - Mind Rot (m11): held-out 1.74, Forge pick 1.94
 *
 * ## Refitting
 *
 * Neither input is in the repository, so this file is the committed record:
 *
 *     npm run reference:reduced -- --out out/reference
 *     npx tsx packages/draft-export/tools/rating-calibration/fit.ts \
 *       --reference out/reference --rankings tools/forge/dist/res/draft/rankings \
 *       --sets m11,m13,rtr \
 *       --write packages/draft-export/src/rating-calibration.ts
 *
 * Refit after any change to `evaluateCard`'s components or default weights,
 * since the features are read off them.
 */
import type { RatingCalibration } from './absolute-rating';

export const RATING_CALIBRATION: RatingCalibration = {
  intercept: 0.2135,
  coefficients: {
    creature: 0.2475,
    removal: 0.2798,
    keywords: 0.1776,
    body: 0.0121,
    loyalty: 0.3122,
    cost: -0.0163,
    answer: -0.0599,
    text: 0.1484,
  },
  knots: [
    [0.2502, 0.2221],
    [0.3517, 0.3778],
    [0.4438, 0.4138],
    [0.4975, 0.5314],
    [0.579, 0.5514],
    [0.6405, 0.6638],
    [0.7023, 0.7053],
    [0.7663, 0.8088],
    [0.8564, 0.8952],
    [1.045, 0.9622],
  ],
};
