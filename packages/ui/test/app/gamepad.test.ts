// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import {
  createGamepadSessionState,
  pickSpatialTarget,
  readStickDirection,
  shouldRepeatDirection,
  stepGamepadFrame,
  useGamepadNavigation,
  type DomDocumentLike,
  type DomElementLike,
  type GamepadHostLike,
  type RectLike,
} from '../../src/app/gamepad';

function makeRect(left: number, top: number, width = 80, height = 40): RectLike {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function makeFakeElement(opts: {
  readonly rect?: RectLike;
  readonly tagName?: string;
  readonly textContent?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly scrollable?: boolean;
}): DomElementLike & { clicked: number; focused: number } {
  const attrs = new Map<string, string>(Object.entries(opts.attrs ?? {}));
  const el: DomElementLike & { clicked: number; focused: number } = {
    tagName: opts.tagName ?? 'BUTTON',
    textContent: opts.textContent ?? null,
    scrollTop: 0,
    scrollLeft: 0,
    ...(opts.scrollable === true
      ? { scrollHeight: 800, clientHeight: 200, scrollWidth: 400, clientWidth: 400 }
      : {}),
    clicked: 0,
    focused: 0,
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value);
    },
    removeAttribute: (name: string) => {
      attrs.delete(name);
    },
    getBoundingClientRect: () => opts.rect ?? makeRect(0, 0),
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {
      el.focused += 1;
    },
    click: () => {
      el.clicked += 1;
    },
  };
  return el;
}

describe('gamepad navigation helpers', () => {
  it('picks closest spatial candidate in each cardinal direction', () => {
    const center = makeRect(100, 100, 80, 40);
    const candidates = [
      { item: 'up', rect: makeRect(100, 20) },
      { item: 'down', rect: makeRect(100, 180) },
      { item: 'left', rect: makeRect(0, 100) },
      { item: 'right', rect: makeRect(220, 100) },
    ] as const;

    expect(pickSpatialTarget(center, candidates, 'up')).toBe('up');
    expect(pickSpatialTarget(center, candidates, 'down')).toBe('down');
    expect(pickSpatialTarget(center, candidates, 'left')).toBe('left');
    expect(pickSpatialTarget(center, candidates, 'right')).toBe('right');
    expect(pickSpatialTarget(null, candidates, 'right')).toBe('up');
  });

  it('respects stick deadzone and cardinal axis dominance', () => {
    expect(readStickDirection(0.2, -0.3)).toBeNull();
    expect(readStickDirection(-0.8, 0.2)).toBe('left');
    expect(readStickDirection(0.85, 0.1)).toBe('right');
    expect(readStickDirection(0.1, -0.9)).toBe('up');
    expect(readStickDirection(0.2, 0.7)).toBe('down');
  });

  it('rate-limits held directions with initial delay and repeat interval', () => {
    const { dirState } = createGamepadSessionState();
    expect(shouldRepeatDirection(dirState, 'right', 100)).toBe(true);
    expect(shouldRepeatDirection(dirState, 'right', 250)).toBe(false);
    expect(shouldRepeatDirection(dirState, 'right', 360)).toBe(true);
    expect(shouldRepeatDirection(dirState, 'right', 420)).toBe(false);
    expect(shouldRepeatDirection(dirState, 'right', 475)).toBe(true);
    expect(shouldRepeatDirection(dirState, null, 500)).toBe(false);
    expect(shouldRepeatDirection(dirState, 'right', 510)).toBe(true);
  });

  it('routes A, R1, B, L1, X, Y, and right-stick scroll cleanly on rising edge only', () => {
    const rootEl = makeFakeElement({ tagName: 'HTML', rect: makeRect(0, 0, 1280, 720) });
    const focusedCard = makeFakeElement({ rect: makeRect(20, 200), attrs: { 'data-interactive': 'true' } });
    const yourBfCard = makeFakeElement({ rect: makeRect(20, 120), attrs: { 'data-interactive': 'true' } });
    const oppoBfCard = makeFakeElement({ rect: makeRect(20, 20), attrs: { 'data-interactive': 'true' } });
    const passBtn = makeFakeElement({ rect: makeRect(10, 100), textContent: 'Pass' });
    const undoBtn = makeFakeElement({ rect: makeRect(10, 150), attrs: { 'aria-label': 'Undo step' } });
    const inspectBtn = makeFakeElement({ rect: makeRect(200, 200), textContent: 'Inspect' });
    const scrollBox = makeFakeElement({ rect: makeRect(0, 0, 400, 200), scrollable: true });
    const dispatchedKeys: string[] = [];

    const doc: DomDocumentLike & { activeElement: DomElementLike | null; readonly dispatched: string[] } = {
      documentElement: rootEl,
      body: rootEl,
      activeElement: focusedCard,
      dispatched: dispatchedKeys,
      querySelector: (selector: string) => {
        if (selector === '.mtg-play') return rootEl;
        if (selector === '.mtg-work__scroll') return scrollBox;
        return null;
      },
      querySelectorAll: (selector: string) => {
        if (selector === '.mtg-work__scroll') return [scrollBox];
        if (selector === '.mtg-pass > button') return [passBtn];
        if (selector.includes('Undo')) return [undoBtn];
        if (selector === 'button') return [passBtn, inspectBtn, undoBtn];
        if (selector.includes("data-slot='hand'")) return [focusedCard];
        if (selector.includes("data-seat='you'")) return [yourBfCard];
        if (selector.includes("data-seat='opponent'")) return [oppoBfCard];
        return [];
      },
      dispatchEvent: (ev: unknown) => {
        const key = (ev as { readonly key?: string }).key;
        if (key !== undefined) dispatchedKeys.push(key);
        return true;
      },
    };

    rootEl.dispatchEvent = (ev: unknown) => doc.dispatchEvent?.(ev) ?? true;

    const host: GamepadHostLike = {
      document: doc,
      getComputedStyle: () => ({
        display: 'block',
        visibility: 'visible',
        overflowY: 'auto',
        overflowX: 'hidden',
      }),
      KeyboardEvent: class FakeKeyboardEvent {
        readonly key: string;
        constructor(_type: string, init?: { readonly key?: string }) {
          this.key = init?.key ?? '';
        }
      },
    };

    const session = createGamepadSessionState();
    const pressed = (idx: number, extra: { axes?: number[] } = {}) => ({
      connected: true,
      axes: extra.axes ?? [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, (_v, i) => ({ pressed: i === idx, value: i === idx ? 1 : 0 })),
    });

    // A clicks focused card once; held second frame does not double-click.
    stepGamepadFrame(host, pressed(0), session, 100);
    stepGamepadFrame(host, pressed(0), session, 120);
    expect(focusedCard.clicked).toBe(1);
    expect(rootEl.getAttribute('data-mtg-gamepad')).toBe('true');

    // R1 passes even when focused on a card.
    stepGamepadFrame(host, pressed(5), session, 150);
    expect(passBtn.clicked).toBe(1);

    // L1 cycles from hand -> your battlefield -> opponent battlefield.
    stepGamepadFrame(host, pressed(4), session, 180);
    expect(yourBfCard.focused).toBe(1);
    doc.activeElement = yourBfCard;
    stepGamepadFrame(host, pressed(-1), session, 190);
    stepGamepadFrame(host, pressed(4), session, 200);
    expect(oppoBfCard.focused).toBe(1);

    // A with no focused card (body focused) passes priority.
    doc.activeElement = rootEl;
    stepGamepadFrame(host, pressed(0), session, 230);
    expect(passBtn.clicked).toBe(2);

    // X clicks Inspect; Y clicks Undo; B dispatches Escape; right stick scrolls.
    stepGamepadFrame(host, pressed(2), session, 260);
    expect(inspectBtn.clicked).toBe(1);
    stepGamepadFrame(host, pressed(3), session, 290);
    expect(undoBtn.clicked).toBe(1);
    stepGamepadFrame(host, pressed(1), session, 320);
    expect(dispatchedKeys).toContain('Escape');
    stepGamepadFrame(host, pressed(-1, { axes: [0, 0, 0, 0.75] }), session, 350);
    expect(scrollBox.scrollTop).toBeGreaterThan(0);
  });

  it('starts zero rAF polling when no gamepad is connected', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const rafSpy = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('navigator', { getGamepads: () => [] });

    function Probe() {
      useGamepadNavigation();
      return createElement('div');
    }

    const doc = (globalThis as unknown as { readonly document: { createElement(tag: string): HTMLElement } })
      .document;
    const container = doc.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(createElement(Probe));
    });
    expect(rafSpy).not.toHaveBeenCalled();
    act(() => {
      root.unmount();
    });
    vi.unstubAllGlobals();
  });
});
