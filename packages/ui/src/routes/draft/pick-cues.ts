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
  const tier: StrengthTier =
    value >= 4.0 ? 'bomb' : value >= 3.3 ? 'strong' : value >= 2.5 ? 'solid' : 'filler';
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

/**
 * Evaluates how a candidate pack card fits the player's own drafted pool so far.
 *
 * - Never reads bot seats, bot picks, or future packs.
 * - Stays neutral ("Open") for early picks (fewer than 3 spells or no color with >= 2 picks).
 * - Highlights curve and creature gaps on-color once the pool develops, while
 *   explicitly keeping pivots and splashes open.
 */
export function poolFitCue(candidate: GroupingFacts, pool: readonly GroupingFacts[]): PoolFitCue {
  const spells = pool.filter((card) => !isLandType(card.typeLine));
  const candidateColors = parseColors(candidate.colorIdentity);
  const candidateIsLand = isLandType(candidate.typeLine);

  if (spells.length < 3) {
    return {
      level: 'neutral',
      badge: 'Open',
      reason: 'Early in draft — stay open and prioritize format strength.',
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
      level: 'neutral',
      badge: 'Open',
      reason: 'Your pool is still open — no color commitment yet.',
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

  const gapNote = (): string | null => {
    if (needsEarlyCurve && candidateIsEarly) return 'fills an early-curve gap (MV ≤ 2)';
    if (needsCreatures && candidateIsCreature) return 'adds a needed creature';
    return null;
  };

  // Lands
  if (candidateIsLand) {
    const overlapping = candidateColors.filter((c) => mainSet.has(c));
    if (candidateColors.length >= 2 && overlapping.length >= 1) {
      return {
        level: 'high',
        badge: 'Strong fit',
        reason: `Mana fixing for your ${formatColorList(overlapping)} base.`,
      };
    }
    if (candidateColors.length === 0) {
      return {
        level: 'flexible',
        badge: 'Flexible',
        reason: 'Colorless utility land — fits any pair.',
      };
    }
    return {
      level: 'stretch',
      badge: 'Pivot / splash',
      reason: `Off-color land (${formatColorList(candidateColors)}) — only for a splash or pivot.`,
    };
  }

  // Colorless spells
  if (candidateColors.length === 0) {
    const gap = gapNote();
    return {
      level: 'high',
      badge: 'Strong fit',
      reason: gap === null ? 'Colorless — fits any pair without locking colors.' : `Colorless and ${gap}.`,
    };
  }

  const allInMain = candidateColors.every((c) => mainSet.has(c));
  const shared = candidateColors.filter((c) => mainSet.has(c));

  if (allInMain) {
    const gap = gapNote();
    const pairLabel = mainColors.join('');
    return {
      level: 'high',
      badge: 'Strong fit',
      reason: gap === null ? `On-color for your ${pairLabel} pool.` : `On-color (${pairLabel}) and ${gap}.`,
    };
  }

  // Player only has 1 main color so far: a single off-color card opens a 2nd color cleanly
  if (mainColors.length === 1 && candidateColors.length === 1) {
    return {
      level: 'flexible',
      badge: 'Flexible',
      reason: `Opens ${formatColorList(candidateColors)} alongside ${formatColorList(mainColors)}.`,
    };
  }

  if (shared.length > 0) {
    const off = candidateColors.filter((c) => !mainSet.has(c));
    return {
      level: 'flexible',
      badge: 'Flexible',
      reason: `Shares ${formatColorList(shared)}; splashes or pivots into ${formatColorList(off)}.`,
    };
  }

  return {
    level: 'stretch',
    badge: 'Pivot / splash',
    reason: `Off-color (${formatColorList(candidateColors)}) — worth taking for a bomb or pivot.`,
  };
}
