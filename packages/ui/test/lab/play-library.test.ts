import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import {
  assertLaunchableSnapshotDeck,
  canLaunchSnapshotDeck,
  cardBelongsToFormat,
  validateConstructedSnapshotDeck,
  validateNativeConstructedDeck,
  type HistoricalFormatLegalityPolicy,
} from '../../src/lab/native-constructed';
import {
  NATIVE_COMMANDER_FORMATS,
  PlayLibraryEntrySchema,
  adaptBattleBoxEntries,
  adaptCommanderEntries,
  adaptConstructedFormatEntries,
  adaptHistoricalCohortEntries,
  adaptLimitedFormatEntries,
  adaptMomirEntries,
  adaptQuickPlayLimitedEntries,
  assertLaunchableLibraryEntry,
  buildStarterPlayLibrary,
  canLaunchLibraryEntry,
  createPlayLibraryModeSupport,
  derivePlayLibraryReadiness,
  isOfficialProvenanceList,
  playLibraryHashTarget,
} from '../../src/lab/play-library';

describe('play-library contract', () => {
  it('keeps 4-stage readiness strictly distinct across compiled, qualified, bundled, and playableOnDevice', () => {
    const modeSupport = createPlayLibraryModeSupport({
      modes: ['1v1', 'bo1', 'bot'],
      verifiedModes: ['1v1', 'bo1', 'bot'],
    });

    const notCompiled = derivePlayLibraryReadiness({
      compiled: false,
      qualified: false,
      bundled: false,
      modeSupport,
    });
    expect(notCompiled).toEqual({
      compiled: false,
      qualified: false,
      bundled: false,
      playableOnDevice: false,
      blockingReason: {
        code: 'not-compiled',
        message: 'Collection contains cards that do not compile natively yet.',
      },
    });

    const compiledNotQualified = derivePlayLibraryReadiness({
      compiled: true,
      qualified: false,
      bundled: false,
      modeSupport,
    });
    expect(compiledNotQualified.compiled).toBe(true);
    expect(compiledNotQualified.qualified).toBe(false);
    expect(compiledNotQualified.bundled).toBe(false);
    expect(compiledNotQualified.playableOnDevice).toBe(false);
    expect(compiledNotQualified.blockingReason?.code).toBe('unqualified');

    const qualifiedNotBundled = derivePlayLibraryReadiness({
      compiled: true,
      qualified: true,
      bundled: false,
      modeSupport,
    });
    expect(qualifiedNotBundled.compiled).toBe(true);
    expect(qualifiedNotBundled.qualified).toBe(true);
    expect(qualifiedNotBundled.bundled).toBe(false);
    expect(qualifiedNotBundled.playableOnDevice).toBe(false);
    expect(qualifiedNotBundled.blockingReason?.code).toBe('not-bundled');

    const bundledUnplayableRoute = derivePlayLibraryReadiness({
      compiled: true,
      qualified: true,
      bundled: true,
      routeSupportedOnDevice: false,
      modeSupport,
    });
    expect(bundledUnplayableRoute.compiled).toBe(true);
    expect(bundledUnplayableRoute.qualified).toBe(true);
    expect(bundledUnplayableRoute.bundled).toBe(true);
    expect(bundledUnplayableRoute.playableOnDevice).toBe(false);
    expect(bundledUnplayableRoute.blockingReason?.code).toBe('unplayable-route');

    const ready = derivePlayLibraryReadiness({
      compiled: true,
      qualified: true,
      bundled: true,
      modeSupport,
    });
    expect(ready).toEqual({
      compiled: true,
      qualified: true,
      bundled: true,
      playableOnDevice: true,
      blockingReason: null,
    });
  });

  it('distinguishes official provenance lists from modified variants', () => {
    const official = {
      sourceUrl: 'https://example.invalid/events/pt-2013',
      eventDate: '2013-02-15',
      establishes: ['list', 'results'] as const,
    };
    const modified = {
      ...official,
      variantOf: 'pt-2013:esper-control',
      rulesNotes: 'Modified 2-slot sideboard adjustment.',
    };
    expect(isOfficialProvenanceList(official)).toBe(true);
    expect(isOfficialProvenanceList(modified)).toBe(false);
  });

  it('gates pod-4p and bo3 modes unless explicitly verified and refuses unlaunchable entries', () => {
    const commanderEntry = adaptCommanderEntries({
      qualifiedFormats: new Set(['scd']),
      bundledFormats: new Set(['scd']),
    }).find((entry) => entry.collectionId === 'native-commander:scd');

    expect(commanderEntry).toBeDefined();
    expect(canLaunchLibraryEntry(commanderEntry!, '1v1')).toBe(true);
    expect(canLaunchLibraryEntry(commanderEntry!, 'bot')).toBe(true);
    expect(canLaunchLibraryEntry(commanderEntry!, 'pod-4p')).toBe(false);
    expect(() => assertLaunchableLibraryEntry(commanderEntry!, 'pod-4p')).toThrow(/unverified-pod-4p/);

    const constructedEntry = adaptConstructedFormatEntries({
      formats: { rtr: { decks: ['azorius-detain', 'rakdos-unleash'] } },
      bundledFormats: new Set(['rtr']),
    })[0]!;
    expect(canLaunchLibraryEntry(constructedEntry, 'bo1')).toBe(true);
    expect(canLaunchLibraryEntry(constructedEntry, 'bo3')).toBe(false);
    expect(() => assertLaunchableLibraryEntry(constructedEntry, 'bo3')).toThrow(/unverified-bo3/);

    const unbundled = {
      ...constructedEntry,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled: false,
        modeSupport: constructedEntry.modeSupport,
      }),
    };
    expect(canLaunchLibraryEntry(unbundled)).toBe(false);
    expect(() => assertLaunchableLibraryEntry(unbundled)).toThrow(/not-bundled/);

    const missingInputs = {
      ...constructedEntry,
      target: { route: 'battle-box' as const, inputIds: {} },
    };
    expect(canLaunchLibraryEntry(missingInputs)).toBe(false);
    expect(() => assertLaunchableLibraryEntry(missingInputs)).toThrow(/missing-input/);

    const unplayableRoute = {
      ...constructedEntry,
      target: {
        route: 'unknown-route' as unknown as 'constructed',
        inputIds: { formatId: 'rtr' },
      },
    };
    expect(canLaunchLibraryEntry(unplayableRoute)).toBe(false);
    expect(() => assertLaunchableLibraryEntry(unplayableRoute)).toThrow(/unplayable-route/);
  });

  it('adapts starter native inventory across all six Play routes and maps hash targets', () => {
    const library = buildStarterPlayLibrary({
      constructed: {
        formats: {
          m14: { decks: ['blue-black-control', 'white-blue-flyers'] },
        },
        bundledFormats: new Set(['m14']),
      },
      limited: {
        pins: {
          version: 1,
          formats: {
            dom: { modes: ['draft', 'sealed'] },
          },
        },
        bundledFormats: new Set(['dom']),
      },
      commander: {
        formats: NATIVE_COMMANDER_FORMATS,
        qualifiedFormats: new Set(['scd']),
        bundledFormats: new Set(['scd']),
      },
      battleBox: {},
      momir: { hasJhoira: true, hasStonehewer: true },
      quickPlay: { tableStem: 'dom', chaosPacks: ['dom', 'avr', 'ktk'] },
    });

    const routes = new Set(library.map((entry) => entry.target.route));
    expect(routes).toEqual(new Set(['constructed', 'draft', 'sealed', 'commander', 'momir', 'battle-box']));

    for (const entry of library) {
      expect(() => PlayLibraryEntrySchema.parse(entry)).not.toThrow();
    }

    const battleBox = adaptBattleBoxEntries()[0]!;
    expect(canLaunchLibraryEntry(battleBox)).toBe(true);
    expect(playLibraryHashTarget(battleBox.target)).toEqual({
      mode: 'play',
      sub: 'battle-box',
      params: { source: 'taproom-battle-box' },
    });

    const momirEntries = adaptMomirEntries({ hasJhoira: true, hasStonehewer: false });
    expect(canLaunchLibraryEntry(momirEntries.find((e) => e.collectionId === 'momir:mojho')!)).toBe(true);
    expect(canLaunchLibraryEntry(momirEntries.find((e) => e.collectionId === 'momir:mojhosto')!)).toBe(false);

    const quickPlay = adaptQuickPlayLimitedEntries({ tableStem: 'dom', chaosPacks: ['dom', 'avr', 'ktk'] });
    expect(quickPlay.map((e) => e.target.inputIds.mode)).toEqual(['chaos', 'supreme', 'pack-wars']);
    expect(playLibraryHashTarget(quickPlay[0]!.target)).toEqual({
      mode: 'play',
      sub: 'draft',
      params: { mode: 'chaos', packs: 'dom,avr,ktk' },
    });

    const limitedEntries = adaptLimitedFormatEntries({
      pins: { version: 1, formats: { avr: { modes: ['draft', 'sealed'] } } },
    });
    expect(limitedEntries.map((e) => e.collectionId)).toEqual([
      'native-limited:avr:draft',
      'native-limited:avr:sealed',
    ]);
  });

  it('adapts documented historical Standard and Modern cohorts while gating incomplete archives', () => {
    const entries = adaptHistoricalCohortEntries({
      cohorts: [
        {
          id: 'pt-ktk-2014',
          format: 'standard',
          name: 'Pro Tour Khans of Tarkir 2014 Top 8',
          eraLabel: 'THS–KTK Standard (2014)',
          sets: ['THS', 'BNG', 'JOU', 'M15', 'KTK'],
          banlistNotes: 'THS–KTK Standard.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=8346&f=ST',
          eventDate: '2014-10-12',
          totalDecks: 2,
          completeMainDecks: 2,
          completeFullDecks: 2,
          topMissingCards: [],
          decks: [
            {
              id: 'pt-ktk-2014-a',
              name: 'PT KTK #1',
              archetype: 'Midrange',
              player: 'Pilot A',
              placement: '1',
              eventId: 'pt-ktk-2014',
              eventDate: '2014-10-12',
              sourceUrl: 'https://www.mtgtop8.com/event?e=8346&d=1&f=ST',
              colors: ['W', 'B', 'G'],
              mainboard: [{ name: 'Plains', count: 60 }],
              sideboard: [{ name: 'Swamp', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: Array<string>(60).fill('his-1'),
              sideboardCardIds: Array<string>(15).fill('his-2'),
            },
            {
              id: 'pt-ktk-2014-b',
              name: 'PT KTK #2',
              archetype: 'Tempo',
              player: 'Pilot B',
              placement: '2',
              eventId: 'pt-ktk-2014',
              eventDate: '2014-10-12',
              sourceUrl: 'https://www.mtgtop8.com/event?e=8346&d=2&f=ST',
              colors: ['U', 'R', 'W'],
              mainboard: [{ name: 'Island', count: 60 }],
              sideboard: [{ name: 'Mountain', count: 15 }],
              compiledMain: 60,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: true,
              completeFull: true,
              missingCards: [],
              cardIds: Array<string>(60).fill('his-3'),
              sideboardCardIds: Array<string>(15).fill('his-4'),
            },
          ],
        },
        {
          id: 'pt-frf-2015-modern',
          format: 'modern',
          name: 'Pro Tour Fate Reforged 2015 Top 8 (Modern)',
          eraLabel: 'Modern 2012–2016',
          sets: ['RTR', 'KTK'],
          banlistNotes: 'February 2015 Modern.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=9064&f=MO',
          eventDate: '2015-02-08',
          totalDecks: 1,
          completeMainDecks: 0,
          completeFullDecks: 0,
          topMissingCards: [
            {
              name: 'test-missing-card',
              decksBlocked: 1,
              totalCopies: 4,
              reason: 'absent-from-catalog',
              blockers: ['absent-from-catalog'],
            },
          ],
          decks: [
            {
              id: 'pt-frf-2015-a',
              name: 'PT FRF #1',
              archetype: 'Combo',
              player: 'Pilot C',
              placement: '1',
              eventId: 'pt-frf-2015',
              eventDate: '2015-02-08',
              sourceUrl: 'https://www.mtgtop8.com/event?e=9064&d=1&f=MO',
              colors: ['U', 'R'],
              mainboard: [
                { name: 'Island', count: 56 },
                { name: 'test-missing-card', count: 4 },
              ],
              sideboard: [{ name: 'Mountain', count: 15 }],
              compiledMain: 56,
              totalMain: 60,
              compiledSideboard: 15,
              totalSideboard: 15,
              completeMain: false,
              completeFull: false,
              missingCards: [
                {
                  name: 'test-missing-card',
                  count: 4,
                  zone: 'mainboard',
                  reason: 'absent-from-catalog',
                  blockers: ['absent-from-catalog'],
                },
              ],
              cardIds: [],
              sideboardCardIds: [],
            },
          ],
        },
      ],
    });

    expect(entries).toHaveLength(2);
    const [standardEntry, modernEntry] = entries;
    expect(canLaunchLibraryEntry(standardEntry!, 'bo1')).toBe(true);
    expect(canLaunchLibraryEntry(standardEntry!, 'bo3')).toBe(false);
    expect(playLibraryHashTarget(standardEntry!.target)).toEqual({
      mode: 'play',
      sub: 'constructed',
      params: {
        source: 'historical:pt-ktk-2014',
        deck: 'pt-ktk-2014-a',
        against: 'pt-ktk-2014-b',
      },
    });
    expect(canLaunchLibraryEntry(modernEntry!)).toBe(false);
    expect(() => assertLaunchableLibraryEntry(modernEntry!)).toThrow(/not-compiled/);
  });
});

describe('historical constructed snapshot legality policy', () => {
  const basePlains = BASIC_LANDS[0]!;
  const baseCreature = EXAMPLE_CARDS.find((card) => card.kind === 'creature')!;
  const baseInstant = EXAMPLE_CARDS.find((card) => card.kind === 'instant' || card.kind === 'sorcery')!;

  const makeCard = (
    id: string,
    name: string,
    setCode: string,
    collectorNumber: number,
    extra?: Partial<typeof baseCreature>,
  ) => ({
    ...baseCreature,
    ...extra,
    id,
    name,
    set: { code: setCode, collectorNumber },
  });

  const isdPlains = { ...basePlains, id: 'isd-250', set: { code: 'ISD', collectorNumber: 250 } };
  const rtrPlains = { ...basePlains, id: 'rtr-250', set: { code: 'RTR', collectorNumber: 250 } };
  const m11Plains = { ...basePlains, id: 'm11-230', set: { code: 'M11', collectorNumber: 230 } };

  const isdSoldier = makeCard('isd-10', 'test-vanguard-alpha', 'ISD', 10);
  const dkaSpirit = makeCard('dka-11', 'test-spirit-beta', 'DKA', 11);
  const rtrKnight = makeCard('rtr-12', 'test-knight-gamma', 'RTR', 12);
  const m13Bolt = {
    ...baseInstant,
    id: 'm13-140',
    name: 'test-strike-delta',
    set: { code: 'M13', collectorNumber: 140 },
  };
  const m11ReprintBolt = {
    ...baseInstant,
    id: 'm11-140',
    name: 'test-strike-delta',
    set: { code: 'M11', collectorNumber: 140 },
  };
  const bannedCard = makeCard('rtr-99', 'test-banned-omega', 'RTR', 99);
  const outOfBlockCard = makeCard('ktk-50', 'test-outsider-zeta', 'KTK', 50);
  const relentlessCard = makeCard('m13-88', 'test-swarmer-eta', 'M13', 88, {
    deckConstruction: { kind: 'anyNumberOfThisCard' },
  });

  const cardMap = new Map(
    [
      isdPlains,
      rtrPlains,
      m11Plains,
      isdSoldier,
      dkaSpirit,
      rtrKnight,
      m13Bolt,
      m11ReprintBolt,
      bannedCard,
      outOfBlockCard,
      relentlessCard,
    ].map((card) => [card.id, card]),
  );

  const isdRtrPolicy: HistoricalFormatLegalityPolicy = {
    formatId: 'isd-rtr-2013',
    name: 'Innistrad-Return to Ravnica Standard',
    snapshotDate: '2013-02-15',
    allowedSets: ['ISD', 'DKA', 'AVR', 'M13', 'RTR', 'GTC', 'DGM'],
    bannedCardNames: ['TEST-BANNED-OMEGA'],
    reprintEquivalence: true,
  };

  it('preserves existing single-set and dual-set cardBelongsToFormat and validateNativeConstructedDeck behavior', () => {
    expect(cardBelongsToFormat(isdPlains, 'isd')).toBe(true);
    expect(cardBelongsToFormat(rtrPlains, 'isd-rtr')).toBe(true);
    expect(cardBelongsToFormat(dkaSpirit, 'isd-rtr')).toBe(false);

    const legacyResult = validateNativeConstructedDeck(cardMap, 'isd-rtr', {
      schemaVersion: 1,
      formatId: 'isd-rtr',
      name: 'legacy-dual-set',
      slots: [
        { cardId: 'isd-250', count: 30 },
        { cardId: 'dka-11', count: 30 },
      ],
    });
    expect(legacyResult.ok).toBe(false);
  });

  it('accepts a historically legal 60+15 multi-set deck and enforces Bo1 vs Bo3 readiness', () => {
    const verdict = validateConstructedSnapshotDeck(cardMap, isdRtrPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'snapshot-deck-1',
      slots: [
        { cardId: 'isd-250', count: 24 },
        { cardId: 'isd-10', count: 4 },
        { cardId: 'dka-11', count: 4 },
        { cardId: 'rtr-12', count: 4 },
        { cardId: 'm13-140', count: 2 },
        { cardId: 'm13-88', count: 22 },
      ],
      sideboard: [
        { cardId: 'm11-140', count: 2 },
        { cardId: 'rtr-250', count: 13 },
      ],
    });

    expect(verdict.ok).toBe(true);
    expect(verdict.mainboardCount).toBe(60);
    expect(verdict.sideboardCount).toBe(15);
    expect(canLaunchSnapshotDeck(verdict, 'bo1')).toBe(true);
    expect(canLaunchSnapshotDeck(verdict, 'bo3')).toBe(false);
    expect(() => assertLaunchableSnapshotDeck(verdict, 'bo1')).not.toThrow();
    expect(() => assertLaunchableSnapshotDeck(verdict, 'bo3')).toThrow(/unverified-bo3/);

    const verifiedPolicy: HistoricalFormatLegalityPolicy = { ...isdRtrPolicy, bo3Verified: true };
    const bo3Ready = validateConstructedSnapshotDeck(cardMap, verifiedPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'snapshot-deck-bo3',
      slots: [{ cardId: 'isd-250', count: 60 }],
      sideboard: [{ cardId: 'rtr-250', count: 15 }],
    });
    expect(canLaunchSnapshotDeck(bo3Ready, 'bo3')).toBe(true);
  });

  it('rejects banned cards case-insensitively and enforces reprint equivalence policy', () => {
    const withBanned = validateConstructedSnapshotDeck(cardMap, isdRtrPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'banned-deck',
      slots: [
        { cardId: 'isd-250', count: 59 },
        { cardId: 'rtr-99', count: 1 },
      ],
    });
    expect(withBanned.ok).toBe(false);
    if (!withBanned.ok) {
      expect(withBanned.findings).toContainEqual({ code: 'banned-card', detail: 'test-banned-omega' });
    }

    const strictPolicy: HistoricalFormatLegalityPolicy = {
      ...isdRtrPolicy,
      reprintEquivalence: false,
    };
    const strictReprintRejected = validateConstructedSnapshotDeck(cardMap, strictPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'strict-printing-deck',
      slots: [
        { cardId: 'isd-250', count: 56 },
        { cardId: 'm11-140', count: 4 },
      ],
    });
    expect(strictReprintRejected.ok).toBe(false);
    if (!strictReprintRejected.ok) {
      expect(strictReprintRejected.findings).toContainEqual({ code: 'unsupported-card', detail: 'm11-140' });
    }

    const outsiderRejected = validateConstructedSnapshotDeck(cardMap, isdRtrPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'outsider-deck',
      slots: [
        { cardId: 'isd-250', count: 59 },
        { cardId: 'ktk-50', count: 1 },
      ],
    });
    expect(outsiderRejected.ok).toBe(false);
    if (!outsiderRejected.ok) {
      expect(outsiderRejected.findings).toContainEqual({ code: 'unsupported-card', detail: 'ktk-50' });
    }
  });

  it('enforces combined 60+15 copy limits across mainboard, sideboard, and reprints while keeping basic/relentless exceptions', () => {
    const overCopyLimit = validateConstructedSnapshotDeck(cardMap, isdRtrPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'five-of-reprint',
      slots: [
        { cardId: 'isd-250', count: 57 },
        { cardId: 'm13-140', count: 3 },
      ],
      sideboard: [{ cardId: 'm11-140', count: 2 }],
    });
    expect(overCopyLimit.ok).toBe(false);
    if (!overCopyLimit.ok) {
      expect(overCopyLimit.findings).toContainEqual({ code: 'copy-limit', detail: 'test-strike-delta' });
    }

    const oversizedSideboard = validateConstructedSnapshotDeck(cardMap, isdRtrPolicy, {
      schemaVersion: 1,
      formatId: 'isd-rtr-2013',
      name: 'big-sideboard',
      slots: [{ cardId: 'isd-250', count: 60 }],
      sideboard: [{ cardId: 'm11-230', count: 16 }],
    });
    expect(oversizedSideboard.ok).toBe(false);
    if (!oversizedSideboard.ok) {
      expect(oversizedSideboard.findings).toContainEqual({ code: 'sideboard-size', detail: '16' });
    }
  });
});
