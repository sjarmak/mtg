/** Frozen holdout designs for printed Limited full-pod draft promotion decisions. */
import { botEvidenceSha256 } from '@mtg/bot-evidence';
import type { DeckRef } from '@mtg/engine';
import type { StageStrengthCampaignPlan } from '@mtg/metrics';
import type { PrintedLimitedComparison } from './printed-limited-construction-campaign';
import { PRINTED_LIMITED_DRAFT_FEATURES } from './printed-limited-draft-campaign';

export const ISD_DRAFT_HOLDOUT_ID = 'isd-limited-draft-holdout-v11';

/**
 * Every preregistered holdout, by format and comparison. Each draws its own
 * seeds from its id, so a new entry is a fresh holdout; a spent one is never
 * renamed. The AKH/HOU entries measure the authored judgments (#21).
 */
export const PRINTED_DRAFT_HOLDOUT_IDS: Readonly<
  Record<string, Partial<Record<PrintedLimitedComparison, string>>>
> = {
  isd: { 'structural-vs-ranked': ISD_DRAFT_HOLDOUT_ID },
  'akh-hou': {
    'legacy-vs-authored': 'akh-hou-limited-draft-legacy-authored-holdout-v1',
    'ranked-vs-authored': 'akh-hou-limited-draft-ranked-authored-holdout-v1',
  },
};

export function printedDraftHoldoutId(formatId: string, comparison: PrintedLimitedComparison): string {
  const id = PRINTED_DRAFT_HOLDOUT_IDS[formatId]?.[comparison];
  if (id === undefined) throw new Error(`No draft holdout is preregistered for ${formatId} ${comparison}`);
  return id;
}
const INDEPENDENT_PODS = 88;
const POWER_PLAN_REQUIRED_PODS = 50;

export interface PrintedLimitedDraftHoldoutPlanInputs {
  readonly subject: StageStrengthCampaignPlan['subjects'][number];
  readonly draftRuntime: StageStrengthCampaignPlan['runtime'];
  readonly draftPolicies: StageStrengthCampaignPlan['policies'];
  readonly gameplayRuntime: StageStrengthCampaignPlan['downstream']['runtime'];
  readonly gameplayFeatures: StageStrengthCampaignPlan['features']['baseline'];
  readonly gameplayPolicy: StageStrengthCampaignPlan['policies']['baseline'];
  readonly opponentPolicy: StageStrengthCampaignPlan['policies']['baseline'];
  readonly opponents: ReadonlyMap<string, DeckRef>;
  /** Defaults to `structural-vs-ranked`; must match how `draftPolicies` was built. */
  readonly comparison?: PrintedLimitedComparison;
}

export function buildPrintedLimitedDraftHoldoutPlan(
  inputs: PrintedLimitedDraftHoldoutPlanInputs,
): StageStrengthCampaignPlan {
  const opponents = [...inputs.opponents].map(([id, deck]) => ({
    id,
    artifactSha256: botEvidenceSha256(deck),
  }));
  const formatId = inputs.subject.id;
  const id = printedDraftHoldoutId(formatId, inputs.comparison ?? 'structural-vs-ranked');
  if (inputs.draftRuntime.kind !== 'native')
    throw new Error('A draft holdout requires a native draft runtime');
  if (opponents.length !== 2) throw new Error('A draft holdout requires exactly two frozen opponents');
  const focalSeats = Array.from({ length: 8 }, (_unused, index) => `seat-${String(index + 1)}`);
  return {
    version: 'stage-strength-campaign-plan/v1',
    id,
    split: 'holdout',
    stage: 'draft',
    evidenceStage: 'draft',
    engine: 'forge',
    runtime: inputs.draftRuntime,
    features: { baseline: PRINTED_LIMITED_DRAFT_FEATURES, candidate: PRINTED_LIMITED_DRAFT_FEATURES },
    subjects: [inputs.subject],
    primaryOutcome: 'candidate-downstream-game-score-minus-baseline',
    downstream: {
      runtime: inputs.gameplayRuntime,
      features: inputs.gameplayFeatures,
      focalPolicy: inputs.gameplayPolicy,
      opponentPolicy: inputs.opponentPolicy,
      opponents,
    },
    smallestUsefulEffect: 0.1,
    regressionMargin: 0.05,
    maximumFailureRate: 0.02,
    minimumIndependentUnits: INDEPENDENT_PODS,
    stoppingRule: { kind: 'fixed-independent-units', count: INDEPENDENT_PODS },
    powerPlan: {
      method: 'paired-normal-approximation',
      alpha: 0.05,
      targetPower: 0.8,
      anticipatedStandardDeviation: 0.25,
      requiredIndependentUnits: POWER_PLAN_REQUIRED_PODS,
    },
    policies: inputs.draftPolicies,
    segmentDimensions: [
      { id: 'format', values: [formatId] },
      { id: 'focal-seat', values: focalSeats },
    ],
    schedule: Array.from({ length: INDEPENDENT_PODS }, (_unused, index) => {
      const unit = `pod-${String(index).padStart(2, '0')}`;
      const seed = `${id}/${unit}/draft`;
      return {
        unitId: unit,
        subjectId: formatId,
        seed,
        evidenceSeed: seed,
        outcomeSchedule: opponents.flatMap(({ id: opponentId }) =>
          ([0, 1] as const).map((focalSeat) => ({
            gameId: `${unit}/${opponentId}/seat-${String(focalSeat)}`,
            seed: `${id}/${unit}/${opponentId}/game`,
            focalSeat,
            opponentId,
          })),
        ),
        segments: { format: formatId, 'focal-seat': focalSeats[index % focalSeats.length]! },
      };
    }),
  };
}
