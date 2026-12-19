/**
 * Pack Wars (Mini-Master) booster and 30-card deck builder for native DSL sets.
 *
 * Opens one authentic booster (15 cards, reusing `PackCollation` when the set
 * carries one and topping up deterministically if a recipe/stripped collation
 * deals fewer than 15 cards) plus 3 of each basic land from `setBasics(set)`,
 * producing a legal, immediately playable 30-card Limited deck.
 */
import { boosterPool, boosterRecipeFor, openSealedPool, SealedPoolError } from '@mtg/deckbuild';
import type { BoosterRecipe, PackCollation } from '@mtg/deckbuild';
import { setBasics } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import {
  PACK_WARS_BASICS_PER_COLOR,
  PACK_WARS_BOOSTER_SIZE,
  PACK_WARS_DECK_SIZE,
  PACK_WARS_TOTAL_BASICS,
} from '@mtg/limited';
import { DraftError } from './errors';
import { collationPackSource } from './pack-source';
import { createRng, nextBelow } from './rng';

export const DEFAULT_PACK_WARS_SEED = 'pack-wars/v0';

export interface PackWarsOptions {
  readonly seed?: string;
  readonly collation?: PackCollation;
  readonly recipe?: BoosterRecipe;
}

export interface PackWarsDeck {
  readonly seed: string;
  readonly booster: readonly Card[];
  readonly basics: readonly Card[];
  readonly deck: readonly Card[];
}

function packWarsRecipeFor(set: readonly Card[]): BoosterRecipe {
  const base = boosterRecipeFor(set);
  const currentTotal = base.reduce((sum, slot) => sum + slot.count, 0);
  if (currentTotal >= PACK_WARS_BOOSTER_SIZE) return base;
  const availableCommons = boosterPool(set).filter((card) => card.rarity === 'common').length;
  const needed = PACK_WARS_BOOSTER_SIZE - currentTotal;
  return base.map((slot) => {
    if (slot.rarity !== 'common') return slot;
    const expanded = Math.min(availableCommons, slot.count + needed);
    return { ...slot, count: expanded };
  });
}

function topUpBooster(initial: readonly Card[], set: readonly Card[], seed: string): readonly Card[] {
  if (initial.length === PACK_WARS_BOOSTER_SIZE) return initial;
  if (initial.length > PACK_WARS_BOOSTER_SIZE) return initial.slice(0, PACK_WARS_BOOSTER_SIZE);

  const nonBasics = boosterPool(set);
  if (nonBasics.length === 0) {
    throw new DraftError('cannot open a Pack Wars booster from a set with no non-basic cards');
  }
  const picked = [...initial];
  const seenIds = new Set(picked.map((card) => card.id));
  let rng = createRng(`${seed}/pack-wars/topup`);

  const drawFrom = (candidates: Card[]): void => {
    while (picked.length < PACK_WARS_BOOSTER_SIZE && candidates.length > 0) {
      const [index, next] = nextBelow(rng, candidates.length);
      rng = next;
      const [card] = candidates.splice(index, 1);
      if (card !== undefined) {
        picked.push(card);
        seenIds.add(card.id);
      }
    }
  };

  drawFrom(nonBasics.filter((card) => card.rarity === 'common' && !seenIds.has(card.id)));
  drawFrom(nonBasics.filter((card) => !seenIds.has(card.id)));
  while (picked.length < PACK_WARS_BOOSTER_SIZE) {
    const [index, next] = nextBelow(rng, nonBasics.length);
    rng = next;
    const card = nonBasics[index];
    if (card !== undefined) picked.push(card);
  }
  return picked;
}

/** Opens one deterministic 15-card booster for Pack Wars. */
export function openPackWarsBooster(
  set: readonly Card[],
  seed: string,
  options: Omit<PackWarsOptions, 'seed'> = {},
): readonly Card[] {
  if (set.length === 0) throw new DraftError('cannot open a Pack Wars booster from an empty set');
  if (options.collation !== undefined && options.recipe !== undefined) {
    throw new DraftError("Pack Wars takes either the printing's collation or a booster recipe, not both");
  }
  const stream = `${seed}/pack-wars/booster`;
  let opened: readonly Card[];
  if (options.collation !== undefined) {
    opened = collationPackSource(set, options.collation)(stream);
  } else {
    const recipe = options.recipe ?? packWarsRecipeFor(set);
    try {
      const pool = openSealedPool(set, { seed: stream, boosters: 1, recipe });
      opened = pool.boosters[0] ?? pool.cards;
    } catch (cause: unknown) {
      if (cause instanceof SealedPoolError) throw new DraftError(cause.message);
      throw cause;
    }
  }
  return topUpBooster(opened, set, seed);
}

/**
 * Builds a complete, ready-to-play 30-card Pack Wars deck:
 * 1 booster (15 cards) + 3 of each basic land (15 basics) = 30 cards.
 */
export function buildPackWarsDeck(set: readonly Card[], options: PackWarsOptions = {}): PackWarsDeck {
  const seed = options.seed ?? DEFAULT_PACK_WARS_SEED;
  const booster = openPackWarsBooster(set, seed, options);
  const fiveBasics = setBasics(set);
  const basics: Card[] = [];
  for (const land of fiveBasics) {
    for (let copy = 0; copy < PACK_WARS_BASICS_PER_COLOR; copy += 1) {
      basics.push(land);
    }
  }
  if (basics.length !== PACK_WARS_TOTAL_BASICS) {
    throw new DraftError(
      `expected ${String(PACK_WARS_TOTAL_BASICS)} Pack Wars basics, got ${String(basics.length)}`,
    );
  }
  const deck = [...booster, ...basics];
  if (deck.length !== PACK_WARS_DECK_SIZE) {
    throw new DraftError(
      `expected ${String(PACK_WARS_DECK_SIZE)}-card Pack Wars deck, got ${String(deck.length)}`,
    );
  }
  return { seed, booster, basics, deck };
}
