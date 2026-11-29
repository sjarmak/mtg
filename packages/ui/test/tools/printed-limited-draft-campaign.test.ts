import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { botEvidenceSha256 } from '@mtg/bot-evidence';
import { preparePrintedLimitedFormat, printedSourceFingerprint } from '@mtg/draft-export';
import type { DeckRef, ObservedBackend } from '@mtg/engine';
import type {
  ForgeObservedDecisionPolicy,
  ForgeObservedGameReport,
  ForgeObservedPolicyGameOptions,
} from '@mtg/forge-export';
import type { StageStrengthCampaignPlan } from '@mtg/metrics';
import { parsePrintedCardCatalog, type PrintedPlaySubject } from '@mtg/printed-card';
import {
  bindPrintedConstructionBackend,
  forgeGameplayFeatureIdentity,
  forgeGameplayPolicyIdentity,
  printedConstructionForgeRuntime,
  printedLimitedSubjectIdentity,
} from '../../tools/printed-limited-construction-campaign';
import {
  PRINTED_LIMITED_DRAFT_FEATURES,
  printedLimitedDraftPolicies,
  runPrintedLimitedDraftCampaign,
} from '../../tools/printed-limited-draft-campaign';
import {
  PrintedDraftRatingsSchema,
  printedDraftRatingsFingerprintInput,
  type PrintedDraftRatings,
} from '../../src/lab/printed-draft-ratings';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);
const runtime = { kind: 'native' as const, version: 'printed-draft/test', buildSha256: A };
const opponentPolicy = {
  policyId: 'forge-default@test',
  configSha256: B,
  modelSha256: null,
  dataSha256: null,
};
const opponent: DeckRef = { name: 'Frozen opponent', cards: [{ name: 'Mountain', count: 40 }] };
let subject: Awaited<ReturnType<typeof preparePrintedLimitedFormat>>;
let ratings: PrintedDraftRatings;

const gameplayPolicy: ForgeObservedDecisionPolicy = {
  identity: {
    policyId: 'fixed-gameplay',
    policyVersion: 1,
    observationAdapterId: 'forge-observation/v1',
    actionAdapterId: 'forge-actions/v1',
    configuration: { objective: 'strongest-play' },
    configSha256: botEvidenceSha256({ objective: 'strongest-play' }),
  },
  choose: () => ({ status: 'unsupported', family: 'test', reason: 'unused' }),
};

function admission(): PrintedPlaySubject {
  return {
    formatId: subject.format.id,
    formatSha256: subject.format.contentSha256,
    catalogs: Object.fromEntries(subject.format.sources.map((source) => [source.code, source.catalogSha256])),
    forgeVersion: 'test',
    forgeJarSha256: A,
    scriptArchiveSha256: B,
    resourcesSha256: C,
    bridgeSha256: A,
    adapterSha256: B,
    protocolVersion: 1,
  };
}

beforeAll(async () => {
  const read = (file: string): unknown => JSON.parse(readFileSync(`packages/data/data/isd/${file}`, 'utf8'));
  const catalog = parsePrintedCardCatalog(read('isd-printed-catalog-v1.json'));
  const full = await preparePrintedLimitedFormat(
    read('isd-limited-format-v1.json'),
    [catalog],
    async (text) => createHash('sha256').update(text).digest('hex'),
  );
  const openDraftPacks = full.openDraftPacks.bind(full);
  subject = {
    ...full,
    format: {
      ...full.format,
      draft: { ...full.format.draft, seats: 2, rounds: full.format.draft.rounds.slice(0, 2) },
    },
    openDraftPacks: (seed) =>
      openDraftPacks(seed).filter(
        (pack) => pack.round <= 2 && (pack.openedBy === 'seat-1' || pack.openedBy === 'seat-2'),
      ),
  };
  const catalogs = [
    {
      code: 'ISD',
      catalogSha256: catalog.contentSha256,
      cards: catalog.cards.map((card) => ({
        physicalId: card.physicalId,
        sourceFingerprint: printedSourceFingerprint(card),
        quality: card.correctedName === 'Bloodline Keeper' ? 5 : 2.5,
      })),
    },
  ];
  const source = { version: 'test', bridgeFingerprint: C };
  ratings = PrintedDraftRatingsSchema.parse({
    schemaVersion: 1,
    kind: 'printed-draft-ratings',
    source: {
      kind: 'forge-limited-rankings',
      ...source,
      fingerprint: createHash('sha256')
        .update(printedDraftRatingsFingerprintInput(source, catalogs))
        .digest('hex'),
    },
    catalogs,
  });
});

/**
 * The campaign below drafts full pods and scores ranked builds, so it states its own
 * budget rather than taking vitest's 5s default. Measured 2026-11-26 with the
 * file alone on an idle 4-vCPU orb: 4.6 to 5.0s, the same as at the 2026-11-21
 * main, so this is an orb's slower cores rather than a regression. 15s leaves
 * room for a loaded run, and a hang still fails.
 */
const CAMPAIGN_BUDGET_MS = 15_000;

it(
  'records every full-pod choice and scores a fixed ranked build from the rotated focal seat',
  { timeout: CAMPAIGN_BUDGET_MS },
  async () => {
    const backend: ObservedBackend = {
      id: 'forge-test',
      determinism: 'observed',
      capabilities: { undo: false, fork: false, perSeatProjection: false, engineSeats: true },
      supports: async () => [],
      open: async () => {
        throw new Error('injected game runner must not open the backend');
      },
    };
    const policies = printedLimitedDraftPolicies(ratings);
    const identity = printedLimitedSubjectIdentity(subject);
    const plan: StageStrengthCampaignPlan = {
      version: 'stage-strength-campaign-plan/v1',
      id: 'isd-draft-test',
      split: 'tuning',
      stage: 'draft',
      evidenceStage: 'draft',
      engine: 'forge',
      runtime,
      features: { baseline: PRINTED_LIMITED_DRAFT_FEATURES, candidate: PRINTED_LIMITED_DRAFT_FEATURES },
      subjects: [identity],
      primaryOutcome: 'candidate-downstream-game-score-minus-baseline',
      downstream: {
        runtime: printedConstructionForgeRuntime(admission()),
        features: forgeGameplayFeatureIdentity(gameplayPolicy),
        focalPolicy: forgeGameplayPolicyIdentity(gameplayPolicy),
        opponentPolicy,
        opponents: [{ id: 'frozen', artifactSha256: botEvidenceSha256(opponent) }],
      },
      smallestUsefulEffect: 0.1,
      regressionMargin: 0.05,
      maximumFailureRate: 0,
      minimumIndependentUnits: 2,
      stoppingRule: { kind: 'fixed-independent-units', count: 2 },
      powerPlan: {
        method: 'paired-normal-approximation',
        alpha: 0.05,
        targetPower: 0.8,
        anticipatedStandardDeviation: 0.05,
        requiredIndependentUnits: 2,
      },
      policies,
      segmentDimensions: [
        { id: 'format', values: ['isd'] },
        { id: 'focal-seat', values: ['seat-1', 'seat-2'] },
      ],
      schedule: [0, 1].map((index) => ({
        unitId: `pod-${String(index)}`,
        subjectId: 'isd',
        seed: `draft-${String(index)}`,
        evidenceSeed: `draft-${String(index)}`,
        outcomeSchedule: ([0, 1] as const).map((focalSeat) => ({
          gameId: `game-${String(index)}-${String(focalSeat)}`,
          seed: `game-${String(index)}`,
          focalSeat,
          opponentId: 'frozen',
        })),
        segments: { format: 'isd', 'focal-seat': `seat-${String(index + 1)}` },
      })),
    };
    const games: ForgeObservedPolicyGameOptions[] = [];
    const run = await runPrintedLimitedDraftCampaign(
      {
        plan,
        draftRuntime: runtime,
        gameplayPolicy,
        subjects: new Map([
          [
            'isd',
            {
              prepared: subject,
              catalogs: [
                {
                  code: 'ISD',
                  catalog: parsePrintedCardCatalog(
                    JSON.parse(readFileSync('packages/data/data/isd/isd-printed-catalog-v1.json', 'utf8')),
                  ),
                },
              ],
              ratings,
              backend: bindPrintedConstructionBackend(
                { admitted: true, subject: admission(), backend, refusedCardNames: [] },
                opponentPolicy,
              ),
            },
          ],
        ]),
        opponents: new Map([['frozen', opponent]]),
        maximumTurns: 50,
        maximumDecisions: 500,
      },
      async (options) => {
        games.push(options);
        const evidence = {
          schemaVersion: 1 as const,
          episode: {
            id: options.evidence.id,
            stage: 'gameplay' as const,
            seed: options.table.seed,
            runtime: { ...options.evidence.runtime, kind: 'forge' as const },
            subject: options.evidence.subject,
            features: forgeGameplayFeatureIdentity(options.policy),
            behavior: {
              ...forgeGameplayPolicyIdentity(options.policy),
              config: options.policy.identity.configuration,
            },
            lineage: options.evidence.lineage,
            splitGroup: options.evidence.splitGroup,
          },
          decisions: [],
          outcome: { status: 'completed' as const, value: { winner: options.candidateSeat } },
        };
        return {
          evidence,
          measurement: {
            candidateSeat: options.candidateSeat,
            completion: 'completed',
            elapsedMs: 1,
            decisions: 0,
            callbackCounts: {},
          },
        } satisfies ForgeObservedGameReport;
      },
    );
    expect(run.trials).toHaveLength(4);
    expect(run.trials.every((trial) => trial.episode.decisions.length === 56)).toBe(true);
    expect(run.trials.every((trial) => trial.outcomeEvidence.status === 'completed')).toBe(true);
    for (const unitId of ['pod-0', 'pod-1']) {
      const [baseline, candidate] = run.trials.filter((trial) => trial.unitId === unitId);
      expect(baseline).toBeDefined();
      expect(candidate).toBeDefined();
      const openedPacks = (trial: (typeof run.trials)[number]) =>
        trial.episode.decisions
          .filter((decision) => {
            const observation = decision.observation.value as { pickNumber?: unknown };
            return observation.pickNumber === 1;
          })
          .map((decision) => {
            const observation = decision.observation.value as {
              round: number;
              openedBy: string;
              pack: readonly { physicalId: string }[];
            };
            return {
              round: observation.round,
              openedBy: observation.openedBy,
              physicalIds: observation.pack.map((card) => card.physicalId),
            };
          });
      expect(openedPacks(baseline!)).toEqual(openedPacks(candidate!));
      const draftedPhysicalIds = (trial: (typeof run.trials)[number]) => {
        const outcome = trial.episode.outcome;
        if (outcome.status !== 'completed') throw new Error('test campaign draft did not complete');
        const value = outcome.value as {
          seats: readonly { picks: readonly { physicalId: string }[] }[];
        };
        return value.seats.flatMap((seat) => seat.picks.map((pick) => pick.physicalId)).sort();
      };
      expect(draftedPhysicalIds(baseline!)).toEqual(draftedPhysicalIds(candidate!));
    }
    expect(games).toHaveLength(8);
    expect(
      games.every(
        (game) =>
          game.table.seats[game.candidateSeat]!.deck.cards.reduce((sum, card) => sum + card.count, 0) === 40,
      ),
    ).toBe(true);
    for (let index = 0; index < games.length; index += 4) {
      const baseline = games.slice(index, index + 2);
      const candidate = games.slice(index + 2, index + 4);
      const fixedSchedule = (game: ForgeObservedPolicyGameOptions) => ({
        seed: game.table.seed,
        candidateSeat: game.candidateSeat,
        opponent: botEvidenceSha256(game.table.seats[game.candidateSeat === 0 ? 1 : 0]!.deck),
        policy: game.policy.identity,
        maximumTurns: game.table.maximumTurns,
        maximumDecisions: game.maximumDecisions,
      });
      expect(baseline.map(fixedSchedule)).toEqual(candidate.map(fixedSchedule));
    }
  },
);
