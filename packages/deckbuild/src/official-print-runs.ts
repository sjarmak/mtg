/**
 * Verified published factory print-run reconstructions for official Limited sets.
 *
 * Every card sequence committed here is keyed by collector number and comes
 * directly from a published print-sheet reconstruction documented with its
 * source URL and attribution:
 *
 * - **M13 (Magic 2013)**: US sequential C1/C2 common runs (`A`, `B`, `C1`,
 *   `C2` — all 101 commons) and uncommon runs (`A`, `B` — all 60 uncommons),
 *   from The Collation Project (`https://www.lethe.xyz/mtg/collation/m13.html`;
 *   common runs originally posted by Medussa on MTG Salvation and verified
 *   against US uncut sheet photographs by Brian Nocenti).
 * - **RTR (Return to Ravnica)**: US sequential C1/C2 common runs (`A`, `B`,
 *   `C1`, `C2` — all 101 commons) and uncommon runs (`A`, `B`, `C`, `D` — all
 *   80 uncommons), from The Collation Project
 *   (`https://www.lethe.xyz/mtg/collation/rtr.html`).
 * - **M11 (Magic 2011)**: No verified published card-by-card factory sheet
 *   reconstruction is available (`lethe.xyz/mtg/collation/m11.html` does not
 *   exist; Lethe's Core Set archive jumps from 6ED to M13). Rather than
 *   fabricate sheet sequences, M11 deliberately omits `printRuns` and enables
 *   `balanceColors: true` on its `common` sheet (matching MTGJSON's verified
 *   `balanceColors: true` flag) so it falls back cleanly to
 *   `color-balanced-sheet.ts`.
 *
 * Layout weights are solved directly from Wizards' 3:2 sheet printing ratio
 * (three 121-card `A/C1` sheets to two 121-card `B/C2` sheets) so every
 * non-short-printed common has an exact `12/121` as-fan per 10-common pack
 * (and proportional `54/605` in 9-common foil-displaced packs), while the
 * short-printed 101st common (`Evolving Wilds` #224 in M13, `Destroy the
 * Evidence` #64 in RTR) has the exact 5:6 short-print ratio (`10/121`).
 */
import type { CollationSheet, PackCollation } from './collation';
import { assertColorBalancedSheet, type CollationColors } from './color-balanced-sheet';
import type { CollationPrintRuns, PrintRunLayout } from './print-run-sheet';

interface CollectorNumberPrintRuns {
  readonly runs: Readonly<Record<string, readonly number[]>>;
  readonly layouts: readonly PrintRunLayout[];
  readonly source: string;
}

interface OfficialSetPrintRunSpec {
  readonly setCode: string;
  readonly source: string;
  readonly attribution: string;
  readonly sheets: Readonly<Record<string, CollectorNumberPrintRuns>>;
}

export interface OfficialPrintRunMetadata {
  readonly setCode: string;
  readonly source: string;
  readonly attribution: string;
  readonly sheets: readonly string[];
}

const M13_SOURCE = 'https://www.lethe.xyz/mtg/collation/m13.html';
const RTR_SOURCE = 'https://www.lethe.xyz/mtg/collation/rtr.html';

const M13_SPEC: OfficialSetPrintRunSpec = {
  setCode: 'M13',
  source: M13_SOURCE,
  attribution:
    'The Collation Project (lethe.xyz/mtg/collation/m13.html); common runs originally posted by Medussa (MTG Salvation) and verified from US uncut sheet photos by Brian Nocenti.',
  sheets: {
    common: {
      source: M13_SOURCE,
      runs: {
        // 33 distinct commons x 2 = 66 slots (top half of A/C1 sheet)
        A: [
          86, 186, 146, 9, 62, 100, 25, 75, 179, 152, 98, 17, 76, 155, 170, 157, 89, 18, 62, 137, 195, 124,
          100, 30, 41, 146, 172, 35, 82, 89, 61, 48, 178, 25, 30, 98, 53, 137, 186, 35, 143, 75, 108, 152,
          172, 34, 76, 157, 86, 9, 178, 124, 61, 170, 108, 17, 155, 48, 179, 34, 82, 195, 41, 18, 143, 53,
        ],
        // 22 distinct commons x 3 = 66 slots (top half of B/C2 sheet)
        B: [
          93, 40, 55, 147, 60, 101, 181, 11, 58, 130, 99, 164, 121, 15, 40, 110, 60, 55, 93, 13, 130, 147,
          165, 54, 99, 11, 189, 153, 3, 58, 93, 164, 78, 130, 40, 165, 110, 13, 55, 101, 153, 54, 15, 189, 78,
          99, 181, 3, 147, 164, 60, 121, 11, 110, 189, 54, 13, 153, 181, 15, 101, 78, 58, 121, 165, 3,
        ],
        // 27 distinct commons x 2 + 1 short-printed (#224) = 55 slots (bottom half of A/C1 sheet)
        C1: [
          194, 85, 135, 115, 74, 6, 196, 160, 144, 94, 66, 5, 90, 198, 192, 156, 47, 38, 119, 194, 122, 94,
          80, 2, 182, 79, 139, 83, 224, 160, 16, 47, 144, 119, 198, 85, 38, 139, 74, 192, 135, 2, 90, 79, 196,
          115, 122, 6, 80, 182, 5, 156, 83, 66, 16,
        ],
        // 18 distinct commons x 3 + 1 short-printed (#224) = 55 slots (bottom half of B/C2 sheet)
        C2: [
          49, 24, 163, 106, 51, 134, 12, 7, 190, 92, 149, 128, 24, 111, 169, 50, 116, 134, 163, 51, 224, 49,
          106, 149, 161, 111, 12, 126, 24, 169, 190, 116, 7, 128, 92, 49, 161, 51, 126, 106, 50, 190, 163,
          149, 111, 92, 134, 7, 161, 12, 116, 169, 126, 50, 128,
        ],
      },
      layouts: [
        // 10-common packs: exact 50/50 C1/C2 split and 3:2 sheet balance (total weight 22).
        {
          weight: 5,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 1 },
            { run: 'C1', count: 6 },
          ],
        },
        {
          weight: 6,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 5 },
          ],
        },
        {
          weight: 3,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 3 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 2,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 4 },
            { run: 'C2', count: 3 },
          ],
        },
        {
          weight: 4,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 2,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 3 },
            { run: 'C2', count: 3 },
          ],
        },
        // 9-common foil-replacement packs: foil displaces A (C1), B (C1/C2), or C2 (C2)
        // while preserving exact 3:2 sheet ratios (total weight 55).
        {
          weight: 10,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 1 },
            { run: 'C1', count: 6 },
          ],
        },
        {
          weight: 10,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 5 },
          ],
        },
        {
          weight: 5,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 1 },
            { run: 'C1', count: 5 },
          ],
        },
        {
          weight: 2,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 11,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 3 },
            { run: 'C2', count: 3 },
          ],
        },
        {
          weight: 3,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 1 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 9,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 3 },
          ],
        },
        {
          weight: 5,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 3 },
            { run: 'C2', count: 2 },
          ],
        },
      ],
    },
    uncommon: {
      source: M13_SOURCE,
      runs: {
        // 33 distinct uncommons x 2 = 66 slots (top half of uncommon sheet)
        A: [
          159, 10, 207, 201, 81, 73, 185, 127, 212, 4, 96, 43, 175, 215, 133, 39, 114, 67, 166, 73, 127, 95,
          201, 212, 28, 188, 151, 114, 215, 213, 10, 185, 67, 91, 207, 141, 42, 19, 166, 214, 96, 71, 151, 39,
          205, 91, 159, 42, 142, 19, 214, 211, 188, 81, 133, 4, 205, 213, 175, 71, 142, 28, 211, 43, 95, 141,
        ],
        // 27 distinct uncommons x 2 = 54 slots (bottom half of uncommon sheet)
        B: [
          154, 107, 65, 210, 171, 208, 31, 84, 57, 132, 173, 219, 202, 107, 52, 21, 154, 187, 208, 112, 46,
          31, 22, 177, 125, 84, 204, 52, 227, 21, 187, 112, 120, 209, 46, 27, 210, 105, 125, 171, 219, 65,
          202, 132, 227, 173, 204, 57, 22, 120, 105, 27, 209, 177,
        ],
      },
      layouts: [
        // Exact 13:7 split documented by Lethe: every uncommon has exact 3/60 = 0.05 as-fan.
        {
          weight: 13,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 1 },
          ],
        },
        {
          weight: 7,
          slices: [
            { run: 'A', count: 1 },
            { run: 'B', count: 2 },
          ],
        },
      ],
    },
  },
};

const RTR_SPEC: OfficialSetPrintRunSpec = {
  setCode: 'RTR',
  source: RTR_SOURCE,
  attribution:
    'The Collation Project (lethe.xyz/mtg/collation/rtr.html), US sequential C1/C2 common collation and 4-run uncommon collation.',
  sheets: {
    common: {
      source: RTR_SOURCE,
      runs: {
        // 33 distinct commons x 2 = 66 slots
        A: [
          26, 123, 93, 34, 69, 4, 88, 36, 128, 102, 27, 32, 125, 109, 19, 36, 239, 65, 2, 138, 42, 27, 107,
          113, 32, 66, 26, 128, 31, 88, 2, 113, 45, 58, 10, 107, 116, 65, 4, 80, 119, 93, 46, 116, 58, 69, 19,
          138, 45, 92, 9, 46, 119, 10, 109, 42, 123, 9, 102, 66, 125, 34, 92, 80, 239, 31,
        ],
        // 22 distinct commons x 3 = 66 slots (guild multicolor run)
        B: [
          156, 216, 160, 148, 199, 224, 205, 163, 151, 221, 193, 198, 149, 154, 195, 169, 165, 215, 223, 144,
          91, 169, 199, 154, 160, 198, 156, 221, 223, 163, 165, 249, 224, 195, 148, 149, 216, 193, 144, 151,
          215, 205, 249, 91, 224, 223, 198, 199, 215, 193, 148, 165, 221, 160, 169, 151, 216, 195, 163, 91,
          156, 154, 205, 144, 149, 249,
        ],
        // 27 distinct commons x 2 + 1 short-printed (#64) = 55 slots
        C1: [
          122, 37, 99, 70, 22, 56, 124, 112, 59, 21, 38, 94, 136, 60, 37, 244, 115, 38, 8, 59, 87, 41, 122,
          244, 56, 21, 72, 87, 132, 22, 75, 96, 124, 5, 242, 60, 43, 99, 8, 64, 136, 96, 41, 242, 12, 72, 43,
          132, 5, 94, 70, 115, 12, 112, 75,
        ],
        // 18 distinct commons x 3 + 1 short-printed (#64) = 55 slots
        C2: [
          48, 74, 28, 85, 118, 62, 53, 13, 105, 246, 68, 137, 48, 25, 74, 105, 118, 64, 55, 13, 85, 78, 137,
          237, 55, 62, 28, 118, 74, 108, 25, 237, 129, 78, 105, 53, 246, 62, 85, 129, 28, 108, 68, 55, 25,
          246, 129, 48, 78, 13, 137, 53, 68, 237, 108,
        ],
      },
      layouts: [
        // 10-common packs: unique exact solution for 50/50 C1/C2 and 3:2 sheet balance (weight 22).
        {
          weight: 5,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 6 },
          ],
        },
        {
          weight: 6,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 5 },
          ],
        },
        {
          weight: 9,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 2,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 4 },
            { run: 'C2', count: 2 },
          ],
        },
        // 9-common foil-replacement packs preserving exact 3:2 sheet ratios (weight 55).
        {
          weight: 5,
          slices: [
            { run: 'A', count: 1 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 6 },
          ],
        },
        {
          weight: 15,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 2 },
            { run: 'C1', count: 5 },
          ],
        },
        {
          weight: 5,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 1 },
            { run: 'C1', count: 6 },
          ],
        },
        {
          weight: 3,
          slices: [
            { run: 'A', count: 3 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 12,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 1 },
            { run: 'C2', count: 4 },
          ],
        },
        {
          weight: 6,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 2 },
            { run: 'C2', count: 3 },
          ],
        },
        {
          weight: 3,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 3 },
            { run: 'C2', count: 2 },
          ],
        },
        {
          weight: 6,
          slices: [
            { run: 'A', count: 4 },
            { run: 'B', count: 4 },
            { run: 'C2', count: 1 },
          ],
        },
      ],
    },
    uncommon: {
      source: RTR_SOURCE,
      runs: {
        // 22 distinct uncommons x 3 = 66 slots
        A: [
          24, 228, 50, 133, 79, 16, 98, 29, 114, 100, 30, 23, 61, 227, 95, 133, 24, 104, 77, 39, 98, 134, 16,
          61, 100, 228, 133, 20, 76, 104, 30, 131, 24, 79, 95, 77, 16, 39, 134, 76, 98, 50, 114, 23, 79, 29,
          131, 227, 20, 39, 61, 134, 50, 95, 228, 23, 76, 30, 114, 104, 29, 20, 77, 131, 100, 227,
        ],
        // 22 distinct uncommons x 3 = 66 slots
        B: [
          192, 233, 203, 222, 196, 232, 57, 3, 194, 229, 167, 211, 196, 233, 158, 184, 172, 225, 146, 222,
          192, 230, 179, 3, 168, 191, 232, 203, 161, 57, 168, 192, 225, 158, 211, 194, 232, 179, 222, 172,
          233, 167, 161, 191, 230, 146, 184, 196, 229, 203, 3, 146, 211, 191, 225, 167, 168, 172, 229, 179,
          184, 57, 194, 230, 158, 161,
        ],
        // 18 distinct uncommons x 3 = 54 slots
        C: [
          111, 81, 54, 117, 235, 103, 127, 7, 82, 234, 6, 47, 106, 84, 245, 126, 54, 11, 81, 40, 82, 127, 111,
          7, 235, 47, 117, 6, 103, 40, 11, 82, 126, 84, 234, 106, 235, 127, 81, 103, 245, 54, 111, 11, 47, 84,
          117, 234, 7, 126, 106, 40, 6, 245,
        ],
        // 18 distinct uncommons x 3 = 54 slots
        D: [
          182, 164, 181, 185, 207, 202, 204, 181, 186, 190, 173, 164, 145, 220, 214, 135, 182, 176, 218, 185,
          89, 214, 202, 164, 218, 186, 135, 89, 190, 182, 204, 145, 185, 135, 51, 207, 173, 176, 181, 220, 51,
          89, 214, 173, 204, 218, 220, 190, 202, 51, 176, 145, 186, 207,
        ],
      },
      layouts: [
        // Exact 33/40 for A & B and 27/40 for C & D: every uncommon has exact 3/80 as-fan.
        {
          weight: 13,
          slices: [
            { run: 'A', count: 1 },
            { run: 'B', count: 1 },
            { run: 'C', count: 1 },
          ],
        },
        {
          weight: 13,
          slices: [
            { run: 'A', count: 1 },
            { run: 'B', count: 1 },
            { run: 'D', count: 1 },
          ],
        },
        {
          weight: 7,
          slices: [
            { run: 'A', count: 1 },
            { run: 'C', count: 1 },
            { run: 'D', count: 1 },
          ],
        },
        {
          weight: 7,
          slices: [
            { run: 'B', count: 1 },
            { run: 'C', count: 1 },
            { run: 'D', count: 1 },
          ],
        },
      ],
    },
  },
};

const OFFICIAL_PRINT_RUN_SPECS: Readonly<Record<string, OfficialSetPrintRunSpec>> = {
  M13: M13_SPEC,
  RTR: RTR_SPEC,
};

/**
 * Sets whose MTGJSON `common` sheet sets `balanceColors: true` (for fallback
 * when no verified published print-run reconstruction exists, or when a reduced
 * set cannot fill a print run cleanly).
 */
const OFFICIAL_COLOR_BALANCED_COMMON_SETS: ReadonlySet<string> = new Set(['M11', 'M13', 'RTR']);

/** Official set codes with verified published factory print runs. */
export function officialPrintRunSetCodes(): readonly string[] {
  return Object.keys(OFFICIAL_PRINT_RUN_SPECS);
}

/** Attribution and sheet list for an official set with verified print runs, if any. */
export function officialPrintRunMetadata(setCode: string): OfficialPrintRunMetadata | undefined {
  const spec = OFFICIAL_PRINT_RUN_SPECS[setCode.trim().toUpperCase()];
  if (spec === undefined) return undefined;
  return {
    setCode: spec.setCode,
    source: spec.source,
    attribution: spec.attribution,
    sheets: Object.keys(spec.sheets),
  };
}

function bindPrintRuns(
  spec: CollectorNumberPrintRuns,
  cardIdByCollectorNumber: ReadonlyMap<number, string>,
  sheetWeights: Readonly<Record<string, number>>,
): CollationPrintRuns | null {
  const runs: Record<string, readonly string[]> = {};
  for (const [runName, collectorNumbers] of Object.entries(spec.runs)) {
    const mapped: string[] = [];
    for (const number of collectorNumbers) {
      const id = cardIdByCollectorNumber.get(number);
      if (id !== undefined && sheetWeights[id] !== undefined) mapped.push(id);
    }
    if (mapped.length === 0) return null;
    runs[runName] = mapped;
  }
  return {
    runs,
    layouts: spec.layouts,
    source: spec.source,
  };
}

function canColorBalanceSheet<CardType extends { readonly id: string }>(
  sheet: CollationSheet,
  collation: PackCollation,
  cardsById: ReadonlyMap<string, CardType>,
  colorsOf: CollationColors<CardType>,
): boolean {
  const entries: (readonly [CardType, number])[] = [];
  for (const [id, weight] of Object.entries(sheet.weights)) {
    const card = cardsById.get(id);
    if (card === undefined) return false;
    entries.push([card, weight]);
  }
  const counts = new Set(
    collation.boosters
      .map((booster) => booster.contents[sheet.name])
      .filter((count): count is number => count !== undefined),
  );
  if (counts.size === 0) return false;
  try {
    for (const count of counts) assertColorBalancedSheet(entries, count, colorsOf);
    return true;
  } catch {
    return false;
  }
}

export interface EnrichPrintRunOptions<CardType extends { readonly id: string }> {
  /**
   * Optional cards and color resolver used to verify whether `balanceColors`
   * can safely be enabled as a fallback on official `common` sheets that did
   * not already carry the flag (for example staged M11 documents).
   */
  readonly cards?: readonly CardType[] | undefined;
  readonly colorsOf?: CollationColors<CardType> | undefined;
}

/**
 * Enriches a `PackCollation` with verified factory print runs for official sets
 * (`M13`, `RTR`) when sheets do not already carry explicit `printRuns`, and
 * safely enables `balanceColors` on official `common` sheets (including `M11`)
 * when missing so sets without published print runs fall back to
 * `color-balanced-sheet.ts` rather than unguided weighted draws.
 */
export function enrichCollationWithOfficialPrintRuns<
  CardType extends { readonly id: string } = { readonly id: string },
>(
  collation: PackCollation,
  setCode: string,
  cardIdByCollectorNumber: ReadonlyMap<number, string>,
  options: EnrichPrintRunOptions<CardType> = {},
): PackCollation {
  const normalizedCode = setCode.trim().toUpperCase();
  const spec = OFFICIAL_PRINT_RUN_SPECS[normalizedCode];
  const colorBalancedCommon = OFFICIAL_COLOR_BALANCED_COMMON_SETS.has(normalizedCode);
  if (spec === undefined && !colorBalancedCommon) return collation;

  const cardsById =
    options.cards === undefined ? undefined : new Map(options.cards.map((card) => [card.id, card] as const));

  let changed = false;
  const sheets = collation.sheets.map((sheet): CollationSheet => {
    let next: CollationSheet = sheet;

    const sheetSpec = spec?.sheets[sheet.name];
    if (sheetSpec !== undefined && sheet.printRuns === undefined) {
      const bound = bindPrintRuns(sheetSpec, cardIdByCollectorNumber, sheet.weights);
      if (bound !== null) {
        next = { ...next, printRuns: bound };
        changed = true;
      }
    }

    if (
      colorBalancedCommon &&
      sheet.name === 'common' &&
      next.balanceColors === undefined &&
      cardsById !== undefined &&
      options.colorsOf !== undefined &&
      canColorBalanceSheet(next, collation, cardsById, options.colorsOf)
    ) {
      next = { ...next, balanceColors: true };
      changed = true;
    }

    return next;
  });

  return changed ? { ...collation, sheets } : collation;
}
