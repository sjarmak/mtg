/** General mechanical fallback for printed cards without an authored strategic profile. */
import type { LimitedCardFacts } from '@mtg/limited';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { planLimitedPool, projectedPoolGain } from './deck';
import { COLORS, DECK_MODEL_VERSION } from './model';
import type { Color, EvaluationCard } from './model';

export const STRUCTURAL_PRINTED_EVALUATION_POLICY = `${DECK_MODEL_VERSION}/printed-structural-v1`;

function structuralType(card: PrintedCardCatalogEntry): EvaluationCard['type'] {
  const typeLine = card.faces[0]?.typeLine ?? card.typeLine;
  if (/\bLand\b/u.test(typeLine)) return 'nonbasic-land';
  return /\bCreature\b/u.test(typeLine) ? 'creature' : 'noncreature-spell';
}

const FETCH_LAND_PATTERN = /\bsearch your library for a\b.*\b(land|Plains|Island|Swamp|Mountain|Forest)\b/i;
const EFFICIENT_INTERACTION_PATTERN = /\b(destroy|exile|counter target|deals? \d+ damage)\b/i;

function isFetchLand(oracleText: string): boolean {
  return FETCH_LAND_PATTERN.test(oracleText);
}

function isEfficientInteraction(
  type: EvaluationCard['type'],
  manaValue: number,
  oracleText: string,
): boolean {
  return type === 'noncreature-spell' && manaValue <= 3 && EFFICIENT_INTERACTION_PATTERN.test(oracleText);
}

/** Curve, card type, and basic rules-text signals; not semantic card understanding. */
export function structuralPrintedScore(card: PrintedCardCatalogEntry): number {
  const face = card.faces[0];
  const typeLine = face?.typeLine ?? card.typeLine;
  const oracleText = face?.oracleText ?? card.oracleText ?? '';
  const type = structuralType(card);
  if (type === 'nonbasic-land') {
    if (isFetchLand(oracleText)) return 84;
    const sources = COLORS.filter((color) => card.producedMana?.includes(color) === true);
    if (sources.length >= 2) return 78;
    const curve = Math.max(0, 8 - Math.abs(card.manaValue - 3));
    return Math.max(0, Math.min(100, curve * 10 + 5));
  }
  const curve = Math.max(0, 8 - Math.abs(card.manaValue - 3));
  let score = curve * 10 + (type === 'creature' ? 8 : 0);
  if (/\bPlaneswalker\b/u.test(typeLine)) score += 22;
  if (isEfficientInteraction(type, card.manaValue, oracleText)) score += 10;
  return Math.max(0, Math.min(100, score));
}

export function structuralPrintedFacts(card: PrintedCardCatalogEntry): LimitedCardFacts {
  const type = structuralType(card);
  const face = card.faces[0];
  const { pips } = structuralPrintedCost(face?.manaCost ?? card.manaCost);
  const sources =
    type === 'nonbasic-land' ? COLORS.filter((color) => card.producedMana?.includes(color) === true) : [];
  return {
    name: card.correctedName,
    colors: card.colors,
    manaValue: card.manaValue,
    type,
    score: structuralPrintedScore(card),
    ...(Object.keys(pips).length > 0 ? { pips } : {}),
    ...(sources.length > 0 ? { sources } : {}),
  };
}

function structuralPrintedCost(cost: string | null): {
  readonly pips: Partial<Record<Color, number>>;
  readonly hybridPips: Color[][];
} {
  const pips: Partial<Record<Color, number>> = {};
  const hybridPips: Color[][] = [];
  if (cost === null || cost === '') return { pips, hybridPips };
  const tokens = cost.match(/\{[^{}]+\}/gu) ?? [];
  if (tokens.join('') !== cost) throw new Error(`Unsupported mana cost: ${cost}`);
  for (const token of tokens) {
    const symbol = token.slice(1, -1);
    const modes = symbol.split('/');
    if (!modes.every((mode) => COLORS.includes(mode as Color) || /^(?:[0-9]+|[CPSXYZ])$/u.test(mode))) {
      throw new Error(`Unsupported mana symbol: ${symbol}`);
    }
    if (modes.length === 1) {
      if (COLORS.includes(symbol as Color)) {
        const color = symbol as Color;
        pips[color] = (pips[color] ?? 0) + 1;
      }
      continue;
    }
    // Hybrid symbols where every mode is a color (e.g. {U/R}) require at least one
    // of those colors; two-brid ({2/W}) and Phyrexian ({W/P}) can be paid without color.
    if (modes.every((mode) => COLORS.includes(mode as Color))) {
      const unique = COLORS.filter((color) => modes.includes(color));
      if (unique.length >= 2) hybridPips.push(unique);
    }
  }
  return { pips, hybridPips };
}

/** Convert rules-level printed fields without consulting a set-specific profile table. */
export function evaluateStructuralPrintedCard(card: PrintedCardCatalogEntry, id: string): EvaluationCard {
  const face = card.faces[0]!;
  const type = structuralType(card);
  const oracleText = face.oracleText ?? card.oracleText ?? '';
  const { pips, hybridPips } = structuralPrintedCost(face.manaCost ?? card.manaCost);
  const sources =
    type === 'nonbasic-land' ? COLORS.filter((color) => card.producedMana?.includes(color) === true) : [];
  const roles: EvaluationCard['roles'] = isEfficientInteraction(type, card.manaValue, oracleText)
    ? ['interaction']
    : [];
  const tags: string[] = [];
  if (type === 'creature' && (face.power === '0' || /\bDefender\b/i.test(oracleText))) {
    tags.push('defender');
  }
  const isFixingLand = type === 'nonbasic-land' && (isFetchLand(oracleText) || sources.length >= 2);
  return {
    id,
    colors: card.colors,
    manaValue: card.manaValue,
    type,
    pips,
    ...(hybridPips.length > 0 ? { hybridPips } : {}),
    sources,
    ...(isFixingLand ? { landValue: 0.45 } : {}),
    quality: structuralPrintedScore(card) / 20,
    roles,
    tags,
    payoffs: [],
  };
}

/** Score a visible pick by its marginal contribution to the best projected deck. */
export function structuralPrintedPickValue(card: EvaluationCard, picked: readonly EvaluationCard[]): number {
  if (picked.length === 0) return card.quality;
  const poolGain = projectedPoolGain(picked, card);
  const openWeight = Math.max(0.02, 0.85 * Math.max(0, 1 - picked.length / 18));
  return (1 - openWeight) * poolGain + openWeight * card.quality;
}

/** Build a complete structural fallback deck from physical-copy evaluations. */
export function planStructuralPrintedPool(cards: readonly EvaluationCard[]) {
  return planLimitedPool(cards);
}
