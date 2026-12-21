/**
 * "Last Cuts to 40" analysis for Limited deckbuilders (Sealed & Draft).
 *
 * Pure, deterministic evaluation over the player's current build and pool
 * leftovers:
 *   - Summarizes progress toward the target 40-card deck without overwriting
 *     any manual edits.
 *   - Surfaces 2–3 high-signal structural weakness flags (missing early plays,
 *     shaky splash sources, low creature or payoff count).
 *   - Proposes concrete 1-for-1 leftover swap shortlists with short reasons
 *     whose ids bind directly into `SwapComparePanel` (issue 699).
 */
import type { Color } from '@mtg/dsl';

export const TARGET_LIMITED_DECK_SIZE = 40;
export const MAX_WEAKNESS_FLAGS = 3;
export const MAX_SWAP_SHORTLIST = 4;

const MANA_COLORS: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

const COLOR_NAME: Readonly<Record<Color, string>> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
};

export interface LastCutsCard {
  /** Swap-compatible option id (`pool:<idx>`, `copy:<physicalId>`, `basic:<color|name>`). */
  readonly id: string;
  readonly name: string;
  readonly manaValue: number;
  readonly isLand: boolean;
  readonly isCreature: boolean;
  /** Mana colors required to cast this card (empty for colorless / lands). */
  readonly colors: readonly Color[];
  /** Number of colored pips required per color (defaults to 1 per entry in `colors`). */
  readonly pips?: Readonly<Partial<Record<Color, number>>>;
  /** Two-color hybrid pip pairs, each payable with either listed color. */
  readonly hybridPips?: readonly (readonly [Color, Color])[];
  /** For lands and non-land mana fixers: colored mana this card can produce or fetch. */
  readonly produces: readonly Color[];
  /** True for non-land mana fixers (Signets, Banners, Keyrunes, mana dorks, land searchers). */
  readonly isManaFixer?: boolean;
  /** Existing format rating on the 0–5 scale when staged, or null. */
  readonly rating: number | null;
  readonly ratingSource: string | null;
  /** False for auto-retained cards that cannot be cut directly in Compare a swap. */
  readonly appliable?: boolean;
}

export interface LastCutsInput {
  /** Nonbasic cards currently chosen in the deck (spells + chosen nonbasic lands). */
  readonly chosenCards: readonly LastCutsCard[];
  /** Auto-retained nonbasic lands included by the mana base (read-only for swaps). */
  readonly retainedLands?: readonly LastCutsCard[];
  /** Cards currently in the pool outside the deck (excluding basic lands). */
  readonly leftovers: readonly LastCutsCard[];
  /** Basic land counts currently in the deck by mana color. */
  readonly basicsByColor: Readonly<Record<Color, number>>;
  /** Maps a basic color to its SwapComparePanel `outId` (`basic:W` or `basic:Plains`). */
  readonly basicIdOf: (color: Color) => string;
  /** Human-readable basic land name for swap labels (`Plains`, `Island`, etc.). */
  readonly basicNameOf: (color: Color) => string;
  readonly targetDeckSize?: number;
}

export type WeaknessFlagKind =
  'missing-early-plays' | 'shaky-splash-sources' | 'low-creature-count' | 'low-payoff-count';

export interface WeaknessFlag {
  readonly kind: WeaknessFlagKind;
  readonly title: string;
  readonly detail: string;
}

export type SwapReasonTag = 'curve' | 'mana' | 'creatures' | 'strength';

export interface LeftoverSwapSuggestion {
  readonly outId: string;
  readonly outName: string;
  readonly inId: string;
  readonly inName: string;
  readonly tag: SwapReasonTag;
  readonly reason: string;
}

export interface LastCutsAnalysis {
  readonly cardsInDeck: number;
  readonly targetDeckSize: number;
  readonly delta: number;
  readonly spellsCount: number;
  readonly creaturesCount: number;
  readonly earlySpellsCount: number;
  readonly landsCount: number;
  readonly mainColors: readonly Color[];
  readonly splashColors: readonly Color[];
  readonly flags: readonly WeaknessFlag[];
  readonly swaps: readonly LeftoverSwapSuggestion[];
}

function cardFixedPips(card: LastCutsCard): Readonly<Record<Color, number>> {
  const result: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  if (card.pips !== undefined) {
    let anyExplicit = false;
    for (const color of MANA_COLORS) {
      const explicit = card.pips[color] ?? 0;
      if (explicit > 0) {
        result[color] = explicit;
        anyExplicit = true;
      }
    }
    if (anyExplicit || (card.hybridPips !== undefined && card.hybridPips.length > 0)) {
      return result;
    }
  } else if (card.hybridPips !== undefined && card.hybridPips.length > 0) {
    return result;
  }
  for (const color of card.colors) {
    result[color] = 1;
  }
  return result;
}

function cardHybridPips(card: LastCutsCard): readonly (readonly [Color, Color])[] {
  return card.hybridPips ?? [];
}

function isManaFixerCard(card: LastCutsCard): boolean {
  return !card.isLand && (card.isManaFixer === true || card.produces.length > 0);
}

function splashRequiredSources(maxPip: number): number {
  return maxPip >= 2 ? Math.max(4, maxPip + 2) : 3;
}

function cardScore(card: LastCutsCard): number {
  if (card.rating !== null) return card.rating;
  // Conservative neutral fallback when a set has no staged ratings.
  const base = card.isCreature ? 2.55 : 2.35;
  if (card.manaValue <= 2) return base + 0.1;
  if (card.manaValue >= 6) return base - 0.15;
  return base;
}

function compareCardsWeakestFirst(left: LastCutsCard, right: LastCutsCard): number {
  return (
    cardScore(left) - cardScore(right) ||
    right.manaValue - left.manaValue ||
    left.name.localeCompare(right.name) ||
    left.id.localeCompare(right.id)
  );
}

function compareCardsStrongestFirst(left: LastCutsCard, right: LastCutsCard): number {
  return (
    cardScore(right) - cardScore(left) ||
    left.manaValue - right.manaValue ||
    left.name.localeCompare(right.name) ||
    left.id.localeCompare(right.id)
  );
}

function colorSummary(colors: readonly Color[]): string {
  return colors.map((color) => COLOR_NAME[color]).join('/');
}

function countPairSources(
  first: Color,
  second: Color,
  basicsByColor: Readonly<Record<Color, number>>,
  manaProducers: readonly LastCutsCard[],
): number {
  const basicTotal = Math.max(0, basicsByColor[first]) + Math.max(0, basicsByColor[second]);
  const nonBasicTotal = manaProducers.filter(
    (source) => source.produces.includes(first) || source.produces.includes(second),
  ).length;
  return basicTotal + nonBasicTotal;
}

function formatRatedUpgradeReason(inCard: LastCutsCard, outCard: LastCutsCard): string {
  if (inCard.rating !== null && outCard.rating !== null) {
    const diff = inCard.rating - outCard.rating;
    if (inCard.rating >= 3.5 && outCard.rating <= 1.5) {
      return `Strong upgrade (+${diff.toFixed(1)}: ${inCard.rating.toFixed(1)} vs ${outCard.rating.toFixed(1)}/5 filler)`;
    }
    if (outCard.rating <= 1.5 && diff >= 0.5) {
      return `Cuts ${outCard.rating.toFixed(1)}/5 filler for ${inCard.rating.toFixed(1)}/5 (+${diff.toFixed(1)})`;
    }
    if (diff >= 0.25) {
      return `Higher rating (+${diff.toFixed(1)}: ${inCard.rating.toFixed(1)} vs ${outCard.rating.toFixed(1)}/5)`;
    }
    if (inCard.manaValue < outCard.manaValue) {
      return `Lowers curve (MV ${String(inCard.manaValue)} vs ${String(outCard.manaValue)}, ${inCard.rating.toFixed(1)} vs ${outCard.rating.toFixed(1)}/5)`;
    }
    if (inCard.isCreature && !outCard.isCreature) {
      return `Swaps spell for creature (MV ${String(inCard.manaValue)}, ${inCard.rating.toFixed(1)} vs ${outCard.rating.toFixed(1)}/5)`;
    }
    return `Close on-color alternative (${inCard.rating.toFixed(1)} vs ${outCard.rating.toFixed(1)}/5)`;
  }
  if (inCard.manaValue < outCard.manaValue) {
    return `Lowers curve (MV ${String(inCard.manaValue)} vs ${String(outCard.manaValue)}) on-color`;
  }
  if (inCard.isCreature && !outCard.isCreature) {
    return `Swaps noncreature for on-color creature (MV ${String(inCard.manaValue)})`;
  }
  if (inCard.rating !== null && inCard.rating >= 3.5) {
    return `Adds ${inCard.rating.toFixed(1)}/5 rated card (cut unrated)`;
  }
  return 'Close on-color alternative worth testing';
}

interface DoublePipTrap {
  readonly colorLabel: string;
  readonly pipCount: number;
  readonly sourceCount: number;
}

/**
 * Evaluates a Limited deck build for Last Cuts to 40: counts, 2–3 structural
 * weakness flags, and concrete leftover swap shortlists for Compare a swap.
 */
export function analyzeLastCuts(input: LastCutsInput): LastCutsAnalysis {
  const targetDeckSize = input.targetDeckSize ?? TARGET_LIMITED_DECK_SIZE;
  const retainedLands = input.retainedLands ?? [];
  const totalBasics = MANA_COLORS.reduce((sum, color) => sum + Math.max(0, input.basicsByColor[color]), 0);
  const chosenSpells = input.chosenCards.filter((card) => !card.isLand);
  const chosenLands = input.chosenCards.filter((card) => card.isLand);
  const allLands = [...chosenLands, ...retainedLands];
  const nonLandFixers = chosenSpells.filter(isManaFixerCard);
  const allManaSources = [...allLands, ...nonLandFixers];
  const landsCount = totalBasics + allLands.length;
  const spellsCount = chosenSpells.length;
  const cardsInDeck = spellsCount + landsCount;
  const delta = cardsInDeck - targetDeckSize;
  const creaturesCount = chosenSpells.filter((card) => card.isCreature).length;
  const earlySpellsCount = chosenSpells.filter((card) => card.manaValue <= 2).length;
  const earlyCreaturesCount = chosenSpells.filter((card) => card.isCreature && card.manaValue <= 2).length;

  // Color demand and mana source counts across all lands and non-land fixers in deck.
  const fixedDemand = new Map<Color, number>();
  const hybridWeight = new Map<Color, number>();
  const maxPips = new Map<Color, number>();
  const sources = new Map<Color, number>();
  for (const color of MANA_COLORS) {
    fixedDemand.set(color, 0);
    hybridWeight.set(color, 0);
    maxPips.set(color, 0);
    sources.set(color, Math.max(0, input.basicsByColor[color]));
  }
  for (const spell of chosenSpells) {
    const fixed = cardFixedPips(spell);
    for (const color of MANA_COLORS) {
      const pips = fixed[color];
      if (pips > 0) {
        fixedDemand.set(color, (fixedDemand.get(color) ?? 0) + 1);
        if (pips > (maxPips.get(color) ?? 0)) maxPips.set(color, pips);
      }
    }
    for (const [first, second] of cardHybridPips(spell)) {
      if (fixed[first] === 0) hybridWeight.set(first, (hybridWeight.get(first) ?? 0) + 0.5);
      if (fixed[second] === 0) hybridWeight.set(second, (hybridWeight.get(second) ?? 0) + 0.5);
    }
  }
  for (const source of allManaSources) {
    for (const color of source.produces) {
      sources.set(color, (sources.get(color) ?? 0) + 1);
    }
  }

  const activeBaseColors = MANA_COLORS.filter(
    (color) => (fixedDemand.get(color) ?? 0) > 0 || (hybridWeight.get(color) ?? 0) > 0,
  ).sort(
    (left, right) =>
      (fixedDemand.get(right) ?? 0) - (fixedDemand.get(left) ?? 0) ||
      (hybridWeight.get(right) ?? 0) - (hybridWeight.get(left) ?? 0) ||
      MANA_COLORS.indexOf(left) - MANA_COLORS.indexOf(right),
  );
  const mainColors = activeBaseColors.slice(0, 2);
  const mainSet = new Set<Color>(mainColors);

  const offMainHybridColors = new Set<Color>();
  for (const spell of chosenSpells) {
    for (const [first, second] of cardHybridPips(spell)) {
      if (!mainSet.has(first) && !mainSet.has(second)) {
        offMainHybridColors.add(first);
        offMainHybridColors.add(second);
      }
    }
  }
  const splashColors = activeBaseColors
    .slice(2)
    .filter((color) => (fixedDemand.get(color) ?? 0) > 0 || offMainHybridColors.has(color));
  const splashSet = new Set<Color>(splashColors);

  const doublePipTrapFor = (card: LastCutsCard): DoublePipTrap | null => {
    const fixed = cardFixedPips(card);
    for (const color of splashColors) {
      const pips = fixed[color];
      const src = sources.get(color) ?? 0;
      if (pips >= 2 && src < splashRequiredSources(pips)) {
        return { colorLabel: COLOR_NAME[color], pipCount: pips, sourceCount: src };
      }
    }
    const pairCounts = new Map<string, { readonly pair: readonly [Color, Color]; count: number }>();
    for (const [first, second] of cardHybridPips(card)) {
      if (mainSet.has(first) || mainSet.has(second)) continue;
      const key = `${first}/${second}`;
      const prev = pairCounts.get(key);
      if (prev === undefined) pairCounts.set(key, { pair: [first, second], count: 1 });
      else prev.count += 1;
    }
    for (const entry of pairCounts.values()) {
      const [first, second] = entry.pair;
      const src = countPairSources(first, second, input.basicsByColor, allManaSources);
      if (entry.count >= 2 && src < splashRequiredSources(entry.count)) {
        return {
          colorLabel: `${COLOR_NAME[first]}/${COLOR_NAME[second]}`,
          pipCount: entry.count,
          sourceCount: src,
        };
      }
    }
    return null;
  };

  const flags: WeaknessFlag[] = [];
  const shakyColors: Color[] = [];

  if (spellsCount >= 10) {
    // 1. Missing early plays
    if (earlySpellsCount < 5 || (creaturesCount >= 8 && earlyCreaturesCount < 3)) {
      const detail =
        earlySpellsCount < 5
          ? `Only ${String(earlySpellsCount)} spell${earlySpellsCount === 1 ? '' : 's'} at mana value 2 or less (aim for 5+ to stay on board early).`
          : `Only ${String(earlyCreaturesCount)} early creature${earlyCreaturesCount === 1 ? '' : 's'} at mana value 2 or less (aim for 3+).`;
      flags.push({
        kind: 'missing-early-plays',
        title: 'Missing early plays',
        detail,
      });
    }

    // 2. Shaky splash or stretched mana sources (including double-pip traps and off-color hybrid pips)
    const splashProblems: string[] = [];
    for (const color of splashColors) {
      const demand = fixedDemand.get(color) ?? 0;
      if (demand === 0) continue;
      const src = sources.get(color) ?? 0;
      const maxP = maxPips.get(color) ?? 1;
      const required = splashRequiredSources(maxP);
      if (src < required) {
        if (!shakyColors.includes(color)) shakyColors.push(color);
        if (maxP >= 2) {
          const offender = chosenSpells.find((spell) => cardFixedPips(spell)[color] >= maxP);
          const offenderLabel = offender === undefined ? `${String(maxP)}-pip card` : offender.name;
          splashProblems.push(
            `${COLOR_NAME[color]} double-pip splash (${offenderLabel} needs ${String(maxP)} pips on ${String(src)} source${src === 1 ? '' : 's'})`,
          );
        } else {
          splashProblems.push(
            `${COLOR_NAME[color]} splash (${String(demand)} card${demand === 1 ? '' : 's'} on ${String(src)} source${src === 1 ? '' : 's'})`,
          );
        }
      }
    }

    // Check off-color hybrid-only splash spells whose colors are not already flagged via fixed demand.
    const checkedHybridKeys = new Set<string>();
    for (const spell of chosenSpells) {
      const offPairs = cardHybridPips(spell).filter(
        ([first, second]) => !mainSet.has(first) && !mainSet.has(second),
      );
      if (offPairs.length === 0) continue;
      const pairCounts = new Map<string, { readonly pair: readonly [Color, Color]; count: number }>();
      for (const [first, second] of offPairs) {
        const key = `${first}/${second}`;
        const existing = pairCounts.get(key);
        if (existing === undefined) pairCounts.set(key, { pair: [first, second], count: 1 });
        else existing.count += 1;
      }
      for (const [key, entry] of pairCounts) {
        if (checkedHybridKeys.has(key)) continue;
        const [first, second] = entry.pair;
        const src = countPairSources(first, second, input.basicsByColor, allManaSources);
        const required = splashRequiredSources(entry.count);
        if (src < required) {
          checkedHybridKeys.add(key);
          if (!shakyColors.includes(first)) shakyColors.push(first);
          if (!shakyColors.includes(second)) shakyColors.push(second);
          const firstFlaggedEnough =
            (fixedDemand.get(first) ?? 0) > 0 &&
            (sources.get(first) ?? 0) < splashRequiredSources(maxPips.get(first) ?? 1) &&
            (maxPips.get(first) ?? 1) >= entry.count;
          const secondFlaggedEnough =
            (fixedDemand.get(second) ?? 0) > 0 &&
            (sources.get(second) ?? 0) < splashRequiredSources(maxPips.get(second) ?? 1) &&
            (maxPips.get(second) ?? 1) >= entry.count;
          if (!firstFlaggedEnough && !secondFlaggedEnough) {
            splashProblems.push(
              entry.count >= 2
                ? `${COLOR_NAME[first]}/${COLOR_NAME[second]} double-pip splash (${spell.name} needs ${String(entry.count)} pips on ${String(src)} source${src === 1 ? '' : 's'})`
                : `${COLOR_NAME[first]}/${COLOR_NAME[second]} splash (${spell.name} on ${String(src)} source${src === 1 ? '' : 's'})`,
            );
          }
        }
      }
    }

    if (splashProblems.length === 0) {
      for (const color of mainColors) {
        const demand = fixedDemand.get(color) ?? 0;
        const src = sources.get(color) ?? 0;
        const pipReq = (maxPips.get(color) ?? 1) >= 2 ? 6 : 4;
        const required = Math.max(demand >= 8 ? 7 : demand >= 5 ? 6 : 4, pipReq);
        if (src < required) {
          shakyColors.push(color);
          splashProblems.push(
            `${COLOR_NAME[color]} (${String(demand)} cards on ${String(src)} source${src === 1 ? '' : 's'})`,
          );
        }
      }
    }
    if (splashProblems.length > 0) {
      flags.push({
        kind: 'shaky-splash-sources',
        title: splashColors.some((color) => shakyColors.includes(color))
          ? 'Shaky splash sources'
          : 'Stretched mana sources',
        detail: `${splashProblems.slice(0, 2).join('; ')} — add fixing or trim stretched cards.`,
      });
    }

    // 3. Low creature count
    if (creaturesCount < 12) {
      flags.push({
        kind: 'low-creature-count',
        title: 'Low creature count',
        detail: `Only ${String(creaturesCount)} creature${creaturesCount === 1 ? '' : 's'} in deck (40-card builds usually want 13–17).`,
      });
    }

    // 4. Low payoff / top-end density (only if we still have a slot in the 3-flag cap)
    if (flags.length < MAX_WEAKNESS_FLAGS) {
      const ratedSpells = chosenSpells.filter((card) => card.rating !== null);
      const strongPayoffs = ratedSpells.filter((card) => (card.rating ?? 0) >= 3.4);
      const topEndCreatures = chosenSpells.filter((card) => card.isCreature && card.manaValue >= 4);
      const isMainColorCard = (card: LastCutsCard): boolean => {
        const fixed = cardFixedPips(card);
        const hybrids = cardHybridPips(card);
        return (
          MANA_COLORS.every((color) => fixed[color] === 0 || mainSet.has(color)) &&
          hybrids.every(([first, second]) => mainSet.has(first) || mainSet.has(second))
        );
      };
      const hasHigherLeftoverPayoff = input.leftovers.some(
        (card) =>
          !card.isLand &&
          isMainColorCard(card) &&
          ((card.rating !== null && card.rating >= 3.4) || (card.isCreature && card.manaValue >= 4)),
      );
      if (
        (ratedSpells.length >= 10 && strongPayoffs.length < 3 && hasHigherLeftoverPayoff) ||
        (ratedSpells.length < 10 && topEndCreatures.length < 2 && hasHigherLeftoverPayoff)
      ) {
        flags.push({
          kind: 'low-payoff-count',
          title: 'Low payoff density',
          detail:
            ratedSpells.length >= 10
              ? `Only ${String(strongPayoffs.length)} high-rated payoff${strongPayoffs.length === 1 ? '' : 's'} in the main deck while on-color upgrades sit in leftovers.`
              : `Only ${String(topEndCreatures.length)} top-end creature${topEndCreatures.length === 1 ? '' : 's'} (MV 4+) to close games.`,
        });
      }
    }
  }

  // Concrete leftover swap shortlists opening directly into Compare a swap (issue 699).
  const swaps: LeftoverSwapSuggestion[] = [];
  if (spellsCount >= 7 && cardsInDeck >= 7 && input.leftovers.length > 0) {
    const cuttableSpells = chosenSpells.filter((card) => card.appliable !== false);
    const seenPairs = new Set<string>();
    const usedInIds = new Set<string>();
    const usedOutIds = new Set<string>();
    const shakySet = new Set<Color>(shakyColors);

    const addSwap = (suggestion: LeftoverSwapSuggestion): boolean => {
      if (swaps.length >= MAX_SWAP_SHORTLIST) return false;
      const pairKey = `${suggestion.outId}->${suggestion.inId}`;
      if (seenPairs.has(pairKey) || usedInIds.has(suggestion.inId)) return false;
      seenPairs.add(pairKey);
      usedInIds.add(suggestion.inId);
      usedOutIds.add(suggestion.outId);
      swaps.push(suggestion);
      return true;
    };

    const isOnMainColors = (card: LastCutsCard): boolean => {
      const fixed = cardFixedPips(card);
      const hybrids = cardHybridPips(card);
      return (
        MANA_COLORS.every((color) => fixed[color] === 0 || mainSet.has(color)) &&
        hybrids.every(([first, second]) => mainSet.has(first) || mainSet.has(second))
      );
    };

    const isSplashSpell = (card: LastCutsCard): boolean => {
      const fixed = cardFixedPips(card);
      if (MANA_COLORS.some((color) => fixed[color] > 0 && splashSet.has(color))) return true;
      return cardHybridPips(card).some(([first, second]) => !mainSet.has(first) && !mainSet.has(second));
    };

    const isShakySplashSpell = (card: LastCutsCard): boolean => {
      const fixed = cardFixedPips(card);
      if (MANA_COLORS.some((color) => fixed[color] > 0 && splashSet.has(color) && shakySet.has(color))) {
        return true;
      }
      return cardHybridPips(card).some(
        ([first, second]) =>
          !mainSet.has(first) && !mainSet.has(second) && (shakySet.has(first) || shakySet.has(second)),
      );
    };

    const wouldWorsenSplash = (outCard: LastCutsCard, inCard: LastCutsCard | null): boolean => {
      if (!isManaFixerCard(outCard) && !outCard.isLand) return false;
      for (const color of splashColors) {
        if (!outCard.produces.includes(color)) continue;
        if (inCard !== null && inCard.produces.includes(color)) continue;
        const current = sources.get(color) ?? 0;
        const required = splashRequiredSources(maxPips.get(color) ?? 1);
        if (current - 1 < required) return true;
      }
      return false;
    };

    const needsEarly = flags.some((flag) => flag.kind === 'missing-early-plays');
    const needsCreatures = flags.some((flag) => flag.kind === 'low-creature-count');

    const weaknessBonus = (card: LastCutsCard): number => {
      let bonus = 0;
      if (needsEarly && card.manaValue <= 2) bonus += card.isCreature ? 0.35 : 0.15;
      if (needsCreatures && card.isCreature) bonus += 0.25;
      return bonus;
    };

    const onColorLeftoverSpells = input.leftovers
      .filter((card) => !card.isLand && card.appliable !== false && isOnMainColors(card))
      .sort(compareCardsStrongestFirst);

    const weakestCut = (
      predicate: (card: LastCutsCard) => boolean,
      incoming: LastCutsCard | null = null,
    ): LastCutsCard | null => {
      const candidates = cuttableSpells
        .filter(
          (card) =>
            predicate(card) &&
            !usedOutIds.has(card.id) &&
            (incoming === null || card.name !== incoming.name) &&
            !wouldWorsenSplash(card, incoming),
        )
        .sort(compareCardsWeakestFirst);
      return (
        candidates[0] ??
        cuttableSpells
          .filter(
            (card) =>
              predicate(card) &&
              (incoming === null || card.name !== incoming.name) &&
              !wouldWorsenSplash(card, incoming),
          )
          .sort(compareCardsWeakestFirst)[0] ??
        null
      );
    };

    // Swap A: Fix shaky splash sources with a leftover fixing land/fixer or by cutting a risky splash spell.
    if (shakyColors.length > 0) {
      const fixingLand = input.leftovers
        .filter(
          (card) =>
            card.isLand && card.appliable !== false && card.produces.some((color) => shakySet.has(color)),
        )
        .sort((left, right) => {
          const leftShaky = left.produces.filter((color) => shakySet.has(color)).length;
          const rightShaky = right.produces.filter((color) => shakySet.has(color)).length;
          if (rightShaky !== leftShaky) return rightShaky - leftShaky;
          const leftMain = left.produces.filter((color) => mainSet.has(color)).length;
          const rightMain = right.produces.filter((color) => mainSet.has(color)).length;
          return (
            rightMain - leftMain || left.name.localeCompare(right.name) || left.id.localeCompare(right.id)
          );
        })[0];
      const abundantBasicColor = [...mainColors].sort(
        (left, right) =>
          input.basicsByColor[right] - input.basicsByColor[left] ||
          MANA_COLORS.indexOf(left) - MANA_COLORS.indexOf(right),
      )[0];
      let addedFixingLandSwap = false;
      if (
        fixingLand !== undefined &&
        abundantBasicColor !== undefined &&
        input.basicsByColor[abundantBasicColor] >= 2
      ) {
        const covered = fixingLand.produces.filter((color) => shakySet.has(color));
        addedFixingLandSwap = addSwap({
          outId: input.basicIdOf(abundantBasicColor),
          outName: input.basicNameOf(abundantBasicColor),
          inId: fixingLand.id,
          inName: fixingLand.name,
          tag: 'mana',
          reason: `Adds a ${colorSummary(covered)} source for shaky mana`,
        });
      }

      const splashCutCandidates = cuttableSpells
        .filter(
          (card) =>
            !usedOutIds.has(card.id) &&
            (isShakySplashSpell(card) || isSplashSpell(card)) &&
            !wouldWorsenSplash(card, null),
        )
        .sort((left, right) => {
          const leftTrap = doublePipTrapFor(left) !== null ? 1 : 0;
          const rightTrap = doublePipTrapFor(right) !== null ? 1 : 0;
          if (rightTrap !== leftTrap) return rightTrap - leftTrap;
          const leftShaky = isShakySplashSpell(left) ? 1 : 0;
          const rightShaky = isShakySplashSpell(right) ? 1 : 0;
          if (rightShaky !== leftShaky) return rightShaky - leftShaky;
          return compareCardsWeakestFirst(left, right);
        });
      const weakSplashSpell = splashCutCandidates[0] ?? null;
      const cleanReplacement = [...onColorLeftoverSpells]
        .filter((card) => !usedInIds.has(card.id) && (card.rating === null || card.rating >= 1.8))
        .sort(
          (left, right) =>
            cardScore(right) + weaknessBonus(right) - (cardScore(left) + weaknessBonus(left)) ||
            left.manaValue - right.manaValue ||
            left.name.localeCompare(right.name),
        )[0];

      if (weakSplashSpell !== null && cleanReplacement !== undefined) {
        const trap = doublePipTrapFor(weakSplashSpell);
        const splashFixedColor = splashColors.find((color) => cardFixedPips(weakSplashSpell)[color] > 0);
        const reason =
          trap !== null
            ? `Cuts ${String(trap.pipCount)}-${trap.colorLabel} splash (${String(trap.sourceCount)} source${trap.sourceCount === 1 ? '' : 's'}) for on-color play`
            : weakSplashSpell.rating !== null &&
                cleanReplacement.rating !== null &&
                cleanReplacement.rating >= weakSplashSpell.rating + 0.25
              ? `Cuts shaky ${splashFixedColor === undefined ? 'splash' : COLOR_NAME[splashFixedColor]} card (+${(cleanReplacement.rating - weakSplashSpell.rating).toFixed(1)} on-color)`
              : `Replaces a stretched splash card with an on-color play`;
        addSwap({
          outId: weakSplashSpell.id,
          outName: weakSplashSpell.name,
          inId: cleanReplacement.id,
          inName: cleanReplacement.name,
          tag: 'mana',
          reason,
        });
      } else if (weakSplashSpell !== null) {
        const trap = doublePipTrapFor(weakSplashSpell);
        const trapColor = splashColors.find(
          (color) => cardFixedPips(weakSplashSpell)[color] >= 2 && (sources.get(color) ?? 0) >= 3,
        );
        if (trap !== null && trapColor !== undefined) {
          const singlePipFallback = input.leftovers
            .filter(
              (card) =>
                !card.isLand &&
                card.appliable !== false &&
                !usedInIds.has(card.id) &&
                card.name !== weakSplashSpell.name &&
                cardFixedPips(card)[trapColor] === 1 &&
                MANA_COLORS.every(
                  (color) => cardFixedPips(card)[color] === 0 || mainSet.has(color) || color === trapColor,
                ) &&
                (card.rating === null || card.rating >= 2.0),
            )
            .sort(compareCardsStrongestFirst)[0];
          if (singlePipFallback !== undefined) {
            addSwap({
              outId: weakSplashSpell.id,
              outName: weakSplashSpell.name,
              inId: singlePipFallback.id,
              inName: singlePipFallback.name,
              tag: 'mana',
              reason: `Trades ${String(trap.pipCount)}-${trap.colorLabel} splash for single-pip ${COLOR_NAME[trapColor]}`,
            });
          }
        }
      }

      if (!addedFixingLandSwap) {
        const leftoverFixer = onColorLeftoverSpells.find(
          (card) =>
            !usedInIds.has(card.id) &&
            isManaFixerCard(card) &&
            card.produces.some((color) => shakySet.has(color)),
        );
        if (leftoverFixer !== undefined) {
          const fixerCut = weakestCut((card) => !isManaFixerCard(card), leftoverFixer);
          if (fixerCut !== null && cardScore(fixerCut) < 3.4) {
            const covered = leftoverFixer.produces.filter((color) => shakySet.has(color));
            addSwap({
              outId: fixerCut.id,
              outName: fixerCut.name,
              inId: leftoverFixer.id,
              inName: leftoverFixer.name,
              tag: 'mana',
              reason: `Adds ${colorSummary(covered)} fixer for shaky mana`,
            });
          }
        }
      }
    }

    // Swap B: Fill missing early plays by trading a clunky top-end or filler slot for an on-color MV <= 2 play.
    if (needsEarly) {
      const earlyIn = onColorLeftoverSpells
        .filter((card) => card.manaValue <= 2 && !usedInIds.has(card.id))
        .sort(
          (left, right) =>
            Number(right.isCreature) - Number(left.isCreature) || compareCardsStrongestFirst(left, right),
        )[0];
      const clunkyOut =
        earlyIn === undefined
          ? null
          : (weakestCut((card) => card.manaValue >= 5 && cardScore(card) < 3.4, earlyIn) ??
            weakestCut((card) => card.manaValue >= 4 && cardScore(card) < 3.4, earlyIn) ??
            weakestCut((card) => card.rating !== null && card.rating <= 1.5, earlyIn) ??
            weakestCut((card) => card.manaValue >= 3, earlyIn));
      if (
        earlyIn !== undefined &&
        clunkyOut !== null &&
        earlyIn.id !== clunkyOut.id &&
        (earlyIn.rating === null ||
          earlyIn.rating >= 1.8 ||
          cardScore(earlyIn) > cardScore(clunkyOut) + 0.25) &&
        cardScore(earlyIn) >= cardScore(clunkyOut) - 0.85
      ) {
        const playWord = earlyIn.isCreature ? 'creature' : 'play';
        const reason =
          earlyIn.rating !== null && clunkyOut.rating !== null
            ? earlyIn.rating >= clunkyOut.rating + 0.25
              ? `Adds MV ${String(earlyIn.manaValue)} ${playWord} over MV ${String(clunkyOut.manaValue)} (+${(earlyIn.rating - clunkyOut.rating).toFixed(1)}: ${earlyIn.rating.toFixed(1)} vs ${clunkyOut.rating.toFixed(1)}/5)`
              : `Adds early MV ${String(earlyIn.manaValue)} ${playWord} over MV ${String(clunkyOut.manaValue)} (${earlyIn.rating.toFixed(1)} vs ${clunkyOut.rating.toFixed(1)}/5)`
            : `Adds an early MV ${String(earlyIn.manaValue)} ${playWord} over a MV ${String(clunkyOut.manaValue)} slot`;
        addSwap({
          outId: clunkyOut.id,
          outName: clunkyOut.name,
          inId: earlyIn.id,
          inName: earlyIn.name,
          tag: 'curve',
          reason,
        });
      }
    }

    // Swap C: Raise creature count by bringing in an on-color leftover creature for a weak noncreature.
    if (needsCreatures) {
      const creatureIn = onColorLeftoverSpells
        .filter((card) => card.isCreature && !usedInIds.has(card.id))
        .sort(
          (left, right) =>
            cardScore(right) +
              (needsEarly && right.manaValue <= 2 ? 0.35 : 0) -
              (cardScore(left) + (needsEarly && left.manaValue <= 2 ? 0.35 : 0)) ||
            compareCardsStrongestFirst(left, right),
        )[0];
      const noncreatureOut =
        creatureIn === undefined ? null : weakestCut((card) => !card.isCreature, creatureIn);
      if (
        creatureIn !== undefined &&
        noncreatureOut !== null &&
        creatureIn.id !== noncreatureOut.id &&
        (creatureIn.rating === null ||
          creatureIn.rating >= 1.8 ||
          cardScore(creatureIn) > cardScore(noncreatureOut) + 0.25) &&
        cardScore(creatureIn) >= cardScore(noncreatureOut) - 0.6
      ) {
        const reason =
          creatureIn.rating !== null && noncreatureOut.rating !== null
            ? creatureIn.rating >= noncreatureOut.rating + 0.25
              ? `Adds MV ${String(creatureIn.manaValue)} creature over noncreature (+${(creatureIn.rating - noncreatureOut.rating).toFixed(1)}: ${creatureIn.rating.toFixed(1)} vs ${noncreatureOut.rating.toFixed(1)}/5)`
              : `Adds on-color creature (MV ${String(creatureIn.manaValue)}, ${creatureIn.rating.toFixed(1)} vs ${noncreatureOut.rating.toFixed(1)}/5)`
            : `Adds an on-color creature (MV ${String(creatureIn.manaValue)}) to bolster board presence`;
        addSwap({
          outId: noncreatureOut.id,
          outName: noncreatureOut.name,
          inId: creatureIn.id,
          inName: creatureIn.name,
          tag: 'creatures',
          reason,
        });
      }
    }

    // Swap D: Fill remaining shortlist slots with concrete bomb-over-filler, double-pip trap cuts, or curve/strength upgrades.
    const rankedCuts = [...cuttableSpells].sort((left, right) => {
      const leftTrap = doublePipTrapFor(left) !== null ? 1 : 0;
      const rightTrap = doublePipTrapFor(right) !== null ? 1 : 0;
      if (rightTrap !== leftTrap) return rightTrap - leftTrap;
      return compareCardsWeakestFirst(left, right);
    });
    for (const candidateIn of onColorLeftoverSpells) {
      if (swaps.length >= MAX_SWAP_SHORTLIST) break;
      if (usedInIds.has(candidateIn.id)) continue;
      const cutOut = rankedCuts.find(
        (card) =>
          !usedOutIds.has(card.id) && card.name !== candidateIn.name && !wouldWorsenSplash(card, candidateIn),
      );
      if (cutOut === undefined) break;
      const trap = doublePipTrapFor(cutOut);
      const inScore = cardScore(candidateIn);
      const outScore = cardScore(cutOut);
      // Avoid suggesting clear downgrades unless fixing an uncastable double-pip splash trap.
      if (trap === null) {
        if (
          candidateIn.rating !== null &&
          cutOut.rating !== null &&
          candidateIn.rating < cutOut.rating - 0.25
        ) {
          continue;
        }
        if (inScore < outScore - 0.15) continue;
      }
      const reason =
        trap !== null
          ? `Cuts ${String(trap.pipCount)}-${trap.colorLabel} splash (${String(trap.sourceCount)} source${trap.sourceCount === 1 ? '' : 's'}) for on-color play`
          : formatRatedUpgradeReason(candidateIn, cutOut);
      addSwap({
        outId: cutOut.id,
        outName: cutOut.name,
        inId: candidateIn.id,
        inName: candidateIn.name,
        tag:
          trap !== null
            ? 'mana'
            : candidateIn.manaValue < cutOut.manaValue && candidateIn.manaValue <= 2
              ? 'curve'
              : 'strength',
        reason,
      });
    }
  }

  return {
    cardsInDeck,
    targetDeckSize,
    delta,
    spellsCount,
    creaturesCount,
    earlySpellsCount,
    landsCount,
    mainColors,
    splashColors,
    flags: flags.slice(0, MAX_WEAKNESS_FLAGS),
    swaps: swaps.slice(0, MAX_SWAP_SHORTLIST),
  };
}
