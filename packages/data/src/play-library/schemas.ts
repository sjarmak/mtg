/**
 * Provenance-pinned Wave 1 Play Library collection schemas.
 *
 * Keeps compiled, qualified, bundled, and playable status strictly distinct
 * and forbids synthetic card substitution in official lists and cubes.
 */
import { z } from 'zod';

const NonemptyString = z.string().trim().min(1);
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/u);

export const ProvenanceClaimSchema = z.enum(['list', 'rules', 'collation', 'results']);
export type ProvenanceClaim = z.infer<typeof ProvenanceClaimSchema>;

export const PlayLibraryProvenanceSchema = z.strictObject({
  sourceUrl: z.url(),
  eventDate: IsoDate,
  establishes: z.array(ProvenanceClaimSchema).min(1),
  retrievedAt: z.iso.datetime(),
  notes: NonemptyString.optional(),
});
export type PlayLibraryProvenance = z.infer<typeof PlayLibraryProvenanceSchema>;

export const ConstructedCardSlotSchema = z.strictObject({
  name: NonemptyString,
  count: z.number().int().positive(),
});
export type ConstructedCardSlot = z.infer<typeof ConstructedCardSlotSchema>;

export const MissingCardReportSchema = z.strictObject({
  name: NonemptyString,
  count: z.number().int().positive(),
  zone: z.enum(['mainboard', 'sideboard']),
  reason: z.enum(['uncompiled', 'absent-from-catalog']),
  blockers: z.array(NonemptyString).readonly(),
});

export const HistoricalStandardDeckSchema = z
  .strictObject({
    id: NonemptyString,
    name: NonemptyString,
    archetype: NonemptyString,
    player: NonemptyString,
    placement: NonemptyString,
    eventId: NonemptyString,
    sourceUrl: z.url(),
    eventDate: IsoDate,
    establishes: z.array(ProvenanceClaimSchema).min(1),
    expectedMainCount: z.number().int().positive(),
    expectedSideboardCount: z.number().int().nonnegative(),
    mainboard: z.array(ConstructedCardSlotSchema).min(1),
    sideboard: z.array(ConstructedCardSlotSchema),
    nativeStatus: z.strictObject({
      compiledMain: z.number().int().nonnegative(),
      totalMain: z.number().int().positive(),
      compiledSideboard: z.number().int().nonnegative(),
      totalSideboard: z.number().int().nonnegative(),
      completeMain: z.boolean(),
      completeFull: z.boolean(),
      missingCards: z.array(MissingCardReportSchema),
    }),
  })
  .superRefine((deck, ctx) => {
    const mainSum = deck.mainboard.reduce((sum, slot) => sum + slot.count, 0);
    const sbSum = deck.sideboard.reduce((sum, slot) => sum + slot.count, 0);
    if (mainSum !== deck.expectedMainCount || mainSum !== deck.nativeStatus.totalMain) {
      ctx.addIssue({
        code: 'custom',
        message: `Deck ${deck.id} mainboard count ${String(mainSum)} != expected ${String(deck.expectedMainCount)}`,
      });
    }
    if (sbSum !== deck.expectedSideboardCount || sbSum !== deck.nativeStatus.totalSideboard) {
      ctx.addIssue({
        code: 'custom',
        message: `Deck ${deck.id} sideboard count ${String(sbSum)} != expected ${String(deck.expectedSideboardCount)}`,
      });
    }
  });

export const HistoricalStandardCohortSchema = z.strictObject({
  id: NonemptyString,
  name: NonemptyString,
  eraLabel: NonemptyString,
  priorityTier: z.enum(['primary-2011-2017', 'modern-benchmark']),
  sets: z.array(NonemptyString).min(1),
  banlistNotes: NonemptyString,
  provenance: z.array(PlayLibraryProvenanceSchema).min(1),
  summary: z.strictObject({
    totalDecks: z.number().int().positive(),
    completeMainDecks: z.number().int().nonnegative(),
    completeFullDecks: z.number().int().nonnegative(),
    complete60Plus15Decks: z.number().int().nonnegative(),
    highestCompleteMatchupQualified: z.boolean(),
    topMissingCards: z.array(
      z.strictObject({
        name: NonemptyString,
        decksBlocked: z.number().int().positive(),
        totalCopies: z.number().int().positive(),
        reason: z.enum(['uncompiled', 'absent-from-catalog']),
        blockers: z.array(NonemptyString),
      }),
    ),
  }),
  decks: z.array(HistoricalStandardDeckSchema).min(1),
});

export const HistoricalStandardWave1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-historical-standard'),
  generatedAt: z.iso.datetime(),
  highestQualifiedCohortId: NonemptyString,
  cohorts: z.array(HistoricalStandardCohortSchema).min(1),
});
export type HistoricalStandardWave1 = z.infer<typeof HistoricalStandardWave1Schema>;

export const HistoricalModernWave1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-historical-modern'),
  generatedAt: z.iso.datetime(),
  highestQualifiedCohortId: NonemptyString.nullable(),
  cohorts: z.array(HistoricalStandardCohortSchema).min(1),
});
export type HistoricalModernWave1 = z.infer<typeof HistoricalModernWave1Schema>;

export const MultiSetLimitedEntrySchema = z.strictObject({
  id: NonemptyString,
  name: NonemptyString,
  formatFile: NonemptyString,
  sets: z.array(NonemptyString).min(2),
  draftOrder: z.array(NonemptyString).length(3),
  sealedBoosters: z.array(NonemptyString).length(6),
  provenance: z.array(PlayLibraryProvenanceSchema).min(1),
  sheetsVerifiedAgainstTaw: z.boolean(),
  collationSummary: z.array(
    z.strictObject({
      productId: NonemptyString,
      boosterWeights: z.array(z.number().int().positive()).min(1),
      sheets: z.array(
        z.strictObject({
          name: NonemptyString,
          cardCount: z.number().int().positive(),
          totalWeight: z.number().int().positive(),
          foil: z.boolean(),
          balanceColors: z.boolean(),
        }),
      ),
    }),
  ),
  readiness: z.strictObject({
    compiled: z.boolean(),
    qualified: z.boolean(),
    bundled: z.boolean(),
    playable: z.boolean(),
    compiledPrintings: z.number().int().nonnegative(),
    totalPrintings: z.number().int().positive(),
    missingCards: z.array(
      z.strictObject({
        productId: NonemptyString,
        setCode: NonemptyString,
        name: NonemptyString,
        blockers: z.array(NonemptyString),
      }),
    ),
    notes: NonemptyString,
  }),
});

export const MultiSetLimitedWave1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-multi-set-limited'),
  generatedAt: z.iso.datetime(),
  formats: z.array(MultiSetLimitedEntrySchema).min(2),
});
export type MultiSetLimitedWave1 = z.infer<typeof MultiSetLimitedWave1Schema>;

export const PauperCubeSnapshotSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    kind: z.literal('play-library-community-cube-snapshot'),
    id: NonemptyString,
    name: NonemptyString,
    creator: NonemptyString,
    cubeCobraId: NonemptyString,
    shortId: NonemptyString,
    sourceUrl: z.url(),
    revisionTimestampMs: z.number().int().positive(),
    revisionDate: IsoDate,
    retrievedAt: z.iso.datetime(),
    establishes: z.array(ProvenanceClaimSchema).min(1),
    listSha256: Sha256,
    cardCount: z.number().int().positive(),
    packRules: z.strictObject({
      seats: z.literal(8),
      rounds: z.literal(3),
      packSize: z.literal(15),
    }),
    cards: z.array(NonemptyString).min(360),
    nativeReport: z.strictObject({
      compiled: z.number().int().nonnegative(),
      uncompiledInCatalog: z.number().int().nonnegative(),
      absentFromCatalog: z.number().int().nonnegative(),
      total: z.number().int().positive(),
      topBlockers: z.array(
        z.strictObject({
          blocker: NonemptyString,
          count: z.number().int().positive(),
        }),
      ),
    }),
  })
  .superRefine((cube, ctx) => {
    if (cube.cards.length !== cube.cardCount) {
      ctx.addIssue({
        code: 'custom',
        message: `Cube ${cube.id} cards.length ${String(cube.cards.length)} != cardCount ${String(cube.cardCount)}`,
      });
    }
    if (
      cube.nativeReport.compiled +
        cube.nativeReport.uncompiledInCatalog +
        cube.nativeReport.absentFromCatalog !==
      cube.nativeReport.total
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Cube ${cube.id} nativeReport breakdown does not sum to total`,
      });
    }
  });
export type PauperCubeSnapshot = z.infer<typeof PauperCubeSnapshotSchema>;

export const CubesWave1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-cubes'),
  generatedAt: z.iso.datetime(),
  officialCubes: z.array(
    z.strictObject({
      id: NonemptyString,
      name: NonemptyString,
      provenanceFile: NonemptyString,
      catalogFile: NonemptyString,
      sourceUrl: z.url(),
      lastUpdatedOn: IsoDate,
      establishes: z.array(ProvenanceClaimSchema).min(1),
      cardCount: z.number().int().positive(),
      packRules: z.strictObject({
        seats: z.number().int().positive(),
        rounds: z.number().int().positive(),
        packSize: z.number().int().positive(),
      }),
      nativeCompiled: z.number().int().nonnegative(),
      nativeTotal: z.number().int().positive(),
      readiness: z.strictObject({
        compiled: z.boolean(),
        qualified: z.boolean(),
        bundled: z.boolean(),
        playable: z.boolean(),
        notes: NonemptyString,
      }),
    }),
  ),
  communityCandidates: z.array(
    z.strictObject({
      id: NonemptyString,
      name: NonemptyString,
      creator: NonemptyString,
      sourceUrl: z.url(),
      revisionDate: IsoDate,
      cardCount: z.number().int().positive(),
      likes: z.number().int().nonnegative(),
      numDecks: z.number().int().nonnegative(),
      nativeCompiled: z.number().int().nonnegative(),
      nativeCoveragePct: z.number().min(0).max(100),
      selected: z.boolean(),
      snapshotFile: NonemptyString.optional(),
    }),
  ),
});
export type CubesWave1 = z.infer<typeof CubesWave1Schema>;

export const CommanderPodDeckSchema = z.strictObject({
  mtgjsonDeckId: NonemptyString,
  mtgjsonSetCode: NonemptyString,
  repoFormatId: z.enum(['scd', 'commander-precons']),
  repoDeckId: NonemptyString,
  name: NonemptyString,
  commanders: z.array(NonemptyString).min(1),
  colors: z.array(z.enum(['W', 'U', 'B', 'R', 'G'])).min(1),
  pace: NonemptyString,
  interaction: NonemptyString,
  gamePlan: NonemptyString,
  compiledCount: z.literal(100),
  totalCount: z.literal(100),
});

export const CommanderPodSchema = z.strictObject({
  id: NonemptyString,
  name: NonemptyString,
  description: NonemptyString,
  verifiedModes: z.array(z.literal('1v1')).min(1),
  pendingModes: z.array(z.literal('pod-4p')).min(1),
  provenance: z.array(PlayLibraryProvenanceSchema).min(1),
  decks: z.array(CommanderPodDeckSchema).length(4),
});

export const CommanderPodsWave1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-commander-pods'),
  generatedAt: z.iso.datetime(),
  pods: z.array(CommanderPodSchema).length(2),
});
export type CommanderPodsWave1 = z.infer<typeof CommanderPodsWave1Schema>;

export const RecentSetWatchlistEntrySchema = z.strictObject({
  id: NonemptyString,
  setCode: NonemptyString.nullable(),
  name: NonemptyString,
  releaseDate: IsoDate,
  status: z.literal('tracked-unbundled'),
  paretoPriority: z.literal('watchlist-only-do-not-detour-2011-2017'),
  provenance: PlayLibraryProvenanceSchema,
});

export const RecentSetsWatchlistSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('play-library-recent-sets-watchlist'),
  generatedAt: z.iso.datetime(),
  sets: z.array(RecentSetWatchlistEntrySchema).min(3),
});
export type RecentSetsWatchlist = z.infer<typeof RecentSetsWatchlistSchema>;
