/**
 * Refits `packages/draft-export/src/rating-calibration.ts`: the fixed map from
 * a card's evaluation to its absolute 0-5 rating (`src/absolute-rating.ts`).
 *
 *   npm run reference:reduced -- --out out/reference
 *   npx tsx packages/draft-export/tools/rating-calibration/fit.ts \
 *     --reference out/reference --rankings tools/forge/dist/res/draft/rankings \
 *     --sets m11,m13,rtr [--write packages/draft-export/src/rating-calibration.ts]
 *
 * Neither input is in the repository: the reduced reference sets are
 * gitignored output and the rankings ship inside the downloaded Forge build.
 * So the fitted table is committed, and this tool is how it is reproduced.
 * Without `--write` it prints the report and the file it would write and
 * touches nothing.
 *
 * It fits stage one (ridge least squares of pick percentile on the rating
 * features) and stage two (an isotonic map from that index to pick
 * percentile, over quantile bins) on every named set, and reports, for
 * each set held out in turn, the Spearman correlation with Forge's pick order
 * of the rating fitted on the other sets. Lands are left out: `evaluateCard`
 * scores every land 0 and `rateCards` puts them at the floor without asking
 * the map.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';
import { isLand, parseCards } from '@mtg/dsl';
import type { RatingCalibration, RatingFeature, RatingFeatures } from '../../src/absolute-rating';
import { pickPercentileOf, RATING_FEATURES, ratingFeatures, ratingIndex } from '../../src/absolute-rating';

/** Ridge penalty on every coefficient but the intercept. */
const RIDGE = 1;

/**
 * Quantile edges of the bins the isotonic stage starts from, before pooling.
 * Finer at the top, because the top of the scale is what the number is read
 * for: equal twelfths pooled every bomb with the merely good and held the
 * best card anywhere at 4.3. Measured on the three rotations, these edges move
 * no held-out Spearman by more than 0.002 and lower the mean pick error.
 */
const KNOT_EDGES: readonly number[] = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.85, 0.92, 0.96, 0.985, 1];

/** Real cards whose ratings the docblock prints, so a refit shows what it moved. */
const ANCHORS: readonly string[] = [
  'Baneslayer Angel',
  'Grave Titan',
  'Inferno Titan',
  'Sun Titan',
  'Frost Titan',
  'Primeval Titan',
  'Thundermaw Hellkite',
  'Desecration Demon',
  'Doom Blade',
  'Lightning Bolt',
  'Pacifism',
  'Searing Spear',
  'Giant Spider',
  'Silvercoat Lion',
  'Runeclaw Bear',
  'Walking Corpse',
  'Mind Rot',
];

interface Row {
  readonly set: string;
  readonly name: string;
  readonly features: RatingFeatures;
  /** `evaluateCard`'s raw score, for the comparison line. */
  readonly score: number;
  /** 1 for Forge's first pick of the set, falling linearly to 0 past its last. */
  readonly pick: number;
}

interface Args {
  readonly reference: string;
  readonly rankings: string;
  readonly sets: readonly string[];
  readonly write: string | null;
}

function parseArgs(argv: readonly string[]): Args {
  const value = (flag: string): string | null => {
    const at = argv.indexOf(flag);
    if (at === -1) return null;
    const next = argv[at + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`);
    return next;
  };
  const reference = value('--reference');
  const rankings = value('--rankings');
  const sets = value('--sets');
  if (reference === null || rankings === null || sets === null) {
    throw new Error('usage: fit.ts --reference <dir> --rankings <dir> --sets <a,b,c> [--write <file>]');
  }
  return { reference, rankings, sets: sets.split(','), write: value('--write') };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

interface Loaded {
  readonly rows: readonly Row[];
  readonly provenance: readonly string[];
}

function load(args: Args): Loaded {
  const rows: Row[] = [];
  const provenance: string[] = [];
  for (const code of args.sets) {
    const setText = readFileSync(join(args.reference, code, 'set.json'), 'utf8');
    const rankText = readFileSync(join(args.rankings, `${code}.rnk`), 'utf8');
    const ranked = rankText.split('\n').filter((line) => line.startsWith('#'));
    const rankOf = new Map(
      ranked.map((line) => {
        const [rank, name] = line.slice(1).split('|');
        return [name ?? '', Number(rank)] as const;
      }),
    );
    const cards = parseCards((JSON.parse(setText) as { readonly cards: readonly unknown[] }).cards);
    let used = 0;
    for (const card of cards) {
      const rank = rankOf.get(card.name);
      if (isLand(card) || rank === undefined) continue;
      const evaluation = evaluateCard(card, DEFAULT_SCORE_WEIGHTS);
      rows.push({
        set: code,
        name: card.name,
        features: ratingFeatures(evaluation, DEFAULT_SCORE_WEIGHTS),
        score: evaluation.score,
        pick: 1 - (rank - 1) / ranked.length,
      });
      used += 1;
    }
    provenance.push(
      `${code}: ${used} nonland cards, set.json sha256 ${sha256(setText)}, ${code}.rnk sha256 ${sha256(rankText)} (${ranked.length} ranked)`,
    );
  }
  return { rows, provenance };
}

/** Ridge least squares by Gaussian elimination: small and dense, so nothing cleverer is needed. */
function fitIndex(rows: readonly Row[]): Pick<RatingCalibration, 'intercept' | 'coefficients'> {
  const width = RATING_FEATURES.length + 1;
  const design = rows.map((row) => [1, ...RATING_FEATURES.map((feature) => row.features[feature])]);
  const normal = Array.from({ length: width }, (_r, i) =>
    Array.from({ length: width }, (_c, j) =>
      design.reduce((sum, x) => sum + (x[i] ?? 0) * (x[j] ?? 0), i === j && i > 0 ? RIDGE : 0),
    ),
  );
  const rhs = Array.from({ length: width }, (_r, i) =>
    design.reduce((sum, x, at) => sum + (x[i] ?? 0) * (rows[at]?.pick ?? 0), 0),
  );
  const solution = solve(normal, rhs);
  const coefficients = Object.fromEntries(
    RATING_FEATURES.map((feature, at) => [feature, round(solution[at + 1] ?? 0, 4)]),
  ) as Record<RatingFeature, number>;
  return { intercept: round(solution[0] ?? 0, 4), coefficients };
}

function solve(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i] ?? 0]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot] ?? [], a[col] ?? []];
    const lead = a[col] ?? [];
    for (let row = col + 1; row < n; row += 1) {
      const target = a[row] ?? [];
      const factor = (target[col] ?? 0) / (lead[col] ?? 1);
      for (let k = col; k <= n; k += 1) target[k] = (target[k] ?? 0) - factor * (lead[k] ?? 0);
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const line = a[row] ?? [];
    let sum = line[n] ?? 0;
    for (let k = row + 1; k < n; k += 1) sum -= (line[k] ?? 0) * (out[k] ?? 0);
    out[row] = sum / (line[row] ?? 1);
  }
  return out;
}

/** Quantile bins of (index, pick), pooled until pick ascends (pool-adjacent-violators). */
function fitKnots(points: readonly (readonly [number, number])[]): RatingCalibration['knots'] {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const blocks: { x: number; y: number; w: number }[] = [];
  for (let bin = 0; bin + 1 < KNOT_EDGES.length; bin += 1) {
    const slice = sorted.slice(
      Math.round((KNOT_EDGES[bin] ?? 0) * sorted.length),
      Math.round((KNOT_EDGES[bin + 1] ?? 1) * sorted.length),
    );
    if (slice.length === 0) continue;
    const block = {
      x: slice.reduce((sum, p) => sum + p[0], 0) / slice.length,
      y: slice.reduce((sum, p) => sum + p[1], 0) / slice.length,
      w: slice.length,
    };
    blocks.push(block);
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const prior = blocks[blocks.length - 2];
      if (last === undefined || prior === undefined || prior.y < last.y) break;
      blocks.splice(-2, 2, {
        x: (prior.x * prior.w + last.x * last.w) / (prior.w + last.w),
        y: (prior.y * prior.w + last.y * last.w) / (prior.w + last.w),
        w: prior.w + last.w,
      });
    }
  }
  return blocks.map((block) => [round(block.x, 4), round(block.y, 4)] as const);
}

function fit(rows: readonly Row[]): RatingCalibration {
  const index = fitIndex(rows);
  const partial: RatingCalibration = { ...index, knots: [[0, 0]] };
  const knots = fitKnots(rows.map((row) => [ratingIndex(row.features, partial), row.pick] as const));
  return { ...index, knots };
}

function ratingOf(row: Row, calibration: RatingCalibration): number {
  return 5 * pickPercentileOf(ratingIndex(row.features, calibration), calibration);
}

function ranks(values: readonly number[]): number[] {
  const order = values.map((value, at) => [value, at] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && order[end + 1]?.[0] === order[start]?.[0]) end += 1;
    for (let k = start; k <= end; k += 1) out[order[k]?.[1] ?? 0] = (start + end) / 2;
    start = end + 1;
  }
  return out;
}

function spearman(x: readonly number[], y: readonly number[]): number {
  const a = ranks(x);
  const b = ranks(y);
  const mean = (a.length - 1) / 2;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i += 1) {
    num += ((a[i] ?? 0) - mean) * ((b[i] ?? 0) - mean);
    da += ((a[i] ?? 0) - mean) ** 2;
    db += ((b[i] ?? 0) - mean) ** 2;
  }
  return num / Math.sqrt(da * db);
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

interface Report {
  readonly heldOut: readonly string[];
  readonly anchors: readonly string[];
}

function report(rows: readonly Row[], sets: readonly string[]): Report {
  const heldOut: string[] = [];
  const anchorLines = new Map<string, string>();
  for (const test of sets) {
    const calibration = fit(rows.filter((row) => row.set !== test));
    const held = rows.filter((row) => row.set === test);
    const rated = held.map((row) => ratingOf(row, calibration));
    const picks = held.map((row) => row.pick);
    const error = rated.reduce((sum, r, at) => sum + Math.abs(r / 5 - (picks[at] ?? 0)), 0) / held.length;
    heldOut.push(
      `fit on ${sets.filter((s) => s !== test).join('+')}, test on ${test} (${held.length} cards): ` +
        `Spearman ${spearman(rated, picks).toFixed(3)}, mean |pick error| ${error.toFixed(3)}`,
    );
    held.forEach((row, at) => {
      if (ANCHORS.includes(row.name) && !anchorLines.has(row.name)) {
        anchorLines.set(
          row.name,
          `${row.name} (${row.set}): held-out ${(rated[at] ?? 0).toFixed(2)}, Forge pick ${(5 * row.pick).toFixed(2)}`,
        );
      }
    });
  }
  return { heldOut, anchors: ANCHORS.flatMap((name) => anchorLines.get(name) ?? []) };
}

/** The committed file, docblock included, so the provenance is written by the run that produced the numbers. */
export function calibrationSource(
  calibration: RatingCalibration,
  provenance: readonly string[],
  fitted: Report,
  rawScore: readonly string[],
): string {
  const lines = (items: readonly string[]): string => items.map((item) => ` * - ${item}`).join('\n');
  const coefficients = RATING_FEATURES.map(
    (feature) => `    ${feature}: ${calibration.coefficients[feature]},`,
  ).join('\n');
  const knots = calibration.knots.map(([x, y]) => `    [${x}, ${y}],`).join('\n');
  return `/**
 * The fitted calibration behind \`./absolute-rating.ts\`. Generated; do not edit
 * by hand.
 *
 * ## Provenance
 *
 * Fitted on every nonland card of three printed sets, cut to what this kernel
 * runs exactly (\`npm run reference:reduced\`), against Forge 2.0.14's Limited
 * pick order for the same set (\`res/draft/rankings/<code>.rnk\`, rank 1 the
 * first pick). A card's target is its pick percentile, 1 for the first pick
 * and falling linearly over the ranked list. Scored at
 * \`DEFAULT_SCORE_WEIGHTS\`; a caller with other weights gets a rating this
 * table was not fitted for.
 *
${lines(provenance)}
 *
 * ## Held out
 *
 * Each set held out in turn, rated by a calibration fitted on the other two:
 *
${lines(fitted.heldOut)}
 *
 * For comparison, \`evaluateCard\`'s raw score against the same pick order:
 *
${lines(rawScore)}
 *
 * ## Anchors (held-out rating, then what Forge's pick percentile would read)
 *
${lines(fitted.anchors)}
 *
 * ## Refitting
 *
 * Neither input is in the repository, so this file is the committed record:
 *
 *     npm run reference:reduced -- --out out/reference
 *     npx tsx packages/draft-export/tools/rating-calibration/fit.ts \\
 *       --reference out/reference --rankings tools/forge/dist/res/draft/rankings \\
 *       --sets ${provenance.map((line) => line.split(':')[0]).join(',')} \\
 *       --write packages/draft-export/src/rating-calibration.ts
 *
 * Refit after any change to \`evaluateCard\`'s components or default weights,
 * since the features are read off them.
 */
import type { RatingCalibration } from './absolute-rating';

export const RATING_CALIBRATION: RatingCalibration = {
  intercept: ${calibration.intercept},
  coefficients: {
${coefficients}
  },
  knots: [
${knots}
  ],
};
`;
}

function rawScoreReport(rows: readonly Row[], sets: readonly string[]): string[] {
  return sets.map((code) => {
    const held = rows.filter((row) => row.set === code);
    const correlation = spearman(
      held.map((row) => row.score),
      held.map((row) => row.pick),
    );
    return `${code}: Spearman ${correlation.toFixed(3)}`;
  });
}

function main(argv: readonly string[]): void {
  const args = parseArgs(argv);
  const { rows, provenance } = load(args);
  const fitted = report(rows, args.sets);
  const source = calibrationSource(fit(rows), provenance, fitted, rawScoreReport(rows, args.sets));
  if (args.write === null) {
    process.stdout.write(source);
    return;
  }
  writeFileSync(args.write, source);
  process.stdout.write(`${fitted.heldOut.join('\n')}\nwrote ${args.write}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
