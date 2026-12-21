/**
 * Sealed deckbuilding state.
 *
 * A pool is a list of cards, and identity within it is the *index*, not the
 * card id: six boosters routinely open the same common three times, and three
 * copies of one card are three separate things a builder includes or cuts
 * independently. Everything here therefore selects by index.
 *
 * The division of labor is the project's ZFC line, and it runs through the mana
 * base as well as the spells. Which cards to play is judgment and belongs to the
 * person; `@mtg/deckbuild` supplies a suggestion they can take or ignore. Which
 * basics back those cards up is the same kind of decision — a splash is paid for
 * in consistency, and how much is worth paying is not a sum — so it is offered
 * the same way. `deckFor` apportions a base from the picks until the person
 * counts one out; from then on theirs stands, and `resuggestBasics` gives the
 * computed one back exactly as `resuggest` gives back the suggested spells.
 *
 * What is never asked of them is the arithmetic underneath: what a base
 * supports, and which colors it leaves short. That stays in `buildFromSpells`.
 */
import type { Card, Color } from '@mtg/dsl';
import { isLand } from '@mtg/dsl';
import { buildDeck, buildFromSpells, foilPositions, openCollatedPool, openSealedPool } from '@mtg/deckbuild';
import type { BasicLandCounts, ManualDeck, PackCollation, SealedPool } from '@mtg/deckbuild';
import { ratingValueOf } from '@mtg/draft-export';
import { communityRatingsForSet } from '../../lab/community-ratings';
import { seventeenLandsRatingsByNameFor } from '../../lab/seventeen-lands-ratings';
import { tallyNames } from '../deck/deck-diff';
import type { Tally } from '../deck/deck-diff';

export interface SealedBuild {
  readonly pool: readonly Card[];
  /** Pool indices the builder has included, ascending. */
  readonly chosen: readonly number[];
  /** The basics the builder counted out, or null while the computed base stands. */
  readonly basics: BasicLandCounts | null;
  /**
   * The set the pool was opened from, which is what backs its mana base.
   *
   * A pool is six boosters and a set is the printing behind them, and the
   * difference is `mtg-aqxi.9`: the mana base is built by looking for a printed
   * Swamp, and looking in six boosters finds one or does not depending on the
   * seed. When it does not, the builder mints `m11-swamp`, the art manifest is
   * keyed by the set's `m11-238`, and the board draws a pending frame on every
   * Swamp for the whole game. So the build carries the set and hands it to
   * `@mtg/deckbuild` rather than letting the pool stand in for it.
   *
   * `null` for a build whose caller has no set to name, which falls back to the
   * pool exactly as before.
   */
  readonly set: readonly Card[] | null;
  /**
   * Pool positions dealt off a foil sheet, or `null` where the pool cannot say.
   *
   * Positions rather than cards, for the reason the whole module indexes by
   * position: a foil and an ordinary copy of one card are the same `Card`, and
   * the difference between them is entirely which slot dealt them. That is what
   * `mtg-11yd` settled and what a `foil` field on the card would have thrown
   * away.
   *
   * `null` is not "no foils here". `@mtg/deckbuild`'s `foilPositions` declines
   * for a rarity recipe, which has no foil slot to deal off, and for a collation
   * that never stated the flag, and a surface has to tell those apart from an
   * empty list: a pool that took no measurement is not a pool to draw a
   * foil-versus-ordinary distinction on. A remote room's pool arrives as cards
   * with no provenance behind them and is `null` for the first reason.
   */
  readonly foils: readonly number[] | null;
}

export interface OpenSealedOptions {
  /**
   * The printing's own sheets, when the staged document carried them.
   *
   * Without it the pool is dealt from what the card list prints, which is all a
   * generated set can offer and is the wrong pack for a real printing: M11 opens
   * a basic, ten commons, three uncommons and a rare-or-mythic, sometimes
   * swapping a common for a foil, and it weights its rare sheet card by card.
   * `@mtg/deckbuild`'s `collation.ts` argues the split; the decision to use one
   * or the other is made here, once, on whether the document said.
   */
  readonly collation?: PackCollation;
}

/** Opens a pool and returns it alongside the builder's suggested 23 spells. */
export function openSealed(set: readonly Card[], seed: string, options: OpenSealedOptions = {}): SealedBuild {
  const pool: SealedPool =
    options.collation === undefined
      ? openSealedPool(set, { seed })
      : openCollatedPool(set, options.collation, { seed, colorsOf: (card) => card.colors });
  return {
    pool: pool.cards,
    chosen: suggestSelection(pool.cards, set),
    basics: null,
    set,
    foils: foilPositions(pool.provenance),
  };
}

const EXTERNAL_RATINGS_CACHE = new Map<string, ReadonlyMap<string, number> | null>();

/**
 * Resolves calibrated 0-5 Limited ratings keyed by lowercase card name for
 * `setCode`, preferring staged 17Lands data and falling back to staged
 * community Limited ratings (`communityRatingsForSet`).
 */
export function externalRatingsForSet(setCode: string): ReadonlyMap<string, number> | undefined {
  const code = setCode.trim().toUpperCase();
  if (code.length === 0) return undefined;
  const cached = EXTERNAL_RATINGS_CACHE.get(code);
  if (cached !== undefined) return cached ?? undefined;

  const community = communityRatingsForSet(code);
  const seventeenLands = seventeenLandsRatingsByNameFor(code);
  if (community === undefined && seventeenLands === undefined) {
    EXTERNAL_RATINGS_CACHE.set(code, null);
    return undefined;
  }
  if (seventeenLands === undefined) {
    EXTERNAL_RATINGS_CACHE.set(code, community!.byName);
    return community!.byName;
  }

  const merged = new Map<string, number>(community?.byName ?? []);
  for (const [name, rating] of seventeenLands.entries()) {
    merged.set(name, ratingValueOf(rating));
  }
  EXTERNAL_RATINGS_CACHE.set(code, merged);
  return merged;
}

function ratingLookup(map: ReadonlyMap<string, number>, name: string): number | undefined {
  const lower = name.trim().toLowerCase();
  const direct = map.get(lower);
  if (direct !== undefined) return direct;
  const slash = lower.indexOf(' // ');
  if (slash > 0) return map.get(lower.slice(0, slash));
  return undefined;
}

/**
 * Resolves external ratings for a Sealed/Draft pool from its set (or from the
 * pool cards themselves when `set` is null or spans multiple sets like Chaos).
 */
export function externalRatingsForPool(
  pool: readonly Card[],
  set: readonly Card[] | null = null,
): ReadonlyMap<string, number> | undefined {
  const source = set !== null && set.length > 0 ? set : pool;
  const codes = new Set<string>();
  for (const card of source) {
    const code = card.set.code.trim().toUpperCase();
    if (code.length > 0) codes.add(code);
  }
  if (codes.size === 0) return undefined;
  if (codes.size === 1) {
    const [onlyCode] = codes;
    return onlyCode === undefined ? undefined : externalRatingsForSet(onlyCode);
  }

  const merged = new Map<string, number>();
  for (const card of pool) {
    const setRatings = externalRatingsForSet(card.set.code);
    if (setRatings === undefined) continue;
    const rating = ratingLookup(setRatings, card.name);
    if (rating === undefined) continue;
    merged.set(card.name.trim().toLowerCase(), rating);
  }
  return merged.size === 0 ? undefined : merged;
}

/**
 * The indices `buildDeck` would play out of this pool.
 *
 * `buildDeck` returns cards, and a pool with duplicates cannot be matched back
 * by id alone, so copies are consumed greedily: each suggested card claims the
 * lowest pool index of that card not already claimed. Lands the builder
 * synthesized are skipped, since the mana base is a separate choice with its own
 * suggestion rather than part of the selection.
 */
export function suggestSelection(
  pool: readonly Card[],
  set: readonly Card[] | null = null,
): readonly number[] {
  const externalRatings = externalRatingsForPool(pool, set);
  const suggestion = buildDeck(pool, {
    set,
    ...(externalRatings === undefined ? {} : { externalRatings }),
  });
  const taken = new Set<number>();
  for (const spell of suggestion.spells) {
    const index = pool.findIndex((card, at) => !taken.has(at) && card.id === spell.id);
    if (index >= 0) taken.add(index);
  }
  for (const land of suggestion.lands) {
    if (!isLand(land) || land.basicLandType !== undefined) continue;
    const index = pool.findIndex((card, at) => !taken.has(at) && card.id === land.id);
    if (index >= 0) taken.add(index);
  }
  return [...taken].sort((a, b) => a - b);
}

export function toggle(build: SealedBuild, index: number): SealedBuild {
  if (index < 0 || index >= build.pool.length) return build;
  const chosen = build.chosen.includes(index)
    ? build.chosen.filter((entry) => entry !== index)
    : [...build.chosen, index].sort((a, b) => a - b);
  return { ...build, chosen };
}

export function clearSelection(build: SealedBuild): SealedBuild {
  return { ...build, chosen: [], basics: {} };
}

export function resuggest(build: SealedBuild): SealedBuild {
  return { ...build, chosen: suggestSelection(build.pool, build.set) };
}

/**
 * Adds or removes one basic of a color.
 *
 * The first adjustment starts from whatever base is in the deck right now, which
 * on an untouched build is the computed one. Editing a suggestion is the whole
 * gesture — starting from an empty mana base because somebody clicked once would
 * throw away seventeen lands to add one.
 */
export function adjustBasics(build: SealedBuild, color: Color, delta: number): SealedBuild {
  const current = basicsFor(build);
  return { ...build, basics: { ...current, [color]: Math.max(0, current[color] + delta) } };
}

/** Hands the deck back to the computed mana base, the way `resuggest` does spells. */
export function resuggestBasics(build: SealedBuild): SealedBuild {
  return { ...build, basics: null };
}

export interface SealedSwap {
  readonly out:
    { readonly kind: 'pool'; readonly index: number } | { readonly kind: 'basic'; readonly color: Color };
  readonly in:
    { readonly kind: 'pool'; readonly index: number } | { readonly kind: 'basic'; readonly color: Color };
}

/**
 * Applies a 1-for-1 swap atomically so `basics` and `chosen` never race across
 * separate React updates and undo reverts the whole swap in one step.
 */
export function applySealedSwap(build: SealedBuild, swap: SealedSwap): SealedBuild {
  let chosen = build.chosen;
  if (swap.out.kind === 'pool') {
    const outIndex = swap.out.index;
    chosen = chosen.filter((entry) => entry !== outIndex);
  }
  if (swap.in.kind === 'pool' && swap.in.index >= 0 && swap.in.index < build.pool.length) {
    if (!chosen.includes(swap.in.index)) {
      chosen = [...chosen, swap.in.index].sort((a, b) => a - b);
    }
  }
  let basics = build.basics;
  if (swap.out.kind === 'basic' || swap.in.kind === 'basic') {
    const updated: Record<Color, number> = { ...basicsFor(build) };
    if (swap.out.kind === 'basic') {
      updated[swap.out.color] = Math.max(0, updated[swap.out.color] - 1);
    }
    if (swap.in.kind === 'basic') {
      updated[swap.in.color] = updated[swap.in.color] + 1;
    }
    basics = updated;
  }
  return { ...build, chosen, basics };
}

/** The basics in the deck as it stands, chosen or computed, all five colors listed. */
export function basicsFor(build: SealedBuild): Readonly<Record<Color, number>> {
  return deckFor(build).manaBase.landsByColor;
}

export function chosenCards(build: SealedBuild): readonly Card[] {
  return build.chosen.map((index) => build.pool[index]).filter((card): card is Card => card !== undefined);
}

/** The deck the current selection makes, mana base included. */
export function deckFor(build: SealedBuild): ManualDeck {
  const picked = chosenCards(build);
  const spells = picked.filter((card) => !isLand(card));
  const chosenNonbasics = picked.filter((card) => isLand(card) && card.basicLandType === undefined);
  const config = { set: build.set };
  const deck =
    build.basics === null
      ? buildFromSpells(spells, build.pool, config, undefined, chosenNonbasics)
      : buildFromSpells(spells, build.pool, config, build.basics, chosenNonbasics);
  return { ...deck, complete: deck.deck.length >= deck.config.deckSize && deck.excesses.length === 0 };
}

/** The deck by card name, mana base included, which is what undo compares. */
export function sealedTally(build: SealedBuild): Tally {
  return tallyNames(deckFor(build).deck.map((card) => card.name));
}
