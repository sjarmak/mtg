/**
 * Separated draft pick cues: "Strength in this format" vs "Fit with your picks".
 *
 * Strictly zero hidden bot reads: pool fit is computed solely from the local
 * player's already-picked cards and the candidate card's own public facts.
 * Before the pool shows color commitment, fit stays neutral ("Open") so the UI
 * never pressures early color lock-in.
 */
import type { GroupingFacts } from '../deck/grouping';
import type { DraftCardRating } from './DraftPack';
import { BUILD_AROUND_SHOWN_GAP } from './DraftPack';

export const FORMAT_STRENGTH_LABEL = 'Strength in this format';
export const POOL_FIT_LABEL = 'Fit with your picks';
export const PICK_RECOMMENDATION_LABEL = 'Pick recommendation';

export type StrengthTier = 'bomb' | 'strong' | 'solid' | 'filler' | 'unranked';

export interface FormatStrengthCue {
  readonly tier: StrengthTier;
  readonly badge: string;
  readonly source: string | null;
  readonly reason: string;
}

export type PoolFitLevel = 'neutral' | 'high' | 'flexible' | 'stretch';

export interface PoolFitCue {
  readonly level: PoolFitLevel;
  readonly badge: string;
  readonly reason: string;
}

export interface PickRecommendationCue {
  readonly score: number | null;
  readonly globalValue: number | null;
  readonly delta: number;
  readonly badge: string;
  readonly tier: StrengthTier;
  readonly fit: PoolFitCue;
  readonly reason: string;
}

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'] as const;
const COLOR_NAME: Readonly<Record<string, string>> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
};

function parseColors(identity: string): readonly string[] {
  const found = new Set<string>();
  for (const ch of identity.toUpperCase()) {
    if ('WUBRG'.includes(ch)) found.add(ch);
  }
  return COLOR_ORDER.filter((c) => found.has(c));
}

function isLandType(typeLine: string): boolean {
  return /\bland\b/i.test(typeLine);
}

function isCreatureType(typeLine: string): boolean {
  return /\bcreature\b/i.test(typeLine);
}

function formatColorList(colors: readonly string[]): string {
  return colors.map((c) => COLOR_NAME[c] ?? c).join('/');
}

export type PoolFitCandidate = GroupingFacts & {
  /** Printed mana cost string (e.g. `{2}{U}{U}`) when known; used to judge splashability. */
  readonly manaCost?: string | null;
};

function analyzeOffColorManaCost(
  manaCost: string | null | undefined,
  mainSet: ReadonlySet<string>,
): { readonly requiresPivot: boolean } | null {
  if (manaCost === undefined || manaCost === null) return null;
  const offColorCounts = new Map<string, number>();
  let totalOffColorPips = 0;
  for (const match of manaCost.matchAll(/\{([^}]+)\}/gu)) {
    const token = match[1]?.toUpperCase() ?? '';
    const parts = token.split('/').filter((part) => part.length === 1 && 'WUBRG'.includes(part));
    if (parts.length === 0) continue;
    // Hybrid pip: if either side is in mainSet, do not count it as off-color.
    if (parts.some((color) => mainSet.has(color))) continue;
    totalOffColorPips += 1;
    if (parts.length === 1) {
      const color = parts[0]!;
      offColorCounts.set(color, (offColorCounts.get(color) ?? 0) + 1);
    }
  }
  const maxSingleOffColor = Math.max(0, ...offColorCounts.values());
  return {
    requiresPivot: maxSingleOffColor >= 2 || offColorCounts.size >= 2 || totalOffColorPips >= 2,
  };
}

function strengthTier(value: number): Exclude<StrengthTier, 'unranked'> {
  if (value >= 4.0) return 'bomb';
  if (value >= 3.3) return 'strong';
  if (value >= 2.5) return 'solid';
  return 'filler';
}

function clampRating(value: number): number {
  return Math.max(0, Math.min(5, value));
}

/** Summarizes a card's independent format strength without inventing missing ratings. */
export function formatStrengthCue(rating: DraftCardRating | null): FormatStrengthCue {
  if (rating === null) {
    return {
      tier: 'unranked',
      badge: 'Unranked',
      source: null,
      reason: 'No ranking staged for this set.',
    };
  }
  if (rating.value === null) {
    return {
      tier: 'unranked',
      badge: 'Unranked',
      source: rating.source,
      reason: `Not ranked for this card (${rating.source}).`,
    };
  }
  const value = rating.value;
  const tier = strengthTier(value);
  const buildAround = rating.buildAround ?? null;
  const hasBuildAround = buildAround !== null && buildAround - value >= BUILD_AROUND_SHOWN_GAP;
  const badge = `${value.toFixed(1)}/5`;
  const reason = hasBuildAround
    ? `${badge} (${buildAround.toFixed(1)}/5 built around) · ${rating.source}`
    : `${badge} · ${rating.source}`;
  return {
    tier,
    badge,
    source: rating.source,
    reason,
  };
}

interface AnalyzedPoolFit {
  readonly fit: PoolFitCue;
  readonly gap: string | null;
  readonly requiresPivot: boolean;
}

function analyzePoolFit(candidate: PoolFitCandidate, pool: readonly GroupingFacts[]): AnalyzedPoolFit {
  const spells = pool.filter((card) => !isLandType(card.typeLine));
  const candidateColors = parseColors(candidate.colorIdentity);
  const candidateIsLand = isLandType(candidate.typeLine);

  if (spells.length < 3) {
    return {
      fit: {
        level: 'neutral',
        badge: 'Open',
        reason: 'Early in draft — stay open and prioritize format strength.',
      },
      gap: null,
      requiresPivot: false,
    };
  }

  const colorCounts = new Map<string, number>();
  let creatureCount = 0;
  let earlyPlayCount = 0;

  for (const card of spells) {
    if (isCreatureType(card.typeLine)) creatureCount += 1;
    if (card.manaValue <= 2) earlyPlayCount += 1;
    for (const color of parseColors(card.colorIdentity)) {
      colorCounts.set(color, (colorCounts.get(color) ?? 0) + 1);
    }
  }

  const rankedColors = [...colorCounts.entries()].sort(
    (a, b) =>
      b[1] - a[1] ||
      COLOR_ORDER.indexOf(a[0] as (typeof COLOR_ORDER)[number]) -
        COLOR_ORDER.indexOf(b[0] as (typeof COLOR_ORDER)[number]),
  );
  const topCount = rankedColors[0]?.[1] ?? 0;

  // Still no meaningful color pull — stay neutral rather than forcing a lane
  if (topCount < 2) {
    return {
      fit: {
        level: 'neutral',
        badge: 'Open',
        reason: 'Your pool is still open — no color commitment yet.',
      },
      gap: null,
      requiresPivot: false,
    };
  }

  // Primary color(s): take top color, plus 2nd color if it has >= 2 cards (or >= half of top)
  const mainColors: string[] = [rankedColors[0]![0]];
  const second = rankedColors[1];
  if (second !== undefined && (second[1] >= 2 || second[1] >= Math.ceil(topCount * 0.5))) {
    mainColors.push(second[0]);
  }
  const mainSet = new Set(mainColors);

  const needsEarlyCurve = spells.length >= 6 && earlyPlayCount < Math.min(5, Math.floor(spells.length / 3));
  const needsCreatures = spells.length >= 6 && creatureCount / spells.length < 0.45;
  const candidateIsCreature = isCreatureType(candidate.typeLine);
  const candidateIsEarly = !candidateIsLand && candidate.manaValue <= 2;

  const gap =
    needsEarlyCurve && candidateIsEarly
      ? 'fills an early-curve gap (MV ≤ 2)'
      : needsCreatures && candidateIsCreature
        ? 'adds a needed creature'
        : null;

  // Lands
  if (candidateIsLand) {
    const overlapping = candidateColors.filter((c) => mainSet.has(c));
    if (candidateColors.length >= 2 && overlapping.length >= 1) {
      return {
        fit: {
          level: 'high',
          badge: 'Strong fit',
          reason: `Mana fixing for your ${formatColorList(overlapping)} base.`,
        },
        gap: null,
        requiresPivot: false,
      };
    }
    if (candidateColors.length === 0) {
      return {
        fit: {
          level: 'flexible',
          badge: 'Flexible',
          reason: 'Colorless utility land — fits any pair.',
        },
        gap: null,
        requiresPivot: false,
      };
    }
    return {
      fit: {
        level: 'stretch',
        badge: 'Pivot / splash',
        reason: `Off-color land (${formatColorList(candidateColors)}) — only for a splash or pivot.`,
      },
      gap: null,
      requiresPivot: false,
    };
  }

  // Colorless spells
  if (candidateColors.length === 0) {
    return {
      fit: {
        level: 'high',
        badge: 'Strong fit',
        reason: gap === null ? 'Colorless — fits any pair without locking colors.' : `Colorless and ${gap}.`,
      },
      gap,
      requiresPivot: false,
    };
  }

  const allInMain = candidateColors.every((c) => mainSet.has(c));
  const shared = candidateColors.filter((c) => mainSet.has(c));

  if (allInMain) {
    const pairLabel = mainColors.join('');
    return {
      fit: {
        level: 'high',
        badge: 'Strong fit',
        reason: gap === null ? `On-color for your ${pairLabel} pool.` : `On-color (${pairLabel}) and ${gap}.`,
      },
      gap,
      requiresPivot: false,
    };
  }

  // Player only has 1 main color so far: a single off-color card opens a 2nd color cleanly
  if (mainColors.length === 1 && candidateColors.length === 1) {
    return {
      fit: {
        level: 'flexible',
        badge: 'Flexible',
        reason: `Opens ${formatColorList(candidateColors)} alongside ${formatColorList(mainColors)}.`,
      },
      gap: null,
      requiresPivot: false,
    };
  }

  const off = candidateColors.filter((c) => !mainSet.has(c));
  const manaAnalysis = analyzeOffColorManaCost(candidate.manaCost, mainSet);
  const requiresPivot = manaAnalysis !== null ? manaAnalysis.requiresPivot : off.length >= 2;

  if (shared.length > 0) {
    if (requiresPivot) {
      return {
        fit: {
          level: 'stretch',
          badge: 'Pivot',
          reason: `Shares ${formatColorList(shared)}, but heavy ${formatColorList(off)} cost requires pivoting rather than splashing.`,
        },
        gap: null,
        requiresPivot: true,
      };
    }
    return {
      fit: {
        level: 'flexible',
        badge: 'Flexible',
        reason: `Shares ${formatColorList(shared)}; splashes or pivots into ${formatColorList(off)}.`,
      },
      gap: null,
      requiresPivot: false,
    };
  }

  if (requiresPivot) {
    return {
      fit: {
        level: 'stretch',
        badge: 'Pivot',
        reason: `Off-color (${formatColorList(candidateColors)}) — heavy off-color cost requires pivoting, not a splash.`,
      },
      gap: null,
      requiresPivot: true,
    };
  }

  return {
    fit: {
      level: 'stretch',
      badge: 'Pivot / splash',
      reason: `Off-color (${formatColorList(candidateColors)}) — worth taking for a bomb or pivot.`,
    },
    gap: null,
    requiresPivot: false,
  };
}

/**
 * Evaluates how a candidate pack card fits the player's own drafted pool so far.
 *
 * - Never reads bot seats, bot picks, or future packs.
 * - Stays neutral ("Open") for early picks (fewer than 3 spells or no color with >= 2 picks).
 * - Highlights curve and creature gaps on-color once the pool develops, while
 *   explicitly keeping pivots and splashes open.
 */
export function poolFitCue(candidate: PoolFitCandidate, pool: readonly GroupingFacts[]): PoolFitCue {
  return analyzePoolFit(candidate, pool).fit;
}

/**
 * Computes a pool-adjusted pick recommendation separately from the card's
 * unadjusted global format power rating so global bomb ratings stay honest.
 */
export function pickRecommendationCue(
  rating: DraftCardRating | null,
  candidate: PoolFitCandidate,
  pool: readonly GroupingFacts[],
): PickRecommendationCue {
  const { fit, gap, requiresPivot } = analyzePoolFit(candidate, pool);
  if (rating === null) {
    return {
      score: null,
      globalValue: null,
      delta: 0,
      badge: 'Unranked',
      tier: 'unranked',
      fit,
      reason: 'No global ranking staged for this set — judge by fit with your picks.',
    };
  }
  if (rating.value === null) {
    return {
      score: null,
      globalValue: null,
      delta: 0,
      badge: 'Unranked',
      tier: 'unranked',
      fit,
      reason: `Not globally ranked (${rating.source}) — judge by fit with your picks.`,
    };
  }

  const globalValue = rating.value;
  let delta = 0;
  if (fit.level === 'high') {
    delta = gap !== null ? 0.55 : 0.4;
  } else if (fit.level === 'flexible') {
    delta = 0.15;
  } else if (fit.level === 'stretch') {
    delta = requiresPivot ? -0.9 : -0.5;
  }

  const score = clampRating(globalValue + delta);
  const globalText = `${globalValue.toFixed(1)}/5`;
  const recText = `${score.toFixed(1)}/5`;

  let reason: string;
  if (fit.level === 'neutral') {
    reason = `${fit.reason} Global ${globalText} leads.`;
  } else if (fit.level === 'high') {
    reason = `${fit.reason} Boosted from ${globalText} global to ${recText}.`;
  } else if (fit.level === 'flexible') {
    reason = `${fit.reason} Adjusted from ${globalText} global to ${recText}.`;
  } else {
    reason = `${fit.reason} Global ${globalText} adjusted to ${recText} for pool fit.`;
  }

  return {
    score,
    globalValue,
    delta,
    badge: `Rec ${score.toFixed(1)}`,
    tier: strengthTier(score),
    fit,
    reason,
  };
}
