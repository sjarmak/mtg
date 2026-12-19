/**
 * A sample opening hand from the build on screen: seven cards, seeded, with a
 * London mulligan, read for castability the way the mulligan bot reads one.
 *
 * # Seeded, so a hand can be quoted
 *
 * The shuffle is `@mtg/kernel`'s, driven by a seed string the panel shows and
 * accepts back. The same seed and the same build always deal the same seven, so
 * "this hand on seed X" is a sentence somebody else can check. A mulligan is a
 * second shuffle of the whole library continuing the same generator, which is
 * what a mulligan is (CR 103.5: shuffle the hand back and draw a new seven), and
 * it keeps the deal a function of the seed and the mulligan count alone.
 *
 * # Read the way the bot reads it
 *
 * The label is `@mtg/sim`'s castability reading (`policies/castability.ts`), at
 * the turn the greedy bot's mulligan policy reads at, imported through the
 * `@mtg/sim/bot` subpath because the sim barrel reaches Node-only modules. A DSL
 * card goes straight through `readCastability`. A printed card is not a DSL card
 * and is never turned into one (the project's load-bearing invariant), so
 * `printedCastingFacts` reads only its printed structure: the type line, the
 * catalog's `producedMana`, and the mana-cost grammar. Two-color hybrid symbols
 * are expanded into every fixed cost they could pay (`concreteManaCosts`).
 * Symbols whose payment the shared reader cannot state are priced the long way
 * round as generic mana, which can only make a hand read worse than it is,
 * never better: monocolored hybrid at its full generic side, Phyrexian at one,
 * colorless-specific and snow at one.
 */
import type { Card as DslCard, Color, HybridManaPair, ManaColor, ManaCost } from '@mtg/dsl';
import { COLORS, HYBRID_MANA_PAIRS, concreteManaCosts, manaValue } from '@mtg/dsl';
import { createRng, shuffle } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, costPayable, readCastability } from '@mtg/sim/bot';
import type { CastabilityReading } from '@mtg/sim/bot';
import { plural } from '../../copy';

export type { CastabilityReading };

export const HAND_SIZE = 7;

/** The turn the mulligan bot asks "can this hand cast something by". */
export const CASTABLE_BY_TURN = DEFAULT_GREEDY_CONFIG.mulligan.castableByTurn;

export interface SampleDeal {
  /** Library positions in the hand, in the order drawn. */
  readonly hand: readonly number[];
  /** The library position drawn on turn 1 by a player on the draw; `null` past the end. */
  readonly draw: number | null;
}

/**
 * Returns the full shuffled permutation of library positions `[0..size-1]`.
 * `mulligans` reshuffles that many times after the first deal, continuing one
 * generator, so the last shuffle is the one dealt from. Shared by the sample
 * hand panel and the paired-seed swap comparator so every quoted seed agrees.
 */
export function shuffleSequence(size: number, seed: string, mulligans: number): readonly number[] {
  let rng = createRng(seed);
  let order: readonly number[] = [];
  for (let deal = 0; deal <= mulligans; deal += 1) {
    const [shuffled, next] = shuffle(
      Array.from({ length: size }, (_, index) => index),
      rng,
    );
    order = shuffled;
    rng = next;
  }
  return order;
}

/**
 * Deals from a library of `size` cards. `mulligans` reshuffles that many times
 * after the first deal, continuing one generator, and the last shuffle is the
 * one dealt from. Positions rather than cards, because a deck holds copies.
 */
export function dealSample(size: number, seed: string, mulligans: number): SampleDeal {
  const order = shuffleSequence(size, seed, mulligans);
  return { hand: order.slice(0, HAND_SIZE), draw: order[HAND_SIZE] ?? null };
}

/** The seed a fresh panel deals from: the build's own seed, first hand. */
export function firstHandSeed(buildSeed: string): string {
  return `${buildSeed}/hand/1`;
}

/** The next hand's seed: a trailing `/N` counts up, anything else gains `/2`. */
export function nextHandSeed(seed: string): string {
  const match = /^(.*)\/(\d+)$/u.exec(seed);
  if (match === null) return `${seed}/2`;
  return `${match[1] ?? ''}/${String(Number(match[2]) + 1)}`;
}

/** The DSL reading, for the kernel builders. */
export function readDslHand(cards: readonly DslCard[]): CastabilityReading {
  return readCastability(cards, CASTABLE_BY_TURN);
}

/** What the reading needs from one printed card: the mana a land makes, or the cost a spell asks. */
export type CastingFacts =
  | { readonly kind: 'land'; readonly produces: ReadonlySet<ManaColor> }
  | { readonly kind: 'spell'; readonly cost: ManaCost | null };

const HYBRID_BY_KEY: ReadonlyMap<string, HybridManaPair> = new Map(
  HYBRID_MANA_PAIRS.flatMap((pair) => {
    const [first, second] = pair.split('/');
    return [
      [`${first ?? ''}/${second ?? ''}`, pair],
      [`${second ?? ''}/${first ?? ''}`, pair],
    ] as const;
  }),
);

const isColor = (symbol: string): symbol is Color => (COLORS as readonly string[]).includes(symbol);

/**
 * A printed cost string as a DSL cost, or `null` when it holds a symbol this
 * reading does not know (the card then simply takes no part in the reading).
 */
export function printedManaCost(text: string | null): ManaCost | null {
  if (text === null || text === '') return null;
  const tokens = text.match(/\{[^{}]+\}/gu) ?? [];
  if (tokens.join('') !== text) return null;
  const cost = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };
  const hybrid: Partial<Record<HybridManaPair, number>> = {};
  for (const token of tokens) {
    const symbol = token.slice(1, -1);
    const pair = HYBRID_BY_KEY.get(symbol);
    if (isColor(symbol)) cost[symbol] += 1;
    else if (/^\d+$/u.test(symbol)) cost.generic += Number(symbol);
    else if (symbol === 'X') cost.hasX = true;
    else if (symbol === 'C' || symbol === 'S') cost.generic += 1;
    else if (pair !== undefined) hybrid[pair] = (hybrid[pair] ?? 0) + 1;
    else if (/^[WUBRG]\/P$/u.test(symbol)) cost.generic += 1;
    else if (/^\d+\/[WUBRG]$/u.test(symbol)) cost.generic += Number(symbol.split('/')[0]);
    else return null;
  }
  return Object.keys(hybrid).length === 0 ? cost : { ...cost, hybrid };
}

/** Reads a printed card's casting facts from its printed structure only. */
export function printedCastingFacts(card: {
  readonly typeLine: string;
  readonly manaCost: string | null;
  readonly producedMana?: readonly ManaColor[] | null | undefined;
}): CastingFacts {
  if (/\bLand\b/u.test(card.typeLine)) return { kind: 'land', produces: new Set(card.producedMana ?? []) };
  return { kind: 'spell', cost: printedManaCost(card.manaCost) };
}

/** The printed reading: the same question `readCastability` asks, over casting facts. */
export function readPrintedHand(cards: readonly CastingFacts[]): CastabilityReading {
  const sources = cards.flatMap((card) => (card.kind === 'land' ? [card.produces] : []));
  const available = Math.min(CASTABLE_BY_TURN, sources.length);
  let castable = false;
  let affordable = false;
  for (const card of cards) {
    if (card.kind === 'land' || card.cost === null) continue;
    if (manaValue(card.cost) <= available) affordable = true;
    if (concreteManaCosts(card.cost).some((cost) => costPayable(cost, sources, available))) {
      castable = true;
      break;
    }
  }
  return { lands: sources.length, castable, colorBlocked: !castable && affordable };
}

/** The sentence under a kept hand. */
export function castingLine(reading: CastabilityReading): string {
  const lands = `${plural(reading.lands, 'land')}.`;
  const turn = `turn ${String(CASTABLE_BY_TURN)}`;
  if (reading.castable) return `${lands} Casts a spell by ${turn}.`;
  if (reading.colorBlocked)
    return `${lands} A spell costs little enough by ${turn}, but these lands cannot pay its colors.`;
  return `${lands} Casts nothing by ${turn}.`;
}
