// @vitest-environment jsdom
/**
 * The command zone, drawn: a seat's commander on the right-hand side of its
 * battlefield, castable from there, with the tax ledger under it.
 *
 * Three properties. The panel sits in the side after the battlefield and before
 * the hand, and the side says so with an attribute the command sheet lays the
 * grid out on; a standard side carries neither. The ledger reads the engine's
 * count rather than keeping one. And the card is a button exactly when the
 * caller says the engine offers a cast, the hand's own rule.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { Board } from '../src/board/Board';
import type { BoardSide } from '../src/board/Board';
import { CommandZone, commanderTaxText } from '../src/board/CommandZone';
import type { CommanderCard } from '../src/board/CommandZone';
import { BOARD_CSS } from '../src/styles/board/index';
import { MOBILE_CSS } from '../src/styles/mobile';

afterEach(cleanup);

/** The workspace tsconfig has no `lib: dom`; this is the slice of an element the test reads. */
interface Element {
  readonly className: string;
  readonly textContent: string | null;
  readonly children: ArrayLike<Element>;
  readonly childNodes?: ArrayLike<{ readonly nodeType: number; readonly textContent: string | null }>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  querySelector(selector: string): Element | null;
  querySelectorAll(selector: string): ArrayLike<Element>;
}

const asElement = (container: unknown): Element => container as Element;
const press = (node: Element): Parameters<typeof fireEvent.click>[0] =>
  node as unknown as Parameters<typeof fireEvent.click>[0];

const creature = EXAMPLE_CARDS.find((card) => card.kind === 'creature');
if (creature === undefined) throw new Error('the examples hold no creature');

const general: CommanderCard = { key: 'c1', card: creature, casts: 1, cost: '{2}{W}{G}' };

function side(name: string, commandZone?: BoardSide['commandZone']): BoardSide {
  return {
    status: { name, life: 40, handCount: 0, libraryCount: 90, graveyardCount: 0 },
    battlefield: { label: `${name} battlefield`, permanents: [] },
    hand: { label: `${name} hand`, cards: [] },
    ...(commandZone === undefined ? {} : { commandZone }),
  };
}

describe('command zone', () => {
  it('sits on the right-hand side of the battlefield, and a standard side draws none', () => {
    const { container: rendered } = render(
      h(Board, {
        you: side('You', { label: 'You command zone', commanders: [general] }),
        opponent: side('Bot'),
        stack: { entries: [] },
      }),
    );
    const container = asElement(rendered);
    const you = container.querySelector(".mtg-board__side[data-seat='you']");
    expect(you?.getAttribute('data-command-zone')).toBe('true');
    const children = Array.from(you?.children ?? []).map((child) => child.className);
    expect(children.indexOf('mtg-command')).toBe(children.indexOf('mtg-zone') + 1);
    expect(you?.querySelector('.mtg-command .mtg-zone__label')?.textContent).toBe('You command zone');
    const opponent = container.querySelector(".mtg-board__side[data-seat='opponent']");
    expect(opponent?.hasAttribute('data-command-zone')).toBe(false);
    expect(opponent?.querySelector('.mtg-command')).toBeNull();
    expect(you?.getAttribute('data-side-panel')).toBe('true');
    expect(opponent?.hasAttribute('data-side-panel')).toBe(false);
    expect(BOARD_CSS).toContain(".mtg-board__side[data-side-panel='true'] {\n  display: grid;");
  });

  it('reads the engine’s cast count into the ledger and prints the taxed cost of the next cast', () => {
    expect(commanderTaxText(0)).toBe('not yet cast');
    expect(commanderTaxText(2)).toBe('cast 2× · tax {4}');
    const { container } = render(h(CommandZone, { label: 'You command zone', commanders: [general] }));
    const ledger = asElement(container).querySelector('.mtg-command__ledger');
    expect(ledger?.getAttribute('data-casts')).toBe('1');
    expect(ledger?.querySelector('.mtg-command__casts')?.textContent).toContain('cast 1×');
    expect(ledger?.querySelector('.mtg-command__cost')?.getAttribute('aria-label')).toBe(
      'Next cast costs {2}{W}{G}',
    );
  });

  it('is a button only while the engine offers the cast, and answers the three gestures then', () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const onMenu = vi.fn();
    const { container: inert } = render(h(CommandZone, { label: 'Zone', commanders: [general], onSelect }));
    expect(asElement(inert).querySelector('button')).toBeNull();
    cleanup();
    const { container } = render(
      h(CommandZone, {
        label: 'Zone',
        commanders: [{ ...general, playable: true }],
        onSelect,
        onActivate,
        onMenu,
      }),
    );
    const button = asElement(container).querySelector('button');
    if (button === null) throw new Error('a castable commander draws no button');
    fireEvent.click(press(button));
    fireEvent.doubleClick(press(button));
    fireEvent.contextMenu(press(button));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'c1' }));
    expect(onActivate).toHaveBeenCalledWith(expect.objectContaining({ key: 'c1' }));
    expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ key: 'c1' }));
  });

  it('draws its empty sentence once the commander has left the zone, symbolizing commander tax', () => {
    const { container } = render(h(CommandZone, { label: 'Zone', commanders: [] }));
    expect(asElement(container).querySelector('.mtg-zone__empty')?.textContent).toBe('commander in play');
    cleanup();
    const { container: taxed } = render(h(CommandZone, { label: 'Zone', commanders: [], tally: 1 }));
    const empty = asElement(taxed).querySelector('.mtg-zone__empty');
    const casts = empty?.querySelector('.mtg-command__casts');
    const symbol = empty?.querySelector('.mtg-symbol');
    expect(casts).not.toBeNull();
    expect(symbol).not.toBeNull();
    expect(symbol?.getAttribute('data-symbol')).toBe('{2}');
    expect(symbol?.getAttribute('data-letter')).toBe('2');
    const rawTextNodes = Array.from(casts?.childNodes ?? [])
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent ?? '')
      .join('');
    expect(rawTextNodes).toBe('commander in play · cast 1× · tax ');
    expect(rawTextNodes).not.toContain('{2}');
  });

  it('draws a single compact arrow toggle when both seats carry command zones and constrains panel overflow', () => {
    const onToggleCommand = vi.fn();
    const { container, rerender } = render(
      h(Board, {
        you: side('You', { label: 'Your command zone', commanders: [general] }),
        opponent: side('Bot', { label: "Bot's command zone", commanders: [general] }),
        stack: { entries: [] },
        commandCollapsed: false,
        onToggleCommand,
      }),
    );
    const root = asElement(container);
    const toggles = Array.from(root.querySelectorAll('.mtg-command__toggle'));
    expect(toggles).toHaveLength(1);
    expect(toggles[0]?.textContent).toBe('▸');
    expect(root.querySelector(".mtg-board__side[data-seat='you'] .mtg-command__toggle")).not.toBeNull();
    expect(root.querySelector(".mtg-board__side[data-seat='opponent'] .mtg-command__toggle")).toBeNull();
    if (toggles[0] === undefined) throw new Error('expected shared command zone toggle');
    fireEvent.click(press(toggles[0]));
    expect(onToggleCommand).toHaveBeenCalledTimes(1);

    rerender(
      h(Board, {
        you: side('You', { label: 'Your command zone', commanders: [general] }),
        opponent: side('Bot', { label: "Bot's command zone", commanders: [general] }),
        stack: { entries: [] },
        commandCollapsed: true,
        onToggleCommand,
      }),
    );
    const collapsedToggles = Array.from(root.querySelectorAll('.mtg-command__toggle'));
    expect(collapsedToggles).toHaveLength(1);
    expect(collapsedToggles[0]?.textContent).toBe('◂');
    const oppCommand = root.querySelector(".mtg-board__side[data-seat='opponent'] .mtg-command");
    expect(oppCommand?.getAttribute('data-collapsed')).toBe('true');
    expect(oppCommand?.getAttribute('data-toggle')).toBe('none');

    expect(BOARD_CSS).toContain('min-width: 0; min-height: 0; max-width: 100%; overflow: hidden;');
    expect(BOARD_CSS).toContain('white-space: normal; overflow-wrap: anywhere;');
    expect(BOARD_CSS).toContain(".mtg-board__side > .mtg-command[data-collapsed='true'] > .mtg-zone");
    expect(MOBILE_CSS).toContain(".mtg-command:not([data-collapsed='true']) > .mtg-zone");
  });
});
