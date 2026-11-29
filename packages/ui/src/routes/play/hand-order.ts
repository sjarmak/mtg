/**
 * The order the viewer's own hand is drawn in, and where that answer is kept.
 *
 * Issue 332, after Magic Online: a hand can be left where the player put it
 * (`manual`), sorted by color, or sorted by mana value, and in `manual` the
 * player drags a card to where they want it (`../../board/hand-drag.ts`).
 *
 * # Why it is a view preference and never a choice
 *
 * For `./pace-preference.ts`'s reason, which this file follows rather than
 * restates: an order reaches no `GameState` field, appends nothing to
 * `choices`, and leaves `stateFingerprint` where it was. A hand is a set to the
 * rules, so two players looking at one game with two orders are looking at the
 * same game. The order is applied to the cards the table already holds, after
 * the projection has read the kernel, and nothing here can reach a session.
 *
 * # Why the mode is stored and the arrangement is not
 *
 * The mode (`mtg.play.hand-order`) is a habit, and is kept the way pace is
 * kept: one namespaced key through `../deck/local-store.ts`, an unknown word
 * read as nothing stored. The manual arrangement is a list of object ids, and
 * an object id names a card in one game only, so it lives in the view for as
 * long as the table does. A card that left the hand drops out of it and a card
 * that arrived goes on the end, which is where Magic Online puts a draw.
 *
 * # Why the default is `manual`
 *
 * With nothing arranged, `manual` is engine order, which is the hand every
 * table drew before this file existed. Any other default would reorder every
 * hand on the day this landed, and the measured hand rigs with it.
 */
import { useCallback, useState } from 'react';
import type { Card } from '@mtg/dsl';
import type { BoardProps } from '../../board/Board';
import { cardColors } from '../../card/identity';
import { cardManaValue } from '../deck/build';
import { readStored, writeStored } from '../deck/local-store';

export const HAND_ORDERS = ['manual', 'color', 'manaValue'] as const;

export type HandOrder = (typeof HAND_ORDERS)[number];

export const DEFAULT_HAND_ORDER: HandOrder = 'manual';

/** Where the mode is kept. Namespaced like every other key in this lab. */
export const HAND_ORDER_STORE_KEY = 'mtg.play.hand-order';

/** What the control says for each mode. */
export const HAND_ORDER_WORDS: Readonly<Record<HandOrder, string>> = {
  manual: 'Manual',
  color: 'Color',
  manaValue: 'Mana value',
};

export function isHandOrder(value: unknown): value is HandOrder {
  return typeof value === 'string' && (HAND_ORDERS as readonly string[]).includes(value);
}

/** The control cycles, as the pace control beside it does. */
export function nextHandOrder(order: HandOrder): HandOrder {
  return HAND_ORDERS[(HAND_ORDERS.indexOf(order) + 1) % HAND_ORDERS.length] ?? DEFAULT_HAND_ORDER;
}

export function readHandOrder(): HandOrder {
  const found = readStored(HAND_ORDER_STORE_KEY);
  return isHandOrder(found) ? found : DEFAULT_HAND_ORDER;
}

const COLOR_RANK = 'WUBRG';

/**
 * Where a card sorts under `color`: the five colors in WUBRG order, then
 * multicolor, then colorless, then lands.
 *
 * Lands are read before colors because `cardColors` reads a Mountain as red,
 * which is right for its frame and wrong for a hand, where the lands are the
 * cards a player looks for as one group.
 */
function colorRank(card: Card): number {
  if (card.kind === 'land') return 8;
  const colors = cardColors(card);
  if (colors.length === 0) return 7;
  if (colors.length > 1) return 6;
  return COLOR_RANK.indexOf(colors[0] ?? '');
}

/** Under `manaValue`, lands come first, as they come first on the curve. */
function manaRank(card: Card): number {
  return card.kind === 'land' ? -1 : cardManaValue(card);
}

interface Ordered {
  readonly key: string;
  readonly card: Card;
}

/**
 * The hand in the order it is drawn.
 *
 * Every mode ends in engine order, so a sort is total and stable and two cards
 * the mode cannot tell apart keep the order they were dealt in. `arrangement`
 * is read only under `manual`; a key it does not hold goes after every key it
 * does, in engine order, which is what makes a draw land at the end.
 */
export function orderHand<T extends Ordered>(
  cards: readonly T[],
  order: HandOrder,
  arrangement: readonly string[],
): readonly T[] {
  const dealt = new Map(cards.map((entry, index) => [entry.key, index]));
  const engine = (left: T, right: T): number => (dealt.get(left.key) ?? 0) - (dealt.get(right.key) ?? 0);
  switch (order) {
    case 'manual': {
      const placed = new Map(arrangement.map((key, index) => [key, index]));
      const at = (entry: T): number => placed.get(entry.key) ?? arrangement.length;
      return [...cards].sort((left, right) => at(left) - at(right) || engine(left, right));
    }
    case 'color':
      return [...cards].sort(
        (left, right) =>
          colorRank(left.card) - colorRank(right.card) ||
          manaRank(left.card) - manaRank(right.card) ||
          engine(left, right),
      );
    case 'manaValue':
      return [...cards].sort(
        (left, right) =>
          manaRank(left.card) - manaRank(right.card) ||
          colorRank(left.card) - colorRank(right.card) ||
          engine(left, right),
      );
    default: {
      const unreachable: never = order;
      return unreachable;
    }
  }
}

/** `keys` with `key` taken out and put back at `to`, clamped to the list. */
export function moveKey(keys: readonly string[], key: string, to: number): readonly string[] {
  const rest = keys.filter((held) => held !== key);
  if (rest.length === keys.length) return keys;
  const at = Math.max(0, Math.min(to, rest.length));
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

export interface HandOrderPreference {
  readonly order: HandOrder;
  readonly arrangement: readonly string[];
  /**
   * Changes the mode. `shown` is the hand as it is drawn at the press, and a
   * switch to `manual` keeps it, so a player who sorts by color and then wants
   * one card moved starts from the sorted hand rather than from a reshuffle.
   */
  readonly setOrder: (next: HandOrder, shown: readonly string[]) => void;
  /** Moves one card to an index in `shown`, which is the hand as drawn. */
  readonly move: (shown: readonly string[], key: string, to: number) => void;
}

/** The preference, read once per mount, with the arrangement held beside it. */
export function useHandOrder(): HandOrderPreference {
  const [order, setState] = useState<HandOrder>(() => readHandOrder());
  const [arrangement, setArrangement] = useState<readonly string[]>([]);
  const setOrder = useCallback((next: HandOrder, shown: readonly string[]): void => {
    writeStored(HAND_ORDER_STORE_KEY, next);
    setState(next);
    if (next === 'manual') setArrangement(shown);
  }, []);
  const move = useCallback((shown: readonly string[], key: string, to: number): void => {
    setArrangement(moveKey(shown, key, to));
  }, []);
  return { order, arrangement, setOrder, move };
}

/**
 * The position with the viewer's hand drawn in this preference's order, and
 * draggable while that order is `manual`.
 *
 * Applied to the projection rather than inside `../../board/Hand.ts`, so every
 * reader of the position (the table, the zoom, the inspector) sees one order.
 */
export function withHandOrder(position: BoardProps, preference: HandOrderPreference): BoardProps {
  const hand = position.you.hand;
  if (hand === undefined) return position;
  const cards = orderHand(hand.cards, preference.order, preference.arrangement);
  const shown = cards.map((entry) => entry.key);
  return {
    ...position,
    you: {
      ...position.you,
      hand: {
        ...hand,
        cards,
        ...(preference.order === 'manual'
          ? {
              onMove: (key: string, to: number): void => {
                preference.move(shown, key, to);
              },
            }
          : {}),
      },
    },
  };
}
