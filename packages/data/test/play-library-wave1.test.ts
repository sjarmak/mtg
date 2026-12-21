import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parsePrintedCardCatalog,
  parsePrintedConstructedFormat,
  parsePrintedLimitedFormat,
  serializedPrintedLimitedFormatContent,
} from '@mtg/printed-card';
import {
  CommanderPodsWave1Schema,
  CubesWave1Schema,
  HistoricalModernWave1Schema,
  HistoricalStandardWave1Schema,
  MultiSetLimitedWave1Schema,
  PauperCubeSnapshotSchema,
  RecentSetsWatchlistSchema,
} from '../src/play-library/schemas';

const dataRoot = new URL('../data/', import.meta.url);
const readJson = (relativePath: string): unknown =>
  JSON.parse(readFileSync(new URL(relativePath, dataRoot), 'utf8')) as unknown;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('Wave 1 Play Library collections and provenance', () => {
  it('validates Historical Standard cohorts, exact deck counts, and zero substitution invariants', () => {
    const doc = HistoricalStandardWave1Schema.parse(
      readJson('play-library/historical-standard-wave1-v1.json'),
    );
    expect(doc.highestQualifiedCohortId).toBe('wmc-2017');
    expect(doc.cohorts.map((cohort) => cohort.id)).toEqual([
      'caw-blade-2011',
      'pt-dka-2012',
      'scg-atl-2012',
      'pt-gtc-2013',
      'gp-miami-2013',
      'pt-ths-2013',
      'scg-atl-2014',
      'pt-ktk-2014',
      'ori-2015',
      'worlds-2017',
      'pt-xln-2017',
      'wmc-2017',
      'worlds-xxvi-2020',
    ]);

    const byId = new Map(doc.cohorts.map((cohort) => [cohort.id, cohort]));
    for (const fullTop8Id of [
      'pt-dka-2012',
      'pt-gtc-2013',
      'gp-miami-2013',
      'scg-atl-2014',
      'pt-ktk-2014',
      'pt-xln-2017',
    ]) {
      const cohort = byId.get(fullTop8Id)!;
      expect(cohort.priorityTier).toBe('primary-2011-2017');
      expect(cohort.summary.totalDecks).toBe(8);
      expect(cohort.summary.completeMainDecks).toBe(8);
      expect(cohort.summary.completeFullDecks).toBe(8);
      expect(cohort.summary.complete60Plus15Decks).toBe(8);
      expect(cohort.summary.highestCompleteMatchupQualified).toBe(true);
      expect(cohort.summary.topMissingCards).toEqual([]);
    }

    const scgAtl2012 = byId.get('scg-atl-2012')!;
    expect(scgAtl2012.priorityTier).toBe('primary-2011-2017');
    expect(scgAtl2012.summary.totalDecks).toBe(8);
    expect(scgAtl2012.summary.completeFullDecks).toBe(8);
    expect(scgAtl2012.summary.complete60Plus15Decks).toBe(7);
    expect(scgAtl2012.summary.highestCompleteMatchupQualified).toBe(true);

    const ptThs = byId.get('pt-ths-2013')!;
    expect(ptThs.priorityTier).toBe('primary-2011-2017');
    expect(ptThs.summary.totalDecks).toBe(8);
    expect(ptThs.summary.completeFullDecks).toBe(6);
    expect(ptThs.summary.complete60Plus15Decks).toBe(6);
    expect(ptThs.summary.highestCompleteMatchupQualified).toBe(true);
    expect(ptThs.summary.topMissingCards.map((card) => card.name)).toContain('Blood Baron of Vizkopa');

    const cawBlade = byId.get('caw-blade-2011')!;
    expect(cawBlade.priorityTier).toBe('primary-2011-2017');
    expect(cawBlade.summary.totalDecks).toBe(26);
    expect(cawBlade.summary.completeFullDecks).toBe(26);
    expect(cawBlade.summary.complete60Plus15Decks).toBe(25);
    expect(cawBlade.summary.highestCompleteMatchupQualified).toBe(true);

    const ori2015 = byId.get('ori-2015')!;
    expect(ori2015.priorityTier).toBe('primary-2011-2017');
    expect(ori2015.summary.totalDecks).toBe(2);
    expect(ori2015.summary.completeFullDecks).toBe(2);
    expect(ori2015.summary.highestCompleteMatchupQualified).toBe(true);
    expect(ori2015.summary.topMissingCards).toEqual([]);

    const worlds2017 = byId.get('worlds-2017')!;
    expect(worlds2017.priorityTier).toBe('primary-2011-2017');
    expect(worlds2017.summary.totalDecks).toBe(15);
    expect(worlds2017.summary.completeFullDecks).toBe(15);
    expect(worlds2017.summary.highestCompleteMatchupQualified).toBe(true);
    expect(worlds2017.summary.topMissingCards).toEqual([]);

    const wmc2017 = byId.get('wmc-2017')!;
    expect(wmc2017.priorityTier).toBe('primary-2011-2017');
    expect(wmc2017.summary.totalDecks).toBe(24);
    expect(wmc2017.summary.completeFullDecks).toBe(24);
    expect(wmc2017.summary.highestCompleteMatchupQualified).toBe(true);
    expect(wmc2017.summary.topMissingCards).toEqual([]);

    const worlds = byId.get('worlds-xxvi-2020')!;
    expect(worlds.summary.totalDecks).toBe(9);
    expect(worlds.summary.completeFullDecks).toBe(0);
    expect(worlds.summary.highestCompleteMatchupQualified).toBe(false);
    expect(worlds.summary.topMissingCards.length).toBeGreaterThan(0);

    for (const cohort of doc.cohorts) {
      expect(cohort.provenance.length).toBeGreaterThan(0);
      for (const entry of cohort.provenance) {
        expect(entry.sourceUrl).toMatch(/^https?:\/\//u);
        expect(entry.establishes.length).toBeGreaterThan(0);
      }
      for (const deck of cohort.decks) {
        expect(deck.establishes.length).toBeGreaterThan(0);
        const mainTotal = deck.mainboard.reduce((sum, slot) => sum + slot.count, 0);
        const sbTotal = deck.sideboard.reduce((sum, slot) => sum + slot.count, 0);
        expect(mainTotal).toBe(deck.expectedMainCount);
        expect(sbTotal).toBe(deck.expectedSideboardCount);
        const missingMain = deck.nativeStatus.missingCards
          .filter((card) => card.zone === 'mainboard')
          .reduce((sum, card) => sum + card.count, 0);
        const missingSb = deck.nativeStatus.missingCards
          .filter((card) => card.zone === 'sideboard')
          .reduce((sum, card) => sum + card.count, 0);
        expect(deck.nativeStatus.compiledMain + missingMain).toBe(mainTotal);
        expect(deck.nativeStatus.compiledSideboard + missingSb).toBe(sbTotal);
        expect(deck.nativeStatus.completeFull).toBe(missingMain === 0 && missingSb === 0);
      }
    }
  });

  it('validates Historical Modern Classics (2012–2016) cohorts, provenance URLs, and zero-substitution readiness', () => {
    const doc = HistoricalModernWave1Schema.parse(readJson('play-library/historical-modern-wave1-v1.json'));
    expect(doc.highestQualifiedCohortId).toBe('gp-la-2016-modern');
    expect(doc.cohorts.map((cohort) => cohort.id)).toEqual([
      'pt-rtr-2012-modern',
      'gp-chicago-2012-modern',
      'gp-antwerp-2013-modern',
      'pt-bng-2014-modern',
      'pt-frf-2015-modern',
      'gp-pittsburgh-2015-modern',
      'gp-la-2016-modern',
    ]);

    const fullTop8Ids = new Set([
      'pt-rtr-2012-modern',
      'pt-bng-2014-modern',
      'pt-frf-2015-modern',
      'gp-la-2016-modern',
    ]);

    const archetypes = new Set<string>();
    for (const cohort of doc.cohorts) {
      expect(cohort.decks).toHaveLength(8);
      expect(cohort.summary.totalDecks).toBe(8);
      expect(cohort.summary.highestCompleteMatchupQualified).toBe(true);
      if (fullTop8Ids.has(cohort.id)) {
        expect(cohort.summary.completeMainDecks).toBe(8);
        expect(cohort.summary.completeFullDecks).toBe(8);
        expect(cohort.summary.complete60Plus15Decks).toBe(8);
        expect(cohort.summary.topMissingCards).toEqual([]);
      } else {
        expect(cohort.summary.completeFullDecks).toBe(4);
        expect(cohort.summary.complete60Plus15Decks).toBe(4);
        expect(cohort.summary.topMissingCards.length).toBeGreaterThan(0);
      }
      expect(cohort.provenance.length).toBeGreaterThan(0);
      for (const entry of cohort.provenance) {
        expect(entry.sourceUrl).toMatch(/^https:\/\/www\.mtgtop8\.com\/event\?e=\d+&f=MO$/u);
      }
      for (const deck of cohort.decks) {
        archetypes.add(deck.archetype);
        expect(deck.sourceUrl).toMatch(/^https:\/\/www\.mtgtop8\.com\/event\?e=\d+&d=\d+&f=MO$/u);
        const mainTotal = deck.mainboard.reduce((sum, slot) => sum + slot.count, 0);
        const sbTotal = deck.sideboard.reduce((sum, slot) => sum + slot.count, 0);
        expect(mainTotal).toBe(deck.expectedMainCount);
        expect(sbTotal).toBe(deck.expectedSideboardCount);
        const missingMain = deck.nativeStatus.missingCards
          .filter((card) => card.zone === 'mainboard')
          .reduce((sum, card) => sum + card.count, 0);
        const missingSb = deck.nativeStatus.missingCards
          .filter((card) => card.zone === 'sideboard')
          .reduce((sum, card) => sum + card.count, 0);
        expect(deck.nativeStatus.compiledMain + missingMain).toBe(mainTotal);
        expect(deck.nativeStatus.compiledSideboard + missingSb).toBe(sbTotal);
        expect(deck.nativeStatus.completeFull).toBe(missingMain === 0 && missingSb === 0);
        if (fullTop8Ids.has(cohort.id)) {
          expect(deck.nativeStatus.completeFull).toBe(true);
        }
      }
    }

    const supplement = readJson('play-library/historical-modern-catalog-v1.json') as {
      readonly schemaVersion: number;
      readonly kind: string;
      readonly contentSha256: string;
      readonly cards: readonly {
        readonly name: string;
        readonly setCode: string;
        readonly rarity: string;
        readonly art?: { readonly images?: readonly { readonly uris?: Readonly<Record<string, string>> }[] };
      }[];
    };
    expect(supplement.schemaVersion).toBe(1);
    expect(supplement.kind).toBe('play-library-supplemental-catalog');
    expect(supplement.contentSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(supplement.cards.length).toBeGreaterThan(0);
    const names = supplement.cards.map((card) => card.name);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    for (const card of supplement.cards) {
      expect(card.setCode).toMatch(/^[A-Z0-9]{3,5}$/u);
      expect(['common', 'uncommon', 'rare', 'mythic']).toContain(card.rarity);
      expect(card.art?.images?.[0]?.uris?.['art_crop']).toMatch(
        /^https:\/\/cards\.scryfall\.io\/art_crop\//u,
      );
    }

    // Covers iconic Modern Classics archetypes across the four Pro Tour / GP Top 8 cohorts
    const joined = [...archetypes].join(' | ');
    for (const expected of [
      'Jund',
      'Affinity',
      'Burn',
      'UrzaTron',
      'Infect',
      'Twin',
      'Scapeshift',
      'Abzan',
    ]) {
      expect(joined).toContain(expected);
    }
  });

  it('pins SOM-MBS-NPH and AKH-HOU multi-set Limited recipes and seals som-mbs-nph format content', () => {
    const somMbsNph = parsePrintedLimitedFormat(readJson('play-library/som-mbs-nph-limited-format-v1.json'));
    expect(somMbsNph.id).toBe('som-mbs-nph');
    expect(somMbsNph.draft.rounds).toEqual(['nph-draft', 'mbs-draft', 'som-draft']);
    expect(somMbsNph.sealed.boosters).toEqual([
      'nph-draft',
      'nph-draft',
      'mbs-draft',
      'mbs-draft',
      'som-draft',
      'som-draft',
    ]);
    expect(somMbsNph.contentSha256).toBe(sha256(serializedPrintedLimitedFormatContent(somMbsNph)));

    const sourceCatalogs = [
      parsePrintedCardCatalog(readJson('nph/nph-printed-catalog-v1.json')),
      parsePrintedCardCatalog(readJson('mbs/mbs-printed-catalog-v1.json')),
      parsePrintedCardCatalog(readJson('som/som-printed-catalog-v1.json')),
    ];
    expect(somMbsNph.sources.map((source) => source.catalogSha256)).toEqual(
      sourceCatalogs.map((catalog) => catalog.contentSha256),
    );
    const validIds = new Set(
      sourceCatalogs.flatMap((catalog) => catalog.cards.map((card) => card.physicalId)),
    );
    for (const product of somMbsNph.products) {
      for (const sheet of product.collation.sheets) {
        expect(Object.keys(sheet.weights).every((id) => validIds.has(id))).toBe(true);
      }
    }

    const limitedManifest = MultiSetLimitedWave1Schema.parse(
      readJson('play-library/multi-set-limited-wave1-v1.json'),
    );
    expect(limitedManifest.formats.map((entry) => entry.id)).toEqual(['som-mbs-nph', 'akh-hou']);
    expect(limitedManifest.formats.every((entry) => entry.sheetsVerifiedAgainstTaw)).toBe(true);
    const somEntry = limitedManifest.formats.find((entry) => entry.id === 'som-mbs-nph')!;
    expect(somEntry.readiness.compiledPrintings).toBe(579);
    expect(somEntry.readiness.totalPrintings).toBe(579);
    expect(somEntry.readiness.compiled).toBe(true);
    expect(somEntry.readiness.playable).toBe(false);
  });

  it('pins Legacy Cube and The Pauper Cube with 3x15 draft structure and exact card counts', () => {
    const pauper = PauperCubeSnapshotSchema.parse(readJson('play-library/pauper-cube-v1.json'));
    expect(pauper.id).toBe('the-pauper-cube');
    expect(pauper.cardCount).toBe(450);
    expect(pauper.cards).toHaveLength(450);
    expect(pauper.packRules).toEqual({ seats: 8, rounds: 3, packSize: 15 });
    expect(pauper.nativeReport.total).toBe(450);

    const cubes = CubesWave1Schema.parse(readJson('play-library/cubes-wave1-v1.json'));
    expect(cubes.officialCubes[0]?.id).toBe('legacy-cube-2021-08');
    expect(cubes.officialCubes[0]?.cardCount).toBe(600);
    expect(cubes.officialCubes[0]?.packRules).toEqual({ seats: 8, rounds: 3, packSize: 15 });
    expect(cubes.communityCandidates.filter((candidate) => candidate.selected)).toHaveLength(1);
    expect(cubes.communityCandidates.find((candidate) => candidate.selected)?.id).toBe('the-pauper-cube');
  });

  it('defines two curated 100/100 Commander pods bound to exact scd and commander-precons deck IDs', () => {
    const podsDoc = CommanderPodsWave1Schema.parse(readJson('play-library/commander-pods-wave1-v1.json'));
    const scdFormat = parsePrintedConstructedFormat(readJson('scd/scd-constructed-format-v1.json'));
    const preconsFormat = parsePrintedConstructedFormat(
      readJson('commander-precons/commander-precons-constructed-format-v1.json'),
    );
    const scdDecks = new Map(scdFormat.decks.map((deck) => [deck.id, deck]));
    const preconDecks = new Map(preconsFormat.decks.map((deck) => [deck.id, deck]));

    for (const pod of podsDoc.pods) {
      expect(pod.verifiedModes).toEqual(['1v1']);
      expect(pod.pendingModes).toEqual(['pod-4p']);
      expect(pod.decks).toHaveLength(4);
      for (const entry of pod.decks) {
        const formatDeck =
          entry.repoFormatId === 'scd' ? scdDecks.get(entry.repoDeckId) : preconDecks.get(entry.repoDeckId);
        expect(formatDeck).toBeDefined();
        const total =
          formatDeck!.commanders.reduce((sum, card) => sum + card.count, 0) +
          formatDeck!.cards.reduce((sum, card) => sum + card.count, 0);
        expect(total).toBe(100);
        expect(formatDeck!.commanders.map((card) => card.name)).toEqual(entry.commanders);
      }
    }
  });

  it('tracks LTR, FIN, and Reality Fracture on the recent sets watchlist without detouring 2011–2017', () => {
    const watchlist = RecentSetsWatchlistSchema.parse(readJson('play-library/recent-sets-watchlist-v1.json'));
    expect(watchlist.sets.map((entry) => entry.id)).toEqual(['ltr', 'fin', 'reality-fracture']);
    expect(watchlist.sets.every((entry) => entry.status === 'tracked-unbundled')).toBe(true);
  });
});
