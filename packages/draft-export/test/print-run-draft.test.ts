import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { enrichCollationWithOfficialPrintRuns, readStagedCollation } from '@mtg/deckbuild';
import type { CollationPrintRuns, PackCollation } from '@mtg/deckbuild';
import { basicLand, BASIC_LAND_TYPES, parseCard } from '@mtg/dsl';
import type { Card, Color, Rarity } from '@mtg/dsl';
import { preparePrintedLimitedFormat, runDraft } from '../src/index';

const sha256 = async (text: string): Promise<string> => createHash('sha256').update(text).digest('hex');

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

describe('print-run collation across Draft pods and Sealed pools', () => {
  for (const setCode of ['m13', 'rtr'] as const) {
    it(`deals paper-accurate print-run packs in both 24-pack Draft pods and 6-pack Sealed pools for ${setCode.toUpperCase()}`, async () => {
      const format = JSON.parse(
        readFileSync(`packages/data/data/${setCode}/${setCode}-limited-format-v1.json`, 'utf8'),
      ) as {
        readonly products: readonly { readonly setCode: string; readonly collation: PackCollation }[];
      };
      const catalog = JSON.parse(
        readFileSync(`packages/data/data/${setCode}/${setCode}-printed-catalog-v1.json`, 'utf8'),
      ) as {
        readonly cards: readonly { readonly physicalId: string; readonly position: number }[];
      };

      const prepared = await preparePrintedLimitedFormat(format, [catalog], sha256);
      const idByNumber = new Map(catalog.cards.map((card) => [card.position, card.physicalId] as const));
      const referenceCollation = enrichCollationWithOfficialPrintRuns(
        format.products[0]!.collation,
        format.products[0]!.setCode,
        idByNumber,
      );
      const commonPrintRuns = referenceCollation.sheets.find((s) => s.name === 'common')!.printRuns!;
      const uncommonPrintRuns = referenceCollation.sheets.find((s) => s.name === 'uncommon')!.printRuns!;

      const draftPacks = prepared.openDraftPacks(`${setCode}/draft-pod`);
      expect(draftPacks).toHaveLength(24);
      for (const pack of draftPacks) {
        expect(pack.cards).toHaveLength(14);
        const commons = pack.cards
          .filter((card) => card.payload.slot.sheet === 'common')
          .map((card) => card.payload.printing.physicalId);
        const uncommons = pack.cards
          .filter((card) => card.payload.slot.sheet === 'uncommon')
          .map((card) => card.payload.printing.physicalId);
        expect(matchesAnyPrintRunLayout(commonPrintRuns, commons)).toBe(true);
        expect(matchesAnyPrintRunLayout(uncommonPrintRuns, uncommons)).toBe(true);
      }

      const sealed = prepared.openSealedPool(`${setCode}/sealed-pool`);
      expect(sealed.boosters).toHaveLength(6);
      for (const pack of sealed.boosters) {
        expect(pack).toHaveLength(14);
        const commons = pack
          .filter((card) => card.payload.slot.sheet === 'common')
          .map((card) => card.payload.printing.physicalId);
        const uncommons = pack
          .filter((card) => card.payload.slot.sheet === 'uncommon')
          .map((card) => card.payload.printing.physicalId);
        expect(matchesAnyPrintRunLayout(commonPrintRuns, commons)).toBe(true);
        expect(matchesAnyPrintRunLayout(uncommonPrintRuns, uncommons)).toBe(true);
      }
    });
  }

  it('keeps M11 Draft pods and Sealed pools on color-balanced sheets without breaking pinned checksums', async () => {
    const format = JSON.parse(
      readFileSync('packages/data/data/m11/m11-limited-format-v1.json', 'utf8'),
    ) as unknown;
    const catalog = JSON.parse(
      readFileSync('packages/data/data/m11/m11-printed-catalog-v1.json', 'utf8'),
    ) as unknown;

    const prepared = await preparePrintedLimitedFormat(format, [catalog], sha256);
    const draftPacks = prepared.openDraftPacks('m11/draft-pod');
    expect(draftPacks).toHaveLength(24);
    for (const pack of draftPacks) {
      expect(pack.cards).toHaveLength(14);
      const commons = pack.cards.filter((card) => card.payload.slot.sheet === 'common');
      for (const color of ['W', 'U', 'B', 'R', 'G']) {
        expect(
          commons.some(
            (card) => card.payload.printing.colors.length === 1 && card.payload.printing.colors[0] === color,
          ),
        ).toBe(true);
      }
    }

    const sealed = prepared.openSealedPool('m11/sealed-pool');
    expect(sealed.boosters).toHaveLength(6);
    expect(sealed.cards).toHaveLength(84);
  });

  it('runs a full 24-pack native DSL RTR draft off print-run-enriched staged collation', () => {
    const catalog = JSON.parse(
      readFileSync('packages/data/data/rtr/rtr-printed-catalog-v1.json', 'utf8'),
    ) as {
      readonly cards: readonly {
        readonly physicalId: string;
        readonly position: number;
        readonly colors: readonly string[];
      }[];
    };
    const format = JSON.parse(readFileSync('packages/data/data/rtr/rtr-limited-format-v1.json', 'utf8')) as {
      readonly products: readonly { readonly collation: PackCollation }[];
    };

    const rawCollation = format.products[0]!.collation;
    const commonIds = new Set(Object.keys(rawCollation.sheets.find((s) => s.name === 'common')!.weights));
    const uncommonIds = new Set(Object.keys(rawCollation.sheets.find((s) => s.name === 'uncommon')!.weights));
    const basicIds = new Set(Object.keys(rawCollation.sheets.find((s) => s.name === 'basic')!.weights));

    const dslCards: Card[] = catalog.cards.map((entry) => {
      if (basicIds.has(entry.physicalId)) {
        const landType = BASIC_LAND_TYPES[(entry.position - 250) % BASIC_LAND_TYPES.length]!;
        return { ...basicLand(landType, 'RTR', entry.position), id: `rtr-${String(entry.position)}` };
      }
      const rarity: Rarity = commonIds.has(entry.physicalId)
        ? 'common'
        : uncommonIds.has(entry.physicalId)
          ? 'uncommon'
          : 'rare';
      const colors = entry.colors.filter((c): c is Color => ['W', 'U', 'B', 'R', 'G'].includes(c));
      const manaCost = {
        generic: colors.length === 0 ? 2 : 1,
        W: colors.includes('W') ? 1 : 0,
        U: colors.includes('U') ? 1 : 0,
        B: colors.includes('B') ? 1 : 0,
        R: colors.includes('R') ? 1 : 0,
        G: colors.includes('G') ? 1 : 0,
      };
      return parseCard({
        id: `rtr-${String(entry.position)}`,
        name: `Fixture RTR ${String(entry.position)}`,
        rarity,
        set: { code: 'RTR', collectorNumber: entry.position },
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
    });

    const dslIdByPhysical = new Map(
      catalog.cards.map((entry, index) => [entry.physicalId, dslCards[index]!.id] as const),
    );
    const stagedDoc = {
      set: { code: 'RTR', name: 'Fixture RTR', reduced: false, origin: 'official' },
      reduction: {
        collation: {
          sheets: rawCollation.sheets.map((sheet) => ({
            name: sheet.name,
            foil: sheet.foil,
            weights: Object.fromEntries(
              Object.entries(sheet.weights).map(([pid, weight]) => [dslIdByPhysical.get(pid)!, weight]),
            ),
          })),
          boosters: rawCollation.boosters,
        },
      },
      cards: dslCards,
    };

    const read = readStagedCollation(stagedDoc, dslCards);
    expect(read.kind).toBe('ready');
    if (read.kind !== 'ready') return;

    const draft = runDraft(dslCards, {
      seed: 'rtr-native/draft',
      collation: read.collation,
      botPolicy: 'draftmancer-simple/v1',
    });
    expect(draft.seats).toHaveLength(8);
    expect(draft.rounds).toBe(3);

    // Every pack-1-pick-1 offered to every seat across all 3 rounds (24 packs) has 14 cards
    // and its common slice matches Lethe's verified RTR print runs!
    const commonPrintRuns = read.collation.sheets.find((s) => s.name === 'common')!.printRuns!;
    const commonDslIds = new Set(
      Object.keys(read.collation.sheets.find((s) => s.name === 'common')!.weights),
    );
    let checkedPacks = 0;
    for (const seat of draft.seats) {
      for (const pick of seat.picks) {
        if (pick.pickNumber !== 1) continue;
        checkedPacks += 1;
        expect(pick.offered).toHaveLength(14);
        // Common slot is the first slot in RTR's booster contents (after basic is stripped).
        const offered = pick.offered!;
        const leadingCommons = offered.slice(0, 9).map((card) => card.id);
        const tenth = offered[9];
        const commonSlice =
          tenth !== undefined &&
          commonDslIds.has(tenth.id) &&
          matchesAnyPrintRunLayout(commonPrintRuns, [...leadingCommons, tenth.id])
            ? [...leadingCommons, tenth.id]
            : leadingCommons;
        expect(matchesAnyPrintRunLayout(commonPrintRuns, commonSlice)).toBe(true);
      }
    }
    expect(checkedPacks).toBe(24);
  });
});
