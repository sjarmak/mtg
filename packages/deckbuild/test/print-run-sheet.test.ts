import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { basicLand, BASIC_LAND_TYPES, parseCard } from '@mtg/dsl';
import type { Card, Color, Rarity } from '@mtg/dsl';
import {
  enrichCollationWithOfficialPrintRuns,
  officialPrintRunMetadata,
  officialPrintRunSetCodes,
  openCollatedPool,
  readStagedCollation,
  SealedPoolError,
  withoutBasicLands,
} from '../src/index';
import type { CollationPrintRuns, PackCollation } from '../src/index';

interface PrintedCatalogFixture {
  readonly cards: readonly {
    readonly physicalId: string;
    readonly position: number;
    readonly colors: readonly string[];
    readonly typeLine: string;
  }[];
}

interface PrintedFormatFixture {
  readonly products: readonly {
    readonly setCode: string;
    readonly collation: PackCollation;
  }[];
}

function loadOfficialFixture(setCode: 'm11' | 'm13' | 'rtr') {
  const catalog = JSON.parse(
    readFileSync(`packages/data/data/${setCode}/${setCode}-printed-catalog-v1.json`, 'utf8'),
  ) as PrintedCatalogFixture;
  const format = JSON.parse(
    readFileSync(`packages/data/data/${setCode}/${setCode}-limited-format-v1.json`, 'utf8'),
  ) as PrintedFormatFixture;
  const product = format.products[0];
  if (product === undefined) throw new Error(`missing product for ${setCode}`);
  const cards = catalog.cards.map((entry) => ({
    id: entry.physicalId,
    position: entry.position,
    colors: entry.colors,
    typeLine: entry.typeLine,
  }));
  const idByNumber = new Map(cards.map((card) => [card.position, card.id] as const));
  const enriched = enrichCollationWithOfficialPrintRuns(product.collation, product.setCode, idByNumber, {
    cards,
    colorsOf: (card) => card.colors,
  });
  return { cards, idByNumber, rawCollation: product.collation, collation: enriched };
}

function makeSyntheticCard(
  setCode: string,
  collectorNumber: number,
  rarity: Rarity,
  colors: readonly Color[],
): Card {
  const manaCost = {
    generic: colors.length === 0 ? 2 : 1,
    W: colors.includes('W') ? 1 : 0,
    U: colors.includes('U') ? 1 : 0,
    B: colors.includes('B') ? 1 : 0,
    R: colors.includes('R') ? 1 : 0,
    G: colors.includes('G') ? 1 : 0,
  };
  return parseCard({
    id: `${setCode.toLowerCase()}-${String(collectorNumber)}`,
    name: `Fixture ${setCode} ${String(collectorNumber)}`,
    rarity,
    set: { code: setCode, collectorNumber },
    kind: 'creature',
    manaCost,
    colors: [...colors],
    supertypes: [],
    subtypes: ['Construct'],
    keywords: [],
    power: 2,
    toughness: 2,
    effects: [],
    abilities: [],
  });
}

function isCyclicSubsequence(run: readonly string[], slice: readonly string[]): boolean {
  if (slice.length === 0) return true;
  for (let start = 0; start < run.length; start += 1) {
    let matches = true;
    for (let offset = 0; offset < slice.length; offset += 1) {
      if (run[(start + offset) % run.length] !== slice[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}

function matchesAnyPrintRunLayout(printRuns: CollationPrintRuns, drawnIds: readonly string[]): boolean {
  for (const layout of printRuns.layouts) {
    const expectedLen = layout.slices.reduce((sum, slice) => sum + slice.count, 0);
    if (expectedLen !== drawnIds.length) continue;
    let cursor = 0;
    let allSlicesMatch = true;
    for (const slice of layout.slices) {
      const run = printRuns.runs[slice.run];
      if (run === undefined) {
        allSlicesMatch = false;
        break;
      }
      const segment = drawnIds.slice(cursor, cursor + slice.count);
      cursor += slice.count;
      if (!isCyclicSubsequence(run, segment)) {
        allSlicesMatch = false;
        break;
      }
    }
    if (allSlicesMatch) return true;
  }
  return false;
}

describe('circular print-run sheet slicing', () => {
  const ringCards = Array.from({ length: 12 }, (_, index) => ({
    id: `ring-${String(index + 1)}`,
    colors: [['W', 'U', 'B', 'R', 'G'][index % 5]!],
  }));
  const runA = ringCards.slice(0, 6).map((card) => card.id);
  const runB = ringCards.slice(6, 12).map((card) => card.id);

  const ringCollation: PackCollation = {
    sheets: [
      {
        name: 'common',
        weights: Object.fromEntries(ringCards.map((card) => [card.id, 1])),
        foil: false,
        printRuns: {
          runs: { A: runA, B: runB },
          layouts: [
            {
              weight: 1,
              slices: [
                { run: 'A', count: 3 },
                { run: 'B', count: 2 },
              ],
            },
            {
              weight: 1,
              slices: [
                { run: 'A', count: 2 },
                { run: 'B', count: 2 },
              ],
            },
          ],
          source: 'synthetic-ring-test',
        },
      },
      {
        name: 'foil',
        weights: Object.fromEntries(ringCards.map((card) => [card.id, 1])),
        foil: true,
      },
    ],
    boosters: [
      { contents: { common: 5 }, weight: 3 },
      { contents: { common: 4, foil: 1 }, weight: 1 },
    ],
  };

  it('slices circularly with wrap-around, zero intra-sheet duplicates, and exact foil-displaced pack sizes', () => {
    const pool = openCollatedPool(ringCards, ringCollation, { seed: 'ring/v1', boosters: 200 });
    const printRuns = ringCollation.sheets[0]!.printRuns!;
    let wrappedAround = false;
    let standardCount = 0;
    let foilCount = 0;

    for (let i = 0; i < pool.boosters.length; i += 1) {
      const pack = pool.boosters[i]!;
      const slots = pool.provenance.kind === 'sheets' ? pool.provenance.slots[i]! : [];
      expect(pack).toHaveLength(5);

      const commonIds = pack.filter((_, idx) => slots[idx]?.sheet === 'common').map((card) => card.id);
      const foilIds = pack.filter((_, idx) => slots[idx]?.sheet === 'foil').map((card) => card.id);

      expect(new Set(commonIds).size).toBe(commonIds.length);
      if (foilIds.length === 1) {
        expect(commonIds).toHaveLength(4);
        foilCount += 1;
      } else {
        expect(commonIds).toHaveLength(5);
        standardCount += 1;
      }
      expect(matchesAnyPrintRunLayout(printRuns, commonIds)).toBe(true);

      // Confirm wrap-around actually happens (last element of runA followed by first element).
      for (let j = 0; j + 1 < commonIds.length; j += 1) {
        if (commonIds[j] === runA[runA.length - 1] && commonIds[j + 1] === runA[0]) {
          wrappedAround = true;
        }
      }
    }

    expect(standardCount).toBeGreaterThan(100);
    expect(foilCount).toBeGreaterThan(20);
    expect(wrappedAround).toBe(true);
  });

  it('is 100% deterministic for a given seed', () => {
    const first = openCollatedPool(ringCards, ringCollation, { seed: 'determinism/v1', boosters: 40 });
    const second = openCollatedPool(ringCards, ringCollation, { seed: 'determinism/v1', boosters: 40 });
    expect(second).toEqual(first);
  });

  it('skips missing cards in a partially reduced pool while preserving run order and falls back cleanly when too shallow', () => {
    // Drop 2 cards from runA (leaving 4 >= max slice 3): still slices in factory order!
    const reducedCards = ringCards.filter((card) => card.id !== 'ring-2' && card.id !== 'ring-5');
    const reducedSheetWeights = Object.fromEntries(reducedCards.map((card) => [card.id, 1]));
    const reducedCollation: PackCollation = {
      sheets: [
        {
          ...ringCollation.sheets[0]!,
          weights: reducedSheetWeights,
        },
      ],
      boosters: [{ contents: { common: 5 }, weight: 1 }],
    };
    const survivingRunA = runA.filter((id) => id !== 'ring-2' && id !== 'ring-5');
    const partialPool = openCollatedPool(reducedCards, reducedCollation, {
      seed: 'partial/v1',
      boosters: 60,
    });
    for (const pack of partialPool.boosters) {
      const ids = pack.map((card) => card.id);
      expect(ids).toHaveLength(5);
      expect(new Set(ids).size).toBe(5);
      expect(isCyclicSubsequence(survivingRunA, ids.slice(0, 3))).toBe(true);
      expect(isCyclicSubsequence(runB, ids.slice(3, 5))).toBe(true);
    }

    // Drop 4 cards from runA (leaving 2 < required slice 3): falls back cleanly to balanceColors!
    const shallowCards = ringCards.filter(
      (card) => !['ring-2', 'ring-3', 'ring-4', 'ring-5'].includes(card.id),
    );
    const fallbackCollation: PackCollation = {
      sheets: [
        {
          ...ringCollation.sheets[0]!,
          weights: Object.fromEntries(shallowCards.map((card) => [card.id, 1])),
          balanceColors: true,
        },
      ],
      boosters: [{ contents: { common: 5 }, weight: 1 }],
    };
    const fallbackPool = openCollatedPool(shallowCards, fallbackCollation, {
      seed: 'fallback/v1',
      boosters: 50,
      colorsOf: (card) => card.colors,
    });
    for (const pack of fallbackPool.boosters) {
      expect(pack).toHaveLength(5);
      expect(new Set(pack.map((card) => card.id)).size).toBe(5);
      for (const color of ['W', 'U', 'B', 'R', 'G']) {
        expect(pack.some((card) => card.colors.includes(color))).toBe(true);
      }
    }
  });

  it('rejects malformed printRuns upfront with SealedPoolError', () => {
    const badRun: PackCollation = {
      sheets: [
        {
          name: 'common',
          weights: Object.fromEntries(ringCards.map((card) => [card.id, 1])),
          printRuns: {
            runs: { A: runA },
            layouts: [{ weight: 1, slices: [{ run: 'MISSING', count: 2 }] }],
          },
        },
      ],
      boosters: [{ contents: { common: 2 }, weight: 1 }],
    };
    expect(() => openCollatedPool(ringCards, badRun, { seed: 'bad' })).toThrow(SealedPoolError);
  });
});

describe('verified official print runs (M13, RTR) and color-balanced fallback (M11)', () => {
  it('registers verified Lethe sources for M13 and RTR and omits unverified M11 print runs', () => {
    expect(officialPrintRunSetCodes()).toEqual(['M13', 'RTR']);
    expect(officialPrintRunMetadata('M13')).toMatchObject({
      setCode: 'M13',
      source: 'https://www.lethe.xyz/mtg/collation/m13.html',
      sheets: ['common', 'uncommon'],
    });
    expect(officialPrintRunMetadata('RTR')).toMatchObject({
      setCode: 'RTR',
      source: 'https://www.lethe.xyz/mtg/collation/rtr.html',
      sheets: ['common', 'uncommon'],
    });
    expect(officialPrintRunMetadata('M11')).toBeUndefined();
  });

  for (const setCode of ['m13', 'rtr'] as const) {
    it(`preserves exact Lethe factory adjacency and realistic 5-color balance over 500 ${setCode.toUpperCase()} packs`, () => {
      const fixture = loadOfficialFixture(setCode);
      const commonSheet = fixture.collation.sheets.find((sheet) => sheet.name === 'common');
      const uncommonSheet = fixture.collation.sheets.find((sheet) => sheet.name === 'uncommon');
      expect(commonSheet?.printRuns).toBeDefined();
      expect(uncommonSheet?.printRuns).toBeDefined();

      const pool = openCollatedPool(fixture.cards, fixture.collation, {
        seed: `${setCode}/500-packs`,
        boosters: 500,
        colorsOf: (card) => card.colors,
      });
      // Determinism check on the same seed.
      const repeat = openCollatedPool(fixture.cards, fixture.collation, {
        seed: `${setCode}/500-packs`,
        boosters: 500,
        colorsOf: (card) => card.colors,
      });
      expect(repeat.cards.map((card) => card.id)).toEqual(pool.cards.map((card) => card.id));

      const colorTotals: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
      let packsWithAll5Colors = 0;
      let monoColorShutouts = 0;
      let standardPacks = 0;
      let foilPacks = 0;

      for (let i = 0; i < pool.boosters.length; i += 1) {
        const pack = pool.boosters[i]!;
        const slots = pool.provenance.kind === 'sheets' ? pool.provenance.slots[i]! : [];
        expect(pack).toHaveLength(15);

        const commons = pack.filter((_, idx) => slots[idx]?.sheet === 'common');
        const uncommons = pack.filter((_, idx) => slots[idx]?.sheet === 'uncommon');
        const foils = pack.filter((_, idx) => slots[idx]?.sheet === 'foil');

        if (foils.length === 1) {
          expect(commons).toHaveLength(9);
          foilPacks += 1;
        } else {
          expect(commons).toHaveLength(10);
          standardPacks += 1;
        }
        expect(uncommons).toHaveLength(3);

        // Zero duplicates within common and uncommon slots.
        const commonIds = commons.map((card) => card.id);
        const uncommonIds = uncommons.map((card) => card.id);
        expect(new Set(commonIds).size).toBe(commonIds.length);
        expect(new Set(uncommonIds).size).toBe(uncommonIds.length);

        // Exact verified Lethe adjacency on BOTH commons and uncommons!
        expect(matchesAnyPrintRunLayout(commonSheet!.printRuns!, commonIds)).toBe(true);
        expect(matchesAnyPrintRunLayout(uncommonSheet!.printRuns!, uncommonIds)).toBe(true);

        const colorsInCommons = new Set<string>();
        for (const card of commons) {
          for (const color of card.colors) {
            if (color in colorTotals) {
              colorTotals[color] = (colorTotals[color] ?? 0) + 1;
              colorsInCommons.add(color);
            }
          }
        }
        if (colorsInCommons.size === 5) packsWithAll5Colors += 1;
        if (colorsInCommons.size <= 2) monoColorShutouts += 1;
      }

      expect(standardPacks).toBeGreaterThan(300);
      expect(foilPacks).toBeGreaterThan(60);
      expect(monoColorShutouts).toBe(0);
      // Real paper M13 (~80%) and RTR (~90%) have strong 5-color presence and balanced color shares.
      expect(packsWithAll5Colors / pool.boosters.length).toBeGreaterThan(0.75);
      const totalColorPips = Object.values(colorTotals).reduce((a, b) => a + b, 0);
      for (const color of ['W', 'U', 'B', 'R', 'G']) {
        const share = (colorTotals[color] ?? 0) / totalColorPips;
        expect(share).toBeGreaterThan(0.17);
        expect(share).toBeLessThan(0.23);
      }
    });
  }

  it('falls back cleanly to color-balanced-sheet.ts for M11 over 500 packs with zero color shutouts', () => {
    const fixture = loadOfficialFixture('m11');
    const commonSheet = fixture.collation.sheets.find((sheet) => sheet.name === 'common');
    expect(commonSheet?.printRuns).toBeUndefined();
    expect(commonSheet?.balanceColors).toBe(true);

    const pool = openCollatedPool(fixture.cards, fixture.collation, {
      seed: 'm11/500-packs',
      boosters: 500,
      colorsOf: (card) => card.colors,
    });
    const colorTotals: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };

    for (let i = 0; i < pool.boosters.length; i += 1) {
      const pack = pool.boosters[i]!;
      const slots = pool.provenance.kind === 'sheets' ? pool.provenance.slots[i]! : [];
      expect(pack).toHaveLength(15);
      const commons = pack.filter((_, idx) => slots[idx]?.sheet === 'common');
      expect(commons.length === 9 || commons.length === 10).toBe(true);
      expect(new Set(commons.map((card) => card.id)).size).toBe(commons.length);

      for (const color of ['W', 'U', 'B', 'R', 'G']) {
        expect(commons.some((card) => card.colors.length === 1 && card.colors[0] === color)).toBe(true);
      }
      for (const card of commons) {
        for (const color of card.colors) {
          if (color in colorTotals) colorTotals[color] = (colorTotals[color] ?? 0) + 1;
        }
      }
    }

    const totalColorPips = Object.values(colorTotals).reduce((a, b) => a + b, 0);
    for (const color of ['W', 'U', 'B', 'R', 'G']) {
      const share = (colorTotals[color] ?? 0) / totalColorPips;
      expect(share).toBeGreaterThan(0.17);
      expect(share).toBeLessThan(0.23);
    }
  });
});

describe('readStagedCollation and withoutBasicLands print-run plumbing', () => {
  it('enriches staged M13 documents automatically and preserves explicit printRuns across withoutBasicLands', () => {
    const fixture = loadOfficialFixture('m13');
    const commonIds = new Set(
      Object.keys(fixture.rawCollation.sheets.find((s) => s.name === 'common')!.weights),
    );
    const uncommonIds = new Set(
      Object.keys(fixture.rawCollation.sheets.find((s) => s.name === 'uncommon')!.weights),
    );
    const basicIds = new Set(
      Object.keys(fixture.rawCollation.sheets.find((s) => s.name === 'basic')!.weights),
    );

    // Build a full 249-card synthetic DSL card list with M13 collector numbers and colors.
    const dslCards: Card[] = fixture.cards.map((entry) => {
      if (basicIds.has(entry.id)) {
        const landType = BASIC_LAND_TYPES[(entry.position - 230) % BASIC_LAND_TYPES.length]!;
        return { ...basicLand(landType, 'M13', entry.position), id: `m13-${String(entry.position)}` };
      }
      const rarity: Rarity = commonIds.has(entry.id)
        ? 'common'
        : uncommonIds.has(entry.id)
          ? 'uncommon'
          : 'rare';
      const colors = entry.colors.filter((c): c is Color => ['W', 'U', 'B', 'R', 'G'].includes(c));
      return makeSyntheticCard('M13', entry.position, rarity, colors);
    });
    const dslIdByPhysical = new Map(
      fixture.cards.map((entry, index) => [entry.id, dslCards[index]!.id] as const),
    );
    const stagedDocument = {
      set: { code: 'M13', name: 'Fixture M13', reduced: false, origin: 'official' },
      reduction: {
        collation: {
          sheets: fixture.rawCollation.sheets.map((sheet) => ({
            name: sheet.name,
            foil: sheet.foil,
            weights: Object.fromEntries(
              Object.entries(sheet.weights).map(([pid, weight]) => [dslIdByPhysical.get(pid)!, weight]),
            ),
          })),
          boosters: fixture.rawCollation.boosters,
        },
      },
      cards: dslCards,
    };

    const read = readStagedCollation(stagedDocument, dslCards);
    expect(read.kind).toBe('ready');
    if (read.kind !== 'ready') return;

    const commonSheet = read.collation.sheets.find((sheet) => sheet.name === 'common');
    const uncommonSheet = read.collation.sheets.find((sheet) => sheet.name === 'uncommon');
    expect(commonSheet?.printRuns?.source).toBe('https://www.lethe.xyz/mtg/collation/m13.html');
    expect(uncommonSheet?.printRuns?.source).toBe('https://www.lethe.xyz/mtg/collation/m13.html');

    // Open a 6-pack sealed pool off the staged collation: 14 cards per pack (basics removed), exact adjacency!
    const pool = openCollatedPool(dslCards, read.collation, {
      seed: 'staged-m13/sealed',
      boosters: 6,
      colorsOf: (card) => card.colors,
    });
    expect(pool.boosters).toHaveLength(6);
    for (let i = 0; i < pool.boosters.length; i += 1) {
      const pack = pool.boosters[i]!;
      const slots = pool.provenance.kind === 'sheets' ? pool.provenance.slots[i]! : [];
      expect(pack).toHaveLength(14);
      const commons = pack.filter((_, idx) => slots[idx]?.sheet === 'common').map((c) => c.id);
      const uncommons = pack.filter((_, idx) => slots[idx]?.sheet === 'uncommon').map((c) => c.id);
      expect(matchesAnyPrintRunLayout(commonSheet!.printRuns!, commons)).toBe(true);
      expect(matchesAnyPrintRunLayout(uncommonSheet!.printRuns!, uncommons)).toBe(true);
    }

    // Explicit printRuns on a custom set survive both readStagedCollation and withoutBasicLands.
    const customColors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
    const customCards = Array.from({ length: 10 }, (_, idx) =>
      makeSyntheticCard('CUS', idx + 1, 'common', [customColors[idx % 5]!]),
    );
    const customBasic = basicLand('Plains', 'CUS', 11);
    const customAll = [...customCards, customBasic];
    const customPrintRuns: CollationPrintRuns = {
      runs: {
        A: customCards.slice(0, 5).map((card) => card.id),
        B: customCards.slice(5, 10).map((card) => card.id),
      },
      layouts: [
        {
          weight: 1,
          slices: [
            { run: 'A', count: 2 },
            { run: 'B', count: 2 },
          ],
        },
      ],
      source: 'custom-explicit',
    };
    const customCollation: PackCollation = {
      sheets: [
        { name: 'basic', weights: { [customBasic.id]: 1 }, foil: false },
        {
          name: 'common',
          weights: Object.fromEntries(customCards.map((card) => [card.id, 1])),
          foil: false,
          printRuns: customPrintRuns,
        },
      ],
      boosters: [{ contents: { basic: 1, common: 4 }, weight: 1 }],
    };
    const [withoutBasics] = withoutBasicLands(customAll, customCollation);
    expect(withoutBasics.sheets.find((s) => s.name === 'common')?.printRuns).toEqual(customPrintRuns);

    const stagedCustom = readStagedCollation(
      { set: { code: 'CUS' }, reduction: { collation: customCollation } },
      customAll,
    );
    expect(stagedCustom.kind).toBe('ready');
    if (stagedCustom.kind === 'ready') {
      expect(stagedCustom.collation.sheets.find((s) => s.name === 'common')?.printRuns).toEqual(
        customPrintRuns,
      );
    }
  });
});
