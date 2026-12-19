import { BASIC_NAMES, COLORS, DECK_MODEL } from './model';
import type { Basics, Color, EvaluationCard } from './model';

/** Parse only the printed mana-cost grammar, never card meaning or Oracle text. */
export function colorPips(cost: string | null): Partial<Record<Color, number>> {
  const pips: Partial<Record<Color, number>> = {};
  if (cost === null || cost === '') return pips;
  const tokens = cost.match(/\{[^{}]+\}/gu) ?? [];
  if (tokens.join('') !== cost) throw new Error(`Unsupported mana cost: ${cost}`);
  for (const token of tokens) {
    const symbol = token.slice(1, -1);
    if (COLORS.includes(symbol as Color)) {
      const color = symbol as Color;
      pips[color] = (pips[color] ?? 0) + 1;
    } else if (!/^(?:[0-9]+|X)$/u.test(symbol)) throw new Error(`Unsupported mana symbol: ${symbol}`);
  }
  return pips;
}

function hybridPipGroups(
  card: EvaluationCard,
): readonly { readonly colors: readonly Color[]; readonly need: number }[] {
  const raw = card.hybridPips;
  if (raw === undefined || raw.length === 0) return [];
  const counts = new Map<string, { colors: readonly Color[]; need: number }>();
  for (const group of raw) {
    const sorted = COLORS.filter((color) => group.includes(color));
    if (sorted.length < 2) continue;
    const key = sorted.join('/');
    const existing = counts.get(key);
    if (existing !== undefined) existing.need += 1;
    else counts.set(key, { colors: sorted, need: 1 });
  }
  return [...counts.values()];
}

function marginalGain(population: number, sources: number, draws: number, need: number): number {
  if (need <= 0 || draws <= 0 || sources >= population) return 0;
  return (draws / population) * (1 - drawAtLeast(population - 1, sources, draws - 1, need));
}

export function allocateMana(
  spells: readonly EvaluationCard[],
  lands: readonly EvaluationCard[],
  total: number,
): Basics {
  if (!Number.isInteger(total) || total < 0) throw new Error('Invalid basic-land target');
  const population = DECK_MODEL.deckSize;
  const counts = COLORS.map(() => 0);
  const existing = COLORS.map((color) => lands.filter((c) => c.sources.includes(color)).length);
  const spellSpecs = spells.map((c) => {
    const t = Math.max(1, Math.min(8, c.manaValue));
    const dPlay = Math.min(population, 6 + t);
    const dDraw = Math.min(population, 7 + t);
    const mvUrgency = Math.max(1, 6 - c.manaValue);
    const baseWeight = Math.max(1, c.quality) * mvUrgency;
    const hybrid = hybridPipGroups(c).map((group) => ({
      ...group,
      existingLandSources: lands.filter((l) => group.colors.some((color) => l.sources.includes(color)))
        .length,
    }));
    return { c, dPlay, dDraw, baseWeight, hybrid };
  });

  for (let i = 0; i < total; i++) {
    let bestIndex = 0;
    let bestGain = -1;
    for (let colorIndex = 0; colorIndex < COLORS.length; colorIndex++) {
      const color = COLORS[colorIndex]!;
      let gain = 0;
      for (const spec of spellSpecs) {
        const k = spec.c.pips[color] ?? 0;
        if (k > 0) {
          const s = counts[colorIndex]! + existing[colorIndex]!;
          const avgDelta =
            0.5 * (marginalGain(population, s, spec.dPlay, k) + marginalGain(population, s, spec.dDraw, k));
          gain += (spec.baseWeight / Math.sqrt(k)) * avgDelta;
        }
        for (const group of spec.hybrid) {
          if (!group.colors.includes(color)) continue;
          const s =
            group.existingLandSources +
            group.colors.reduce((sum, groupColor) => sum + counts[COLORS.indexOf(groupColor)]!, 0);
          const avgDelta =
            0.5 *
            (marginalGain(population, s, spec.dPlay, group.need) +
              marginalGain(population, s, spec.dDraw, group.need));
          gain += (spec.baseWeight / Math.sqrt(group.need)) * avgDelta;
        }
      }
      if (gain > bestGain) {
        bestGain = gain;
        bestIndex = colorIndex;
      }
    }
    counts[bestIndex] = counts[bestIndex]! + 1;
  }
  return Object.fromEntries(BASIC_NAMES.map((name, i) => [name, counts[i]!])) as unknown as Basics;
}

// Fixed deck-size binomial coefficients avoid repeated factorial work in draft replay.
const combinations: readonly (readonly number[])[] = Array.from({ length: DECK_MODEL.deckSize + 1 }, (_, n) =>
  Array.from({ length: n + 1 }, (_, k) => {
    let value = 1;
    for (let i = 1; i <= Math.min(k, n - k); i++) value = (value * (n - i + 1)) / i;
    return value;
  }),
);
const choose = (n: number, k: number): number => combinations[n]?.[k] ?? 0;

// Numerical memoization has a finite domain and carries no game/session data.
const drawProbabilities = new Map<number, number>();

/** Exact single-resource draw probability; combining colors below is an approximation. */
export function drawAtLeast(population: number, sources: number, draws: number, need: number): number {
  if (
    ![population, sources, draws, need].every(Number.isInteger) ||
    population < 0 ||
    population > DECK_MODEL.deckSize ||
    sources < 0 ||
    sources > population ||
    draws < 0 ||
    draws > population ||
    need < 0
  )
    throw new Error('Invalid Limited draw-probability inputs');
  if (need === 0) return 1;
  if (need > sources || need > draws) return 0;
  const radix = DECK_MODEL.deckSize + 1;
  const key = (sources * radix + draws) * radix + need;
  const cached = population === DECK_MODEL.deckSize ? drawProbabilities.get(key) : undefined;
  if (cached !== undefined) return cached;
  let probability = 0;
  for (let hits = need; hits <= Math.min(sources, draws); hits++)
    probability +=
      (choose(sources, hits) * choose(population - sources, draws - hits)) / choose(population, draws);
  const result = Math.min(1, probability);
  if (population === DECK_MODEL.deckSize) drawProbabilities.set(key, result);
  return result;
}

/**
 * Land-drop and colored-source marginals, not a claim of joint cast-on-curve probability.
 *
 * Early plays (MV 1-2) are evaluated on curve; higher-MV spells allow one extra
 * draw turn per mana beyond 2 so 5-8 mana Limited finishers are not crushed by
 * exact consecutive land-drop odds.
 */
export function manaSupport(card: EvaluationCard, lands: readonly EvaluationCard[], basics: Basics): number {
  const count = Object.values(basics).reduce((a, b) => a + b, 0) + lands.length;
  const lateTurnSlack = Math.max(0, card.manaValue - 2);
  const baseDraws = Math.min(DECK_MODEL.deckSize, 7 + Math.max(1, card.manaValue) - 1 + lateTurnSlack);
  const pipDraws = (need: number): number =>
    card.manaValue === 3 && need >= 2 ? Math.min(DECK_MODEL.deckSize, baseDraws + 1) : baseDraws;
  const landSupport = drawAtLeast(DECK_MODEL.deckSize, count, baseDraws, card.manaValue);
  let support = COLORS.reduce((value, color, i) => {
    const need = card.pips[color] ?? 0;
    if (need === 0) return value;
    return (
      value *
      drawAtLeast(
        DECK_MODEL.deckSize,
        basics[BASIC_NAMES[i]!] + lands.filter((c) => c.sources.includes(color)).length,
        pipDraws(need),
        need,
      )
    );
  }, landSupport);
  for (const group of hybridPipGroups(card)) {
    const basicSources = group.colors.reduce(
      (sum, color) => sum + basics[BASIC_NAMES[COLORS.indexOf(color)]!],
      0,
    );
    const landSources = lands.filter((land) =>
      group.colors.some((color) => land.sources.includes(color)),
    ).length;
    const combinedSources = basicSources + landSources;
    if (combinedSources === 0) return 0;
    support *= drawAtLeast(DECK_MODEL.deckSize, combinedSources, pipDraws(group.need), group.need);
  }
  return support;
}
