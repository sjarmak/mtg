/** Frozen holdout designs for printed Limited construction promotion decisions. */
import { botEvidenceSha256 } from '@mtg/bot-evidence';
import type { DeckRef } from '@mtg/engine';
import type { StageStrengthCampaignPlan } from '@mtg/metrics';
import {
  PRINTED_LIMITED_CONSTRUCTION_FEATURES,
  type PrintedLimitedComparison,
} from './printed-limited-construction-campaign';

export const ISD_CONSTRUCTION_HOLDOUT_ID = 'isd-limited-construction-holdout-v11';

/**
 * Every preregistered holdout, by format and comparison. Each draws its own
 * seeds from its id, so a new entry is a fresh holdout; a spent one is never
 * renamed. The AKH/HOU entries measure the authored judgments (#21).
 */
export const PRINTED_CONSTRUCTION_HOLDOUT_IDS: Readonly<
  Record<string, Partial<Record<PrintedLimitedComparison, string>>>
> = {
  isd: { 'structural-vs-ranked': ISD_CONSTRUCTION_HOLDOUT_ID },
  'akh-hou': {
    'legacy-vs-authored': 'akh-hou-limited-construction-legacy-authored-holdout-v1',
    'ranked-vs-authored': 'akh-hou-limited-construction-ranked-authored-holdout-v1',
  },
};

export function printedConstructionHoldoutId(formatId: string, comparison: PrintedLimitedComparison): string {
  const id = PRINTED_CONSTRUCTION_HOLDOUT_IDS[formatId]?.[comparison];
  if (id === undefined)
    throw new Error(`No construction holdout is preregistered for ${formatId} ${comparison}`);
  return id;
}

const INDEPENDENT_POOLS = 50;

type Runtime = StageStrengthCampaignPlan['runtime'];
type Policy = StageStrengthCampaignPlan['policies']['baseline'];
type Features = StageStrengthCampaignPlan['features']['baseline'];

export interface PrintedLimitedConstructionHoldoutPlanInputs {
  readonly subject: StageStrengthCampaignPlan['subjects'][number];
  readonly builderRuntime: Runtime;
  readonly builderPolicies: StageStrengthCampaignPlan['policies'];
  readonly gameplayRuntime: StageStrengthCampaignPlan['downstream']['runtime'];
  readonly gameplayFeatures: Features;
  readonly gameplayPolicy: Policy;
  readonly opponentPolicy: Policy;
  readonly opponents: ReadonlyMap<string, DeckRef>;
  /** Defaults to `structural-vs-ranked`; must match how `builderPolicies` was built. */
  readonly comparison?: PrintedLimitedComparison;
}

export function buildPrintedLimitedConstructionHoldoutPlan(
  inputs: PrintedLimitedConstructionHoldoutPlanInputs,
): StageStrengthCampaignPlan {
  const opponents = [...inputs.opponents].map(([id, deck]) => ({
    id,
    artifactSha256: botEvidenceSha256(deck),
  }));
  const formatId = inputs.subject.id;
  const id = printedConstructionHoldoutId(formatId, inputs.comparison ?? 'structural-vs-ranked');
  if (opponents.length !== 2) throw new Error('A construction holdout requires exactly two frozen opponents');
  return {
    version: 'stage-strength-campaign-plan/v1',
    id,
    split: 'holdout',
    stage: 'limited-construction',
    evidenceStage: 'deckbuilding',
    engine: 'forge',
    runtime: inputs.builderRuntime,
    features: {
      baseline: PRINTED_LIMITED_CONSTRUCTION_FEATURES,
      candidate: PRINTED_LIMITED_CONSTRUCTION_FEATURES,
    },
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
    minimumIndependentUnits: INDEPENDENT_POOLS,
    stoppingRule: { kind: 'fixed-independent-units', count: INDEPENDENT_POOLS },
    powerPlan: {
      method: 'paired-normal-approximation',
      alpha: 0.05,
      targetPower: 0.8,
      anticipatedStandardDeviation: 0.25,
      requiredIndependentUnits: INDEPENDENT_POOLS,
    },
    policies: inputs.builderPolicies,
    segmentDimensions: [{ id: 'format', values: [formatId] }],
    schedule: Array.from({ length: INDEPENDENT_POOLS }, (_unused, index) => {
      const unit = `pool-${String(index).padStart(2, '0')}`;
      return {
        unitId: unit,
        subjectId: formatId,
        seed: `${id}/${unit}/sealed`,
        evidenceSeed: null,
        outcomeSchedule: opponents.flatMap(({ id: opponentId }) =>
          ([0, 1] as const).map((focalSeat) => ({
            gameId: `${unit}/${opponentId}/seat-${String(focalSeat)}`,
            seed: `${id}/${unit}/${opponentId}/game`,
            focalSeat,
            opponentId,
          })),
        ),
        segments: { format: formatId },
      };
    }),
  };
}
