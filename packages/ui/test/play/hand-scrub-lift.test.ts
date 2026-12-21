// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { exampleCard } from '@mtg/dsl';
import type { Choice, GameSession, GameState } from '@mtg/kernel';
import { botSeat, humanSeat, pendingDecision, scenario, simpleAgent } from '@mtg/kernel';
import { Hand } from '../../src/board/Hand';
import type { HandCard } from '../../src/board/Hand';
import { PlayView } from '../../src/routes/play/PlayView';
import type { SeatNames } from '../../src/routes/play/position';

afterEach(cleanup);

const NAMES: SeatNames = ['You', 'Bot'];
const VIEWER = 0;

const MOUNTAIN = exampleCard('slc-mountain');
const RAIDER = exampleCard('slc-emberflow-raider');
const LASH = exampleCard('slc-lightning-lash');
const GOLEM = exampleCard('slc-ironclad-golem');
const DRAKE = exampleCard('slc-windrider-drake');

interface HostElement {
  className: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  querySelector(selector: string): HostElement | null;
  querySelectorAll(selector: string): ArrayLike<HostElement>;
  getBoundingClientRect: () => {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  };
  dispatchEvent(event: unknown): boolean;
  readonly textContent: string | null;
}

function asEl(value: unknown): HostElement {
  return value as HostElement;
}

function touchPointerEvent(
  type: string,
  coords: {
    readonly x: number;
    readonly y: number;
    readonly pointerId?: number;
    readonly pointerType?: string;
  },
): unknown {
  const Ctor = (
    globalThis as unknown as {
      readonly MouseEvent: new (
        type: string,
        init: { bubbles: boolean; cancelable: boolean; clientX: number; clientY: number; button: number },
      ) => Record<string, unknown>;
    }
  ).MouseEvent;
  const event = new Ctor(type, {
    bubbles: true,
    cancelable: true,
    clientX: coords.x,
    clientY: coords.y,
    button: 0,
  });
  Object.defineProperty(event, 'pointerId', { value: coords.pointerId ?? 1 });
  Object.defineProperty(event, 'pointerType', { value: coords.pointerType ?? 'touch' });
  return event;
}

function mockHandGeometry(root: HostElement): {
  readonly row: HostElement;
  readonly slots: readonly HostElement[];
} {
  const row = root.querySelector(".mtg-zone__body[data-layout='rail']");
  if (row === null) throw new Error('missing hand row');
  row.getBoundingClientRect = () => ({
    left: 20,
    right: 340,
    top: 500,
    bottom: 600,
    width: 320,
    height: 100,
  });
  const slots = Array.from(root.querySelectorAll(".mtg-slot[data-slot='hand'][data-permanent-key]"));
  slots.forEach((slot, index) => {
    const left = 24 + index * 80;
    slot.getBoundingClientRect = () => ({
      left,
      right: left + 72,
      top: 504,
      bottom: 596,
      width: 72,
      height: 92,
    });
  });
  return { row, slots };
}

function skirmishSession(decisions = 0): GameSession {
  const state: GameState = scenario({
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: DRAKE, controller: 1 },
    ],
    hands: [[MOUNTAIN, GOLEM, RAIDER, LASH], []],
  }).state;
  const pending = pendingDecision(state);
  if (pending === null) throw new Error('expected pending decision');
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: [],
    result: null,
    pending,
    choices: [],
    decisions,
    beat: null,
    committed: null,
  };
}

describe('read-first hand scrub on touch pointers', () => {
  it('previews playable and unplayable cards under the finger and swallows trailing click with 0 actions or reorders', () => {
    const onChoose = vi.fn();
    const { container } = render(
      h(PlayView, {
        session: skirmishSession(),
        viewer: VIEWER,
        names: NAMES,
        onChoose,
      }),
    );
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);
    expect(slots).toHaveLength(4);

    const firstKey = slots[0]!.getAttribute('data-permanent-key')!;
    const secondKey = slots[1]!.getAttribute('data-permanent-key')!;
    const thirdKey = slots[2]!.getAttribute('data-permanent-key')!;

    // Mountain is playable, Golem is unplayable, Raider is playable.
    expect(slots[0]!.querySelector('.mtg-card')?.getAttribute('data-interactive')).toBe('true');
    expect(slots[1]!.querySelector('.mtg-card')?.getAttribute('data-interactive')).toBe('false');
    expect(slots[2]!.querySelector('.mtg-card')?.getAttribute('data-interactive')).toBe('true');

    // Touch down on card 0 and slide sideways past PRESS_SLOP_PX.
    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 76, y: 550 }));
    });
    let scrub = root.querySelector('.mtg-hand-scrub');
    expect(scrub).not.toBeNull();
    expect(scrub?.getAttribute('data-card-key')).toBe(firstKey);
    expect(scrub?.querySelector(".mtg-card[data-size='full']")?.textContent).toContain('Mountain');

    // Slide onto unplayable card 1 (Ironclad Golem).
    act(() => {
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 140, y: 550 }));
    });
    scrub = root.querySelector('.mtg-hand-scrub');
    expect(scrub?.getAttribute('data-card-key')).toBe(secondKey);
    expect(scrub?.querySelector(".mtg-card[data-size='full']")?.textContent).toContain('Ironclad Golem');

    // Slide onto playable card 2 (Emberflow Raider).
    act(() => {
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 220, y: 550 }));
    });
    scrub = root.querySelector('.mtg-hand-scrub');
    expect(scrub?.getAttribute('data-card-key')).toBe(thirdKey);
    expect(scrub?.querySelector(".mtg-card[data-size='full']")?.textContent).toContain('Emberflow Raider');

    // Lift finger and deliver trailing synthetic click: preview clears and nothing is played/opened/reordered.
    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 220, y: 550 }));
    });
    expect(root.querySelector('.mtg-hand-scrub')).toBeNull();
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();

    const targetFace = slots[2]!.querySelector('.mtg-card')!;
    fireEvent.click(targetFace as unknown as Element, { detail: 1 });

    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(root.querySelector('.mtg-picker')).toBeNull();
    const afterKeys = Array.from(
      root.querySelectorAll(".mtg-slot[data-slot='hand'][data-permanent-key]"),
    ).map((slot) => slot.getAttribute('data-permanent-key'));
    expect(afterKeys).toEqual([firstKey, secondKey, thirdKey, slots[3]!.getAttribute('data-permanent-key')]);
  });

  it('horizontal scroll (|dx| > |dy|) never triggers lift-to-play or selection even if y drifts slightly', () => {
    const onSelect = vi.fn();
    const onMove = vi.fn();
    const cards: readonly HandCard[] = [
      { key: 'h1', card: RAIDER, playable: true },
      { key: 'h2', card: GOLEM, playable: false },
    ];
    const { container } = render(h(Hand, { label: 'Hand', cards, onSelect, onMove }));
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);

    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 50, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 80, y: 545 }));
      // Once in horizontal scrub, drifting up past the row top still stays in scrub mode.
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 140, y: 450 }));
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 140, y: 450 }));
    });
    fireEvent.click(slots[0]!.querySelector('.mtg-card') as unknown as Element, { detail: 1 });

    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();
    expect(root.querySelector('.mtg-hand-scrub')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('vertical lift-to-play shortcut (Option A)', () => {
  it('shows non-jumping cues below/above threshold and calls onSelect once on release past threshold', () => {
    const onSelect = vi.fn();
    const onMove = vi.fn();
    const cards: readonly HandCard[] = [
      { key: 'h1', card: RAIDER, playable: true },
      { key: 'h2', card: GOLEM, playable: false },
    ];
    const { container } = render(h(Hand, { label: 'Hand', cards, onSelect, onMove, decisionRevision: 1 }));
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);

    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 520 }));
    });
    let cue = root.querySelector('.mtg-hand-lift-cue');
    expect(cue).not.toBeNull();
    expect(cue?.getAttribute('data-ready')).toBe('false');
    expect(cue?.textContent).toBe('Drop back to cancel');

    // Cross threshold: dy = -90 (<= -48) and y = 460 (<= rowTop 500 - 24 = 476).
    act(() => {
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 460 }));
    });
    cue = root.querySelector('.mtg-hand-lift-cue');
    expect(cue?.getAttribute('data-ready')).toBe('true');
    expect(cue?.textContent).toBe('Release to play Emberflow Raider');

    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 60, y: 460 }));
    });
    // Trailing synthetic click must be swallowed so onSelect fires only once.
    fireEvent.click(slots[0]!.querySelector('.mtg-card') as unknown as Element, { detail: 1 });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]?.key).toBe('h1');
    expect(onMove).not.toHaveBeenCalled();
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();
    expect(
      (
        globalThis as { readonly document?: { querySelectorAll(s: string): ArrayLike<unknown> } }
      ).document?.querySelectorAll("[data-drag-ghost='true']"),
    ).toHaveLength(0);
  });

  it('routes lifted spell through PlayView selection/targeting path without bypassing kernel enumeration', () => {
    const onChoose = vi.fn<(choice: Choice) => void>();
    const { container } = render(
      h(PlayView, {
        session: skirmishSession(),
        viewer: VIEWER,
        names: NAMES,
        onChoose,
      }),
    );
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);
    // Lightning Lash is the 4th card in hand and requires a target + payment confirmation.
    const lashSlot = slots[3]!;
    expect(lashSlot.textContent).toContain('Lightning Lash');

    act(() => {
      lashSlot.dispatchEvent(touchPointerEvent('pointerdown', { x: 300, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 300, y: 450 }));
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 300, y: 450 }));
    });
    fireEvent.click(lashSlot.querySelector('.mtg-card') as unknown as Element, { detail: 1 });

    // Staged cast panel opens rather than bypassing targeting/payment enumeration.
    expect(screen.queryByRole('group', { name: 'Casting Lightning Lash' })).not.toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('produces 0 actions on pointercancel, below-threshold drop, drop-back cancel, unplayable card lift, and stale decisionRevision', () => {
    const onSelect = vi.fn();
    const onMove = vi.fn();
    const cards: readonly HandCard[] = [
      { key: 'h1', card: RAIDER, playable: true },
      { key: 'h2', card: GOLEM, playable: false },
    ];
    const { container, rerender } = render(
      h(Hand, { label: 'Hand', cards, onSelect, onMove, decisionRevision: 10 }),
    );
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);

    // 1. pointercancel mid-lift past threshold
    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 450 }));
      row.dispatchEvent(touchPointerEvent('pointercancel', { x: 60, y: 450 }));
    });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();

    // 2. Lift past threshold then drop back below threshold over hand -> cancel with 0 actions & 0 reorders
    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 450 }));
    });
    expect(root.querySelector('.mtg-hand-lift-cue')?.getAttribute('data-ready')).toBe('true');

    act(() => {
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 530 }));
    });
    expect(root.querySelector('.mtg-hand-lift-cue')?.getAttribute('data-ready')).toBe('false');

    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 60, y: 530 }));
    });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();

    // 3. Lift unplayable card past threshold -> 0 actions, no play cue
    act(() => {
      slots[1]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 140, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 140, y: 450 }));
    });
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();
    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 140, y: 450 }));
    });
    expect(onSelect).not.toHaveBeenCalled();

    // 4. Stale decisionRevision mid-drag -> aborts safely with 0 actions & 0 reorders
    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 450 }));
    });
    expect(root.querySelector('.mtg-hand-lift-cue')?.getAttribute('data-ready')).toBe('true');

    rerender(h(Hand, { label: 'Hand', cards, onSelect, onMove, decisionRevision: 11 }));
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();

    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 60, y: 450 }));
    });
    fireEvent.click(slots[0]!.querySelector('.mtg-card') as unknown as Element, { detail: 1 });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('aborts safely in PlayView when session.decisions advances mid-lift', () => {
    const onChoose = vi.fn();
    const { container, rerender } = render(
      h(PlayView, {
        session: skirmishSession(0),
        viewer: VIEWER,
        names: NAMES,
        onChoose,
      }),
    );
    const root = asEl(container);
    const { row, slots } = mockHandGeometry(root);

    act(() => {
      slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
      row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 450 }));
    });
    expect(root.querySelector('.mtg-hand-lift-cue')?.getAttribute('data-ready')).toBe('true');

    // Decision advances mid-drag.
    rerender(
      h(PlayView, {
        session: skirmishSession(1),
        viewer: VIEWER,
        names: NAMES,
        onChoose,
      }),
    );

    act(() => {
      row.dispatchEvent(touchPointerEvent('pointerup', { x: 60, y: 450 }));
    });
    expect(onChoose).not.toHaveBeenCalled();
    expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();
  });

  it('yields to ready Momir avatar drop instead of triggering lift-to-play on touch', () => {
    const onSelect = vi.fn();
    const onDrop = vi.fn();
    const doc = (
      globalThis as unknown as {
        readonly document?: {
          readonly body?: {
            appendChild(node: unknown): void;
          };
          createElement?(tag: string): HostElement & { remove(): void };
        };
      }
    ).document;
    const momirBtn = doc?.createElement?.('button');
    expect(momirBtn).toBeDefined();
    momirBtn!.className = 'mtg-btn mtg-avatar-action';
    momirBtn!.setAttribute('data-ready', 'true');
    momirBtn!.setAttribute('data-avatar-key', 'avatar-momir');
    momirBtn!.getBoundingClientRect = () => ({
      left: 260,
      right: 340,
      top: 410,
      bottom: 454,
      width: 80,
      height: 44,
    });
    doc?.body?.appendChild(momirBtn);

    try {
      const cards: readonly HandCard[] = [{ key: 'h1', card: MOUNTAIN, playable: true }];
      const { container } = render(
        h(Hand, {
          label: 'Hand',
          cards,
          onSelect,
          avatarDrop: { cardKeys: new Set(['h1']), onDrop },
          decisionRevision: 1,
        }),
      );
      const root = asEl(container);
      const { row, slots } = mockHandGeometry(root);

      act(() => {
        slots[0]!.dispatchEvent(touchPointerEvent('pointerdown', { x: 60, y: 550 }));
        row.dispatchEvent(touchPointerEvent('pointermove', { x: 60, y: 510 }));
        row.dispatchEvent(touchPointerEvent('pointermove', { x: 300, y: 430 }));
      });
      expect(momirBtn!.getAttribute('data-drop-hover')).toBe('true');
      expect(root.querySelector('.mtg-hand-lift-cue')).toBeNull();

      act(() => {
        row.dispatchEvent(touchPointerEvent('pointerup', { x: 300, y: 430 }));
      });
      expect(onDrop).toHaveBeenCalledExactlyOnceWith('h1', 'avatar-momir');
      expect(onSelect).not.toHaveBeenCalled();
    } finally {
      momirBtn?.remove();
    }
  });
});
