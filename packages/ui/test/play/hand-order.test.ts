// @vitest-environment jsdom
/**
 * The viewer's hand order (issue 332): the sort, the stored mode, and the rule
 * that no reorder ever reaches the game.
 *
 * The sorts are checked on a hand built so that the plausible wrong answers
 * differ from the right one: a Mountain, which `cardColors` reads as red and a
 * color sort must still put last; a two-color card, which must not sort as its
 * first color; and two white two-drops, whose order must be the order they were
 * dealt in. The drag itself needs layout, so it is measured in a real browser
 * by `./hand-order.browser.test.ts`; the keyboard's equivalent is checked here.
 */
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { basicLand, exampleCard } from '@mtg/dsl';
import type { GameSession } from '@mtg/kernel';
import { DEFAULT_AUTO_PASS, humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import {
  HAND_ORDER_STORE_KEY,
  moveKey,
  nextHandOrder,
  orderHand,
  readHandOrder,
} from '../../src/routes/play/hand-order';
import { HAND_ORDER_CONTROL_LABEL } from '../../src/routes/play/TurnStops';
import { PlayView } from '../../src/routes/play/PlayView';

afterEach(cleanup);

interface Store {
  clear(): void;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const storage = (globalThis as unknown as { readonly localStorage: Store }).localStorage;

beforeEach(() => {
  storage.clear();
});

const GOLEM = exampleCard('slc-ironclad-golem');
const MOUNTAIN = basicLand('Mountain', 'SLC', 900);
const RAIDER = exampleCard('slc-emberflow-raider');
const DRAKE = exampleCard('slc-windrider-drake');
const SENTINEL = exampleCard('slc-skywatch-sentinel');
const CHARGE = exampleCard('slc-radiant-charge');
/** A white two-drop that also reads blue, which is the multicolor case. */
const AZORIUS: Card = { ...SENTINEL, id: 'test-azorius', name: 'Twinlight Herald', colors: ['U'] };

/** Engine order, deliberately not any sorted order. */
const DEALT = [GOLEM, MOUNTAIN, RAIDER, AZORIUS, DRAKE, SENTINEL, CHARGE].map((card, index) => ({
  key: `o${String(index)}`,
  card,
}));

function names(order: readonly { readonly card: Card }[]): readonly string[] {
  return order.map((entry) => entry.card.name);
}

describe('the sort', () => {
  it('orders by color: WUBRG, then multicolor, then colorless, then lands, ties in dealt order', () => {
    expect(names(orderHand(DEALT, 'color', []))).toEqual([
      SENTINEL.name,
      CHARGE.name,
      DRAKE.name,
      RAIDER.name,
      AZORIUS.name,
      GOLEM.name,
      MOUNTAIN.name,
    ]);
  });

  it('orders by mana value with lands first, ties by color then dealt order', () => {
    expect(names(orderHand(DEALT, 'manaValue', []))).toEqual([
      MOUNTAIN.name,
      SENTINEL.name,
      CHARGE.name,
      RAIDER.name,
      AZORIUS.name,
      DRAKE.name,
      GOLEM.name,
    ]);
  });

  it('keeps a manual arrangement, drops what left, and puts what arrived at the end in dealt order', () => {
    const shown = orderHand(DEALT, 'manual', ['o4', 'gone', 'o0', 'o6']).map((entry) => entry.key);
    expect(shown).toEqual(['o4', 'o0', 'o6', 'o1', 'o2', 'o3', 'o5']);
  });

  it('is engine order when nothing was arranged', () => {
    expect(orderHand(DEALT, 'manual', []).map((entry) => entry.key)).toEqual(DEALT.map((entry) => entry.key));
  });

  it('moves one key to an index of the row as drawn', () => {
    expect(moveKey(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveKey(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveKey(['a', 'b'], 'b', 9)).toEqual(['a', 'b']);
    expect(moveKey(['a', 'b'], 'z', 0)).toEqual(['a', 'b']);
  });

  it('cycles through the three modes and reads an unknown stored word as manual', () => {
    expect(nextHandOrder('manual')).toBe('color');
    expect(nextHandOrder('color')).toBe('manaValue');
    expect(nextHandOrder('manaValue')).toBe('manual');
    storage.setItem(HAND_ORDER_STORE_KEY, 'alphabetical');
    expect(readHandOrder()).toBe('manual');
  });
});

function session(): GameSession {
  const built = scenario({
    seed: 'ui/hand-order',
    battlefield: [],
    hands: [[GOLEM, RAIDER, DRAKE, SENTINEL], [SENTINEL]],
    active: 0,
    turn: 4,
  });
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state: built.state,
    events: built.events,
    result: null,
    pending: pendingDecision(built.state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

interface Node {
  getAttribute(name: string): string | null;
  querySelector(selector: string): Node | null;
  querySelectorAll(selector: string): ArrayLike<Node>;
  readonly textContent: string | null;
}

function heldNames(): readonly string[] {
  const hand = screen.getByRole('region', { name: 'your hand' }) as unknown as Node;
  return Array.from(hand.querySelectorAll(".mtg-slot[data-slot='hand'][data-permanent-key]")).map(
    (slot) =>
      slot.querySelector('.mtg-card__name')?.textContent ?? slot.getAttribute('data-permanent-key') ?? '',
  );
}

/** Opens the auto-pass settings panel, which holds the control, and presses it. */
function pressOrder(): void {
  if (screen.queryByRole('button', { name: HAND_ORDER_CONTROL_LABEL }) === null) {
    fireEvent.click(screen.getByRole('button', { name: /auto-pass settings$/u }));
  }
  fireEvent.click(screen.getByRole('button', { name: HAND_ORDER_CONTROL_LABEL }));
}

function mount(chosen: unknown[]): void {
  render(
    h(PlayView, {
      session: session(),
      viewer: 0,
      names: ['You', 'Bot'],
      onChoose: (choice: unknown) => {
        chosen.push(choice);
      },
      autoPass: DEFAULT_AUTO_PASS,
      onAutoPass: () => undefined,
    }),
  );
}

describe('on the table', () => {
  it('sorts the hand from the bar, keeps the mode across a reload, and submits nothing', () => {
    const chosen: unknown[] = [];
    mount(chosen);
    const dealt = heldNames();
    expect(dealt).toHaveLength(4);
    pressOrder();
    expect(storage.getItem(HAND_ORDER_STORE_KEY)).toBe('color');
    const byColor = heldNames();
    expect(byColor).toEqual([SENTINEL.name, DRAKE.name, RAIDER.name, GOLEM.name]);
    expect(byColor).not.toEqual(dealt);

    cleanup();
    mount(chosen);
    expect(heldNames()).toEqual(byColor);
    expect(chosen).toEqual([]);
  });

  it('moves a focused card with Shift and an arrow key in manual order, and only then', () => {
    const chosen: unknown[] = [];
    mount(chosen);
    const dealt = heldNames();
    const hand = screen.getByRole('region', { name: 'your hand' }) as unknown as Node;
    const first = (): unknown =>
      hand.querySelector(".mtg-slot[data-slot='hand'][data-permanent-key] .mtg-card");
    fireEvent.keyDown(first() as never, { key: 'ArrowRight', shiftKey: true });
    expect(heldNames()).toEqual([dealt[1], dealt[0], dealt[2], dealt[3]]);
    // An arrow alone is not a move.
    fireEvent.keyDown(first() as never, { key: 'ArrowRight' });
    expect(heldNames()).toEqual([dealt[1], dealt[0], dealt[2], dealt[3]]);
    expect(chosen).toEqual([]);

    // Sorted, the chord does nothing: the sort owns the order.
    pressOrder();
    const sorted = heldNames();
    fireEvent.keyDown(first() as never, { key: 'ArrowRight', shiftKey: true });
    expect(heldNames()).toEqual(sorted);
  });
});
