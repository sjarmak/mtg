// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { exampleCard } from '@mtg/dsl';
import type { Decision, GameSession, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { botSeat, humanSeat, pendingDecision, scenario, simpleAgent } from '@mtg/kernel';
import { CardPopover, clampPopoverPosition } from '../../src/routes/play/cast-panel';
import { PlayView } from '../../src/routes/play/PlayView';
import type { SeatNames } from '../../src/routes/play/position';
import { CAST_CSS } from '../../src/styles/board/cast';

const NAMES: SeatNames = ['You', 'Bot'];
const VIEWER = 0 as PlayerId;
const RAIDER = exampleCard('slc-emberflow-raider');
const GUARDIAN = exampleCard('slc-thornhide-guardian');

interface FakeRect {
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
  toJSON(): { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
}

interface FakeElement {
  className: string;
  readonly classList: { contains(token: string): boolean };
  readonly style: { getPropertyValue(name: string): string; setProperty(name: string, value: string): void };
  setAttribute(name: string, value: string): void;
  append(child: FakeElement): void;
  remove(): void;
  querySelector(selector: string): FakeElement | null;
  getBoundingClientRect(): FakeRect;
}

interface JsdomGlobal {
  innerWidth?: number;
  innerHeight?: number;
  getComputedStyle(element: unknown): {
    readonly scrollMarginTop?: string;
    readonly scrollMarginRight?: string;
    readonly scrollMarginBottom?: string;
    readonly scrollMarginLeft?: string;
    getPropertyValue(name: string): string;
  };
  dispatchEvent(event: Event): boolean;
  readonly document: {
    createElement(tag: string): FakeElement;
    readonly body: { append(child: FakeElement): void };
  };
  readonly HTMLElement: {
    readonly prototype: { getBoundingClientRect(this: FakeElement): FakeRect };
  };
}

const host = globalThis as unknown as JsdomGlobal;
const originalInnerWidth = Object.getOwnPropertyDescriptor(host, 'innerWidth');
const originalInnerHeight = Object.getOwnPropertyDescriptor(host, 'innerHeight');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (originalInnerWidth !== undefined) Object.defineProperty(host, 'innerWidth', originalInnerWidth);
  if (originalInnerHeight !== undefined) Object.defineProperty(host, 'innerHeight', originalInnerHeight);
});

function setViewport(width: number, height: number): void {
  Object.defineProperty(host, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'innerHeight', { configurable: true, value: height });
}

function sessionOf(state: GameState, pending: Decision | null = pendingDecision(state)): GameSession {
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: [],
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function rectOf(left: number, top: number, width: number, height: number): FakeRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({ left, top, width, height }),
  };
}

describe('card popover safe-area clamping', () => {
  it('keeps a right-edge popover clear of the right Dynamic Island inset at 852x393', () => {
    const pos = clampPopoverPosition({
      viewportWidth: 852,
      viewportHeight: 393,
      popoverWidth: 264,
      popoverHeight: 180,
      anchor: { left: 730, top: 70, width: 64, height: 88 },
      insets: { top: 0, right: 59, bottom: 21, left: 0 },
    });
    expect(pos.left + 264).toBeLessThanOrEqual(852 - 59 - 8);
    expect(pos.left).toBe(521);
    expect(pos.top).toBe(24);
  });

  it('keeps popovers clear of symmetric landscape safe-area insets on both sides and bottom', () => {
    const insets = { top: 0, right: 59, bottom: 21, left: 59 };
    const rightSide = clampPopoverPosition({
      viewportWidth: 852,
      viewportHeight: 393,
      popoverWidth: 280,
      popoverHeight: 190,
      anchor: { left: 740, top: 280, width: 60, height: 84 },
      insets,
    });
    expect(rightSide.left + 280).toBeLessThanOrEqual(852 - 59 - 8);
    expect(rightSide.top + 190).toBeLessThanOrEqual(393 - 21 - 8);

    const leftSide = clampPopoverPosition({
      viewportWidth: 852,
      viewportHeight: 393,
      popoverWidth: 280,
      popoverHeight: 190,
      anchor: { left: 60, top: 20, width: 60, height: 84 },
      insets,
    });
    expect(leftSide.left).toBeGreaterThanOrEqual(59 + 8);
    expect(leftSide.top).toBeGreaterThanOrEqual(8);
  });

  it('respects top and bottom safe-area insets in portrait orientation', () => {
    const insets = { top: 59, right: 0, bottom: 34, left: 0 };
    const nearTop = clampPopoverPosition({
      viewportWidth: 393,
      viewportHeight: 852,
      popoverWidth: 264,
      popoverHeight: 180,
      anchor: { left: 160, top: 30, width: 60, height: 84 },
      insets,
    });
    expect(nearTop.top).toBeGreaterThanOrEqual(59 + 8);

    const nearBottom = clampPopoverPosition({
      viewportWidth: 393,
      viewportHeight: 852,
      popoverWidth: 264,
      popoverHeight: 180,
      anchor: { left: 160, top: 760, width: 60, height: 84 },
      insets,
    });
    expect(nearBottom.top + 180).toBeLessThanOrEqual(852 - 34 - 8);
  });

  it('pins safely to the left safe edge when the popover is wider than the available safe span', () => {
    const pos = clampPopoverPosition({
      viewportWidth: 320,
      viewportHeight: 393,
      popoverWidth: 300,
      popoverHeight: 160,
      anchor: { left: 260, top: 100, width: 48, height: 68 },
      insets: { top: 0, right: 59, bottom: 21, left: 59 },
    });
    expect(pos.left).toBe(67);
  });

  it('reads computed safe-area insets in CardPopover and re-clamps on orientationchange', () => {
    setViewport(852, 393);
    let currentInsets = { top: '0px', right: '59px', bottom: '21px', left: '59px' };
    vi.spyOn(host, 'getComputedStyle').mockImplementation(() => ({
      scrollMarginTop: currentInsets.top,
      scrollMarginRight: currentInsets.right,
      scrollMarginBottom: currentInsets.bottom,
      scrollMarginLeft: currentInsets.left,
      getPropertyValue: () => '',
    }));

    const anchorHost = host.document.createElement('div');
    anchorHost.setAttribute('data-permanent-key', 'wilds-1');
    const card = host.document.createElement('button');
    card.className = 'mtg-card';
    card.getBoundingClientRect = () => rectOf(740, 80, 56, 78);
    anchorHost.append(card);
    host.document.body.append(anchorHost);

    const rectSpy = vi
      .spyOn(host.HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: FakeElement) {
        if (this.classList.contains('mtg-card-popover')) return rectOf(0, 0, 280, 180);
        if (this.classList.contains('mtg-card')) return rectOf(740, 80, 56, 78);
        return rectOf(0, 0, 0, 0);
      });

    const view = render(
      h(CardPopover, { anchorKey: 'wilds-1' }, h('div', { className: 'mtg-picker' }, 'popover-body')),
    );
    const root = view.container as unknown as FakeElement;
    const popover = root.querySelector('.mtg-card-popover')!;
    expect(popover.style.getPropertyValue('--popover-x')).toBe('505px');
    expect(popover.style.getPropertyValue('--popover-y')).toBe('29px');
    expect(Number.parseFloat(popover.style.getPropertyValue('--popover-x')) + 280).toBeLessThanOrEqual(
      852 - 59 - 8,
    );

    // Flip orientation to zero right inset and verify re-clamping responds to orientationchange.
    currentInsets = { top: '0px', right: '0px', bottom: '21px', left: '59px' };
    host.dispatchEvent(new Event('orientationchange'));
    expect(popover.style.getPropertyValue('--popover-x')).toBe('564px');

    rectSpy.mockRestore();
    anchorHost.remove();
  });

  it('defaults insets to zero cleanly in jsdom without computed safe-area rules', () => {
    setViewport(852, 393);
    const anchorHost = host.document.createElement('div');
    anchorHost.setAttribute('data-permanent-key', 'wilds-2');
    const card = host.document.createElement('button');
    card.className = 'mtg-card';
    anchorHost.append(card);
    host.document.body.append(anchorHost);

    const rectSpy = vi
      .spyOn(host.HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: FakeElement) {
        if (this.classList.contains('mtg-card-popover')) return rectOf(0, 0, 224, 140);
        if (this.classList.contains('mtg-card')) return rectOf(780, 280, 56, 78);
        return rectOf(0, 0, 0, 0);
      });

    const view = render(h(CardPopover, { anchorKey: 'wilds-2' }, h('div', null, 'popover-body')));
    const root = view.container as unknown as FakeElement;
    const popover = root.querySelector('.mtg-card-popover')!;
    expect(popover.style.getPropertyValue('--popover-x')).toBe('620px');
    expect(popover.style.getPropertyValue('--popover-y')).toBe('245px');

    rectSpy.mockRestore();
    anchorHost.remove();
  });
});

describe('card popover CSS sizing and button layout', () => {
  it('sizes popover max bounds against all four safe-area insets', () => {
    expect(CAST_CSS).toContain('env(safe-area-inset-left, 0px)');
    expect(CAST_CSS).toContain('env(safe-area-inset-right, 0px)');
    expect(CAST_CSS).toContain('env(safe-area-inset-top, 0px)');
    expect(CAST_CSS).toContain('env(safe-area-inset-bottom, 0px)');
    expect(CAST_CSS).toMatch(
      /\.mtg-card-popover\s*\{[^}]*max-inline-size:\s*min\(20rem,\s*var\(--popover-max-w\)\)/,
    );
    expect(CAST_CSS).toMatch(
      /\.mtg-card-popover\s*\{[^}]*max-block-size:\s*min\(65dvh,\s*var\(--popover-max-h\)\)/,
    );
  });

  it('prevents secondary action buttons inside card popovers from shrinking below their label widths', () => {
    expect(CAST_CSS).toMatch(
      /\.mtg-card-popover > \.mtg-hand-choice > \.mtg-cast__controls > \.mtg-btn\s*\{[^}]*flex:\s*1 0 auto;/,
    );
    expect(CAST_CSS).toMatch(/\.mtg-card-popover > \.mtg-inline-cast > \.mtg-btn\s*\{[^}]*flex:\s*1 0 auto;/);
    expect(CAST_CSS).not.toMatch(
      /\.mtg-card-popover > \.mtg-hand-choice > \.mtg-cast__controls > \.mtg-btn\s*\{[^}]*min-inline-size:\s*0/,
    );
    expect(CAST_CSS).not.toMatch(
      /\.mtg-card-popover > \.mtg-inline-cast > \.mtg-btn\s*\{[^}]*min-inline-size:\s*0/,
    );
  });

  it('renders all four Mulligan bottom-card controls inside the anchored popover', () => {
    const state = scenario({
      hands: [[RAIDER, GUARDIAN], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const [firstOid, secondOid] = state.players[0].hand as [ObjectId, ObjectId];
    const decision: Decision = {
      kind: 'mulligan',
      player: 0,
      mulligans: 1,
      count: 1,
      hand: [firstOid, secondOid],
      complete: true,
      options: [
        { type: 'keepHand', player: 0, bottom: [firstOid] },
        { type: 'keepHand', player: 0, bottom: [secondOid] },
        { type: 'mulligan', player: 0 },
      ],
    };
    const view = render(
      h(PlayView, { session: sessionOf(state, decision), viewer: VIEWER, names: NAMES, onChoose: vi.fn() }),
    );
    const root = view.container as { querySelector(s: string): HTMLElement | null };
    fireEvent.click(root.querySelector(`[data-permanent-key="${firstOid}"] button`)!);

    const popover = root.querySelector(`.mtg-card-popover[data-anchor-key="${firstOid}"] .mtg-hand-choice`);
    expect(popover).not.toBeNull();
    const controls = within(popover!);
    expect(controls.getByRole('button', { name: 'Confirm' })).toBeDefined();
    expect(controls.getByRole('button', { name: `Inspect ${RAIDER.name}` })).toBeDefined();
    expect(controls.getByRole('button', { name: 'Cancel' })).toBeDefined();
    expect(controls.getByRole('button', { name: 'Mulligan' })).toBeDefined();
  });
});
