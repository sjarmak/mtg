import { LIMITED_COLORS, LimitedDeckError, suggestLimitedBasics, suggestLimitedDeck } from './physical-deck';
import type { LimitedColor, LimitedDeck, PreparedPoolCard } from './physical-deck';

export type LimitedSelectionPolicyVersion = 'score-ranked/v1' | 'deck-conditioned/v1';

export interface LimitedSelectionTargets {
  readonly creatures: number;
  readonly interaction: number;
  readonly earlyPlays: number;
}

export interface LimitedSelectionOptions {
  readonly policy?: LimitedSelectionPolicyVersion;
  readonly colors?: readonly LimitedColor[];
  readonly targets?: Partial<LimitedSelectionTargets>;
}

export interface LimitedSelectionShortfall {
  readonly metric: keyof LimitedSelectionTargets;
  readonly target: number;
  readonly actual: number;
}

export interface LimitedSelectionReport {
  readonly policy: LimitedSelectionPolicyVersion;
  readonly colors: readonly LimitedColor[];
  readonly selectedCards: number;
  readonly targets: LimitedSelectionTargets;
  readonly achieved: LimitedSelectionTargets;
  readonly unmetTargets: readonly LimitedSelectionShortfall[];
  readonly unknownRoleCards: readonly string[];
}

export interface LimitedSelectionResult<Payload> {
  readonly deck: LimitedDeck<Payload>;
  readonly report: LimitedSelectionReport;
}

interface Candidate {
  readonly colors: readonly LimitedColor[];
  readonly indexes: readonly number[];
  readonly score: number;
  readonly capped: LimitedSelectionTargets;
}

const METRICS: readonly (keyof LimitedSelectionTargets)[] = ['creatures', 'interaction', 'earlyPlays'];

function invalid(message: string): never {
  throw new LimitedDeckError('invalid-selection-policy', message);
}

function draftedTarget<Payload>(deck: LimitedDeck<Payload>): number {
  return deck.minimumDeckSize - deck.suggestedBasicLands;
}

function resolvedTargets(
  target: number,
  partial: Partial<LimitedSelectionTargets> = {},
): LimitedSelectionTargets {
  const defaults: LimitedSelectionTargets = {
    creatures: Math.min(14, target),
    interaction: Math.min(4, target),
    earlyPlays: Math.min(8, target),
  };
  const result = { ...defaults, ...partial };
  for (const metric of METRICS) {
    const value = result[metric];
    if (!Number.isSafeInteger(value) || value < 0 || value > target) {
      invalid(
        `${metric} target must be a safe integer from 0 through ${String(target)}, got ${String(value)}`,
      );
    }
  }
  return result;
}

function resolvedColors(colors: readonly LimitedColor[] | undefined): readonly LimitedColor[] | undefined {
  if (colors === undefined) return undefined;
  if (
    colors.length < 1 ||
    colors.length > 2 ||
    new Set(colors).size !== colors.length ||
    colors.some((color) => !LIMITED_COLORS.includes(color))
  ) {
    invalid('selection colors must contain one or two distinct Limited colors');
  }
  return LIMITED_COLORS.filter((color) => colors.includes(color));
}

function colorCandidates(
  explicit: readonly LimitedColor[] | undefined,
): readonly (readonly LimitedColor[])[] {
  if (explicit !== undefined) return [explicit];
  const candidates: LimitedColor[][] = LIMITED_COLORS.map((color) => [color]);
  for (let left = 0; left < LIMITED_COLORS.length; left += 1) {
    for (let right = left + 1; right < LIMITED_COLORS.length; right += 1) {
      const first = LIMITED_COLORS[left];
      const second = LIMITED_COLORS[right];
      if (first !== undefined && second !== undefined) candidates.push([first, second]);
    }
  }
  return candidates;
}

function contribution<Payload>(card: PreparedPoolCard<Payload>): LimitedSelectionTargets {
  return {
    creatures: card.facts.type === 'creature' ? 1 : 0,
    interaction: card.facts.roles?.includes('interaction') === true ? 1 : 0,
    earlyPlays: card.facts.type !== 'nonbasic-land' && card.facts.manaValue <= 3 ? 1 : 0,
  };
}

function stateKey(count: number, metrics: LimitedSelectionTargets): string {
  return `${String(count)}:${String(metrics.creatures)}:${String(metrics.interaction)}:${String(metrics.earlyPlays)}`;
}

function earlier(left: readonly number[], right: readonly number[]): boolean {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (leftValue !== rightValue) return (leftValue ?? 0) < (rightValue ?? 0);
  }
  return left.length < right.length;
}

function betterSameState(left: Candidate, right: Candidate): boolean {
  return left.score > right.score || (left.score === right.score && earlier(left.indexes, right.indexes));
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[index] ?? 0;
}

function poolScoreSpan<Payload>(pool: readonly PreparedPoolCard<Payload>[]): number {
  const scores = pool
    .filter((card) => card.facts.type !== 'nonbasic-land')
    .map((card) => card.facts.score)
    .sort((a, b) => a - b);
  if (scores.length < 2) return 1;
  return Math.max(1, percentile(scores, 0.9) - percentile(scores, 0.1));
}

function selectFromEntries<Payload>(
  entries: readonly {
    readonly card: PreparedPoolCard<Payload>;
    readonly index: number;
    readonly effectiveScore: number;
  }[],
  colors: readonly LimitedColor[],
  countTarget: number,
  targets: LimitedSelectionTargets,
  deficitWeight: number,
): Candidate | undefined {
  if (entries.length < countTarget) return undefined;

  let states = new Map<string, Candidate>();
  const empty: Candidate = {
    colors,
    indexes: [],
    score: 0,
    capped: { creatures: 0, interaction: 0, earlyPlays: 0 },
  };
  states.set(stateKey(0, empty.capped), empty);
  for (const { card, index, effectiveScore } of entries) {
    const next = new Map(states);
    const added = contribution(card);
    for (const candidate of states.values()) {
      if (candidate.indexes.length >= countTarget) continue;
      const capped: LimitedSelectionTargets = {
        creatures: Math.min(targets.creatures, candidate.capped.creatures + added.creatures),
        interaction: Math.min(targets.interaction, candidate.capped.interaction + added.interaction),
        earlyPlays: Math.min(targets.earlyPlays, candidate.capped.earlyPlays + added.earlyPlays),
      };
      const selected: Candidate = {
        colors,
        indexes: [...candidate.indexes, index],
        score: candidate.score + effectiveScore,
        capped,
      };
      const key = stateKey(selected.indexes.length, capped);
      const incumbent = next.get(key);
      if (incumbent === undefined || betterSameState(selected, incumbent)) next.set(key, selected);
    }
    states = next;
  }

  let best: Candidate | undefined;
  for (const candidate of states.values()) {
    if (candidate.indexes.length !== countTarget) continue;
    if (best === undefined || betterCandidate(candidate, best, targets, deficitWeight)) best = candidate;
  }
  return best;
}

function selectForColors<Payload>(
  pool: readonly PreparedPoolCard<Payload>[],
  colors: readonly LimitedColor[],
  countTarget: number,
  targets: LimitedSelectionTargets,
  deficitWeight: number,
): Candidate | undefined {
  const eligible = pool
    .map((card, index) => ({ card, index, effectiveScore: card.facts.score }))
    .filter(
      ({ card }) =>
        card.facts.type !== 'nonbasic-land' && card.facts.colors.every((color) => colors.includes(color)),
    );
  return selectFromEntries(eligible, colors, countTarget, targets, deficitWeight);
}

function selectWithSplash<Payload>(
  pool: readonly PreparedPoolCard<Payload>[],
  mainColors: readonly LimitedColor[],
  splashColor: LimitedColor,
  countTarget: number,
  targets: LimitedSelectionTargets,
  deficitWeight: number,
  splashPenalty: number,
): Candidate | undefined {
  const fixingCount = pool.filter(
    (card) =>
      card.facts.type === 'nonbasic-land' &&
      card.facts.sources !== undefined &&
      card.facts.sources.includes(splashColor) &&
      (card.facts.sources.some((c) => mainColors.includes(c)) || card.facts.sources.length >= 2),
  ).length;
  if (fixingCount < 2) return undefined;

  const allowedColors = LIMITED_COLORS.filter((color) => mainColors.includes(color) || color === splashColor);
  const mainEntries = pool
    .map((card, index) => ({ card, index, effectiveScore: card.facts.score }))
    .filter(
      ({ card }) =>
        card.facts.type !== 'nonbasic-land' && card.facts.colors.every((color) => mainColors.includes(color)),
    );
  const splashEntries = pool
    .map((card, index) => ({ card, index, effectiveScore: card.facts.score - splashPenalty }))
    .filter(
      ({ card }) =>
        card.facts.type !== 'nonbasic-land' &&
        card.facts.colors.includes(splashColor) &&
        card.facts.colors.every((color) => allowedColors.includes(color)) &&
        (card.facts.pips?.[splashColor] ?? 1) === 1,
    )
    .sort((a, b) => b.card.facts.score - a.card.facts.score || a.index - b.index)
    .slice(0, 3);
  if (splashEntries.length === 0) return undefined;

  const combined = [...mainEntries, ...splashEntries].sort((a, b) => a.index - b.index);
  const candidate = selectFromEntries(combined, allowedColors, countTarget, targets, deficitWeight);
  if (candidate === undefined) return undefined;
  const usesSplash = candidate.indexes.some(
    (index) => pool[index]?.facts.colors.includes(splashColor) === true,
  );
  return usesSplash ? candidate : { ...candidate, colors: mainColors };
}

function deficits(candidate: Candidate, targets: LimitedSelectionTargets): readonly [number, number] {
  let unmet = 0;
  let total = 0;
  for (const metric of METRICS) {
    const deficit = targets[metric] - candidate.capped[metric];
    if (deficit > 0) unmet += 1;
    total += deficit;
  }
  return [unmet, total];
}

function objective(candidate: Candidate, targets: LimitedSelectionTargets, deficitWeight: number): number {
  const [, totalDeficit] = deficits(candidate, targets);
  return candidate.score - totalDeficit * deficitWeight;
}

function betterCandidate(
  left: Candidate,
  right: Candidate,
  targets: LimitedSelectionTargets,
  deficitWeight: number,
): boolean {
  const leftObj = objective(left, targets, deficitWeight);
  const rightObj = objective(right, targets, deficitWeight);
  if (leftObj !== rightObj) return leftObj > rightObj;
  return betterSameState(left, right);
}

function selectOnColorNonbasicLands<Payload>(
  pool: readonly PreparedPoolCard<Payload>[],
  colors: readonly LimitedColor[],
  maxLands: number,
): readonly string[] {
  if (maxLands <= 0) return [];
  return pool
    .map((card, index) => {
      const matchedSources =
        card.facts.sources !== undefined
          ? card.facts.sources.filter((color) => colors.includes(color)).length
          : 0;
      return { card, index, matchedSources };
    })
    .filter(
      ({ card, matchedSources }) =>
        card.facts.type === 'nonbasic-land' &&
        (card.facts.sources !== undefined
          ? matchedSources > 0
          : card.facts.colors.every((color) => colors.includes(color))),
    )
    .sort(
      (a, b) =>
        b.matchedSources - a.matchedSources || b.card.facts.score - a.card.facts.score || a.index - b.index,
    )
    .slice(0, maxLands)
    .map(({ card }) => card.physicalId);
}

function reportFor<Payload>(
  deck: LimitedDeck<Payload>,
  policy: LimitedSelectionPolicyVersion,
  colors: readonly LimitedColor[],
  targets: LimitedSelectionTargets,
): LimitedSelectionReport {
  const selectedIds = new Set(deck.selectedPhysicalIds);
  const selected = deck.pool.filter((card) => selectedIds.has(card.physicalId));
  const achieved = selected.reduce<LimitedSelectionTargets>(
    (totals, card) => {
      const added = contribution(card);
      return {
        creatures: totals.creatures + added.creatures,
        interaction: totals.interaction + added.interaction,
        earlyPlays: totals.earlyPlays + added.earlyPlays,
      };
    },
    { creatures: 0, interaction: 0, earlyPlays: 0 },
  );
  return {
    policy,
    colors,
    selectedCards: selected.length,
    targets,
    achieved,
    unmetTargets: METRICS.flatMap((metric) =>
      achieved[metric] < targets[metric]
        ? [{ metric, target: targets[metric], actual: achieved[metric] }]
        : [],
    ),
    unknownRoleCards: selected
      .filter((card) => card.facts.roles === undefined)
      .map((card) => card.physicalId),
  };
}

export function suggestLimitedDeckWithReport<Payload>(
  deck: LimitedDeck<Payload>,
  options: LimitedSelectionOptions = {},
): LimitedSelectionResult<Payload> {
  const policy = options.policy ?? 'score-ranked/v1';
  if (policy !== 'score-ranked/v1' && policy !== 'deck-conditioned/v1') {
    invalid(`unknown Limited selection policy ${String(policy)}`);
  }
  const control = suggestLimitedDeck(deck);
  const target = draftedTarget(deck);
  const targets = resolvedTargets(target, options.targets);
  const explicitColors = resolvedColors(options.colors);

  if (policy === 'score-ranked/v1') {
    const selected = new Set(control.selectedPhysicalIds);
    const colors = LIMITED_COLORS.filter((color) =>
      control.pool.some((card) => selected.has(card.physicalId) && card.facts.colors.includes(color)),
    );
    return { deck: control, report: reportFor(control, policy, colors, targets) };
  }

  const scoreSpan = poolScoreSpan(deck.pool);
  const deficitWeight = 0.75 * scoreSpan;
  const splashPenalty = 0.15 * scoreSpan;

  let best: Candidate | undefined;
  for (const colors of colorCandidates(explicitColors)) {
    const candidate = selectForColors(deck.pool, colors, target, targets, deficitWeight);
    if (
      candidate !== undefined &&
      (best === undefined || betterCandidate(candidate, best, targets, deficitWeight))
    ) {
      best = candidate;
    }
    if (explicitColors === undefined && colors.length === 2) {
      for (const splashColor of LIMITED_COLORS) {
        if (colors.includes(splashColor)) continue;
        const splashed = selectWithSplash(
          deck.pool,
          colors,
          splashColor,
          target,
          targets,
          deficitWeight,
          splashPenalty,
        );
        if (
          splashed !== undefined &&
          (best === undefined || betterCandidate(splashed, best, targets, deficitWeight))
        ) {
          best = splashed;
        }
      }
    }
  }
  if (best === undefined) {
    invalid('no permitted color combination contains enough cards for the requested deck');
  }
  const selectedSpells = best.indexes
    .map((index) => deck.pool[index]?.physicalId)
    .filter((id): id is string => id !== undefined);
  const maxNonbasicLands = Math.min(4, Math.max(0, deck.suggestedBasicLands - best.colors.length));
  const selectedLands = selectOnColorNonbasicLands(deck.pool, best.colors, maxNonbasicLands);
  const selected = [...selectedSpells, ...selectedLands];
  const basicTarget = Math.max(0, deck.suggestedBasicLands - selectedLands.length);
  const withBasics = suggestLimitedBasics({
    ...deck,
    selectedPhysicalIds: selected,
    suggestedBasicLands: basicTarget,
  });
  const suggested = { ...withBasics, suggestedBasicLands: deck.suggestedBasicLands };
  return { deck: suggested, report: reportFor(suggested, policy, best.colors, targets) };
}
