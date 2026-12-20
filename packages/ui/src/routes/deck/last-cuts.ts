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
  /** For lands: colors of mana this land can produce. */
  readonly produces: readonly Color[];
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

function pipCount(card: LastCutsCard, color: Color): number {
  if (card.pips !== undefined) {
    const explicit = card.pips[color];
    if (explicit !== undefined) return explicit;
  }
  return card.colors.includes(color) ? 1 : 0;
}

function cardScore(card: LastCutsCard): number {
  if (card.rating !== null) return card.rating;
  // Conservative neutral fallback when a set has no staged ratings.
  const base = card.isCreature ? 2.55 : 2.35;
  if (card.manaValue <= 2) return base + 0.1;
  if (card.manaValue >= 6) return base - 0.15;
  return base;
}

function colorSummary(colors: readonly Color[]): string {
  return colors.map((color) => COLOR_NAME[color]).join('/');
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
  const landsCount = totalBasics + allLands.length;
  const spellsCount = chosenSpells.length;
  const cardsInDeck = spellsCount + landsCount;
  const delta = cardsInDeck - targetDeckSize;
  const creaturesCount = chosenSpells.filter((card) => card.isCreature).length;
  const earlySpellsCount = chosenSpells.filter((card) => card.manaValue <= 2).length;
  const earlyCreaturesCount = chosenSpells.filter((card) => card.isCreature && card.manaValue <= 2).length;

  // Color demand and mana source counts across all lands in deck.
  const spellDemand = new Map<Color, number>();
  const maxPips = new Map<Color, number>();
  const sources = new Map<Color, number>();
  for (const color of MANA_COLORS) {
    spellDemand.set(color, 0);
    maxPips.set(color, 0);
    sources.set(color, Math.max(0, input.basicsByColor[color]));
  }
  for (const spell of chosenSpells) {
    for (const color of spell.colors) {
      spellDemand.set(color, (spellDemand.get(color) ?? 0) + 1);
      const pips = pipCount(spell, color);
      if (pips > (maxPips.get(color) ?? 0)) maxPips.set(color, pips);
    }
  }
  for (const land of allLands) {
    for (const color of land.produces) {
      sources.set(color, (sources.get(color) ?? 0) + 1);
    }
  }

  const activeColors = MANA_COLORS.filter((color) => (spellDemand.get(color) ?? 0) > 0).sort(
    (left, right) =>
      (spellDemand.get(right) ?? 0) - (spellDemand.get(left) ?? 0) ||
      MANA_COLORS.indexOf(left) - MANA_COLORS.indexOf(right),
  );
  const mainColors = activeColors.slice(0, 2);
  const mainSet = new Set<Color>(mainColors);
  const splashColors = activeColors.slice(2);
  const splashSet = new Set<Color>(splashColors);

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

    // 2. Shaky splash or stretched mana sources
    const splashProblems: string[] = [];
    for (const color of splashColors) {
      const demand = spellDemand.get(color) ?? 0;
      const src = sources.get(color) ?? 0;
      const required = (maxPips.get(color) ?? 1) >= 2 ? 4 : 3;
      if (src < required) {
        shakyColors.push(color);
        splashProblems.push(
          `${COLOR_NAME[color]} splash (${String(demand)} card${demand === 1 ? '' : 's'} on ${String(src)} source${src === 1 ? '' : 's'})`,
        );
      }
    }
    if (splashProblems.length === 0) {
      for (const color of mainColors) {
        const demand = spellDemand.get(color) ?? 0;
        const src = sources.get(color) ?? 0;
        const required = demand >= 8 ? 7 : demand >= 5 ? 6 : 4;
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
      const hasHigherLeftoverPayoff = input.leftovers.some(
        (card) =>
          !card.isLand &&
          card.colors.every((color) => mainSet.has(color)) &&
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

    const addSwap = (suggestion: LeftoverSwapSuggestion): void => {
      if (swaps.length >= MAX_SWAP_SHORTLIST) return;
      const pairKey = `${suggestion.outId}->${suggestion.inId}`;
      if (seenPairs.has(pairKey) || usedInIds.has(suggestion.inId)) return;
      seenPairs.add(pairKey);
      usedInIds.add(suggestion.inId);
      usedOutIds.add(suggestion.outId);
      swaps.push(suggestion);
    };

    const isOnMainColors = (card: LastCutsCard): boolean =>
      card.colors.length === 0 || card.colors.every((color) => mainSet.has(color));

    const onColorLeftoverSpells = input.leftovers
      .filter((card) => !card.isLand && card.appliable !== false && isOnMainColors(card))
      .sort((left, right) => cardScore(right) - cardScore(left) || left.manaValue - right.manaValue);

    const weakestCut = (predicate: (card: LastCutsCard) => boolean): LastCutsCard | null => {
      const candidates = cuttableSpells
        .filter((card) => predicate(card) && !usedOutIds.has(card.id))
        .sort((left, right) => cardScore(left) - cardScore(right) || right.manaValue - left.manaValue);
      return (
        candidates[0] ??
        cuttableSpells.filter(predicate).sort((a, b) => cardScore(a) - cardScore(b))[0] ??
        null
      );
    };

    // Swap A: Fix shaky splash sources with a leftover fixing land or by cutting a weak splash spell.
    if (shakyColors.length > 0) {
      const fixingLand = input.leftovers.find(
        (card) =>
          card.isLand &&
          card.appliable !== false &&
          card.produces.some((color) => shakyColors.includes(color)),
      );
      const abundantBasicColor = [...mainColors].sort(
        (left, right) => input.basicsByColor[right] - input.basicsByColor[left],
      )[0];
      if (
        fixingLand !== undefined &&
        abundantBasicColor !== undefined &&
        input.basicsByColor[abundantBasicColor] >= 2
      ) {
        const covered = fixingLand.produces.filter((color) => shakyColors.includes(color));
        addSwap({
          outId: input.basicIdOf(abundantBasicColor),
          outName: input.basicNameOf(abundantBasicColor),
          inId: fixingLand.id,
          inName: fixingLand.name,
          tag: 'mana',
          reason: `Adds a ${colorSummary(covered)} source for shaky mana`,
        });
      }

      const weakSplashSpell = weakestCut((card) => card.colors.some((color) => splashSet.has(color)));
      const cleanReplacement = onColorLeftoverSpells.find((card) => !usedInIds.has(card.id));
      if (weakSplashSpell !== null && cleanReplacement !== undefined) {
        addSwap({
          outId: weakSplashSpell.id,
          outName: weakSplashSpell.name,
          inId: cleanReplacement.id,
          inName: cleanReplacement.name,
          tag: 'mana',
          reason: `Replaces a stretched splash card with an on-color play`,
        });
      }
    }

    // Swap B: Fill missing early plays by trading a clunky top-end slot for an on-color MV <= 2 leftover.
    if (flags.some((flag) => flag.kind === 'missing-early-plays')) {
      const earlyIn = onColorLeftoverSpells
        .filter((card) => card.manaValue <= 2 && !usedInIds.has(card.id))
        .sort(
          (left, right) =>
            Number(right.isCreature) - Number(left.isCreature) || cardScore(right) - cardScore(left),
        )[0];
      const clunkyOut =
        weakestCut((card) => card.manaValue >= 4) ?? weakestCut((card) => card.manaValue >= 3);
      if (earlyIn !== undefined && clunkyOut !== null && earlyIn.id !== clunkyOut.id) {
        addSwap({
          outId: clunkyOut.id,
          outName: clunkyOut.name,
          inId: earlyIn.id,
          inName: earlyIn.name,
          tag: 'curve',
          reason: `Adds an early MV ${String(earlyIn.manaValue)} play over a MV ${String(clunkyOut.manaValue)} slot`,
        });
      }
    }

    // Swap C: Raise creature count by bringing in an on-color leftover creature for a weak noncreature.
    if (flags.some((flag) => flag.kind === 'low-creature-count')) {
      const creatureIn = onColorLeftoverSpells.find((card) => card.isCreature && !usedInIds.has(card.id));
      const noncreatureOut = weakestCut((card) => !card.isCreature);
      if (creatureIn !== undefined && noncreatureOut !== null && creatureIn.id !== noncreatureOut.id) {
        addSwap({
          outId: noncreatureOut.id,
          outName: noncreatureOut.name,
          inId: creatureIn.id,
          inName: creatureIn.name,
          tag: 'creatures',
          reason: `Adds an on-color creature (MV ${String(creatureIn.manaValue)}) to bolster board presence`,
        });
      }
    }

    // Swap D: Fill remaining shortlist slots with concrete format-strength / curve upgrades on-color.
    const rankedCuts = [...cuttableSpells].sort(
      (left, right) => cardScore(left) - cardScore(right) || right.manaValue - left.manaValue,
    );
    for (const candidateIn of onColorLeftoverSpells) {
      if (swaps.length >= MAX_SWAP_SHORTLIST) break;
      if (usedInIds.has(candidateIn.id)) continue;
      const cutOut = rankedCuts.find((card) => !usedOutIds.has(card.id) && card.name !== candidateIn.name);
      if (cutOut === undefined) break;
      const inScore = cardScore(candidateIn);
      const outScore = cardScore(cutOut);
      // Avoid suggesting pure downgrades unless the deck has very few suggestions yet and the card is close in score.
      if (swaps.length > 0 && inScore < outScore - 0.15) continue;
      const reason =
        candidateIn.rating !== null && cutOut.rating !== null && candidateIn.rating >= cutOut.rating + 0.25
          ? `Higher format strength (${candidateIn.rating.toFixed(1)}/5 vs ${cutOut.rating.toFixed(1)}/5)`
          : candidateIn.manaValue < cutOut.manaValue
            ? `Lowers curve (MV ${String(candidateIn.manaValue)} vs ${String(cutOut.manaValue)}) on-color`
            : candidateIn.isCreature && !cutOut.isCreature
              ? `Swaps a spell for an on-color creature (MV ${String(candidateIn.manaValue)})`
              : `Close on-color alternative worth testing in opening hands`;
      addSwap({
        outId: cutOut.id,
        outName: cutOut.name,
        inId: candidateIn.id,
        inName: candidateIn.name,
        tag: candidateIn.manaValue < cutOut.manaValue && candidateIn.manaValue <= 2 ? 'curve' : 'strength',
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
