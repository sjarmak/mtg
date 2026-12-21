// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { botSeat, chooseAction, createSession, humanSeat, simpleAgent } from '@mtg/kernel';
import { MOMIR_DECK } from '../../src/lab/curated-momir';
import { PlayView } from '../../src/routes/play/PlayView';

interface HostEl {
  getAttribute(name: string): string | null;
  querySelector(selector: string): HostEl | null;
  querySelectorAll(selector: string): ArrayLike<HostEl>;
  getBoundingClientRect: () => {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  };
  dispatchEvent(event: unknown): boolean;
}

function asEl(value: unknown): HostEl {
  return value as HostEl;
}

function pointerEvent(type: string, coords: { x: number; y: number }, pointerType = 'mouse'): unknown {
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
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
}

function readyMomirSession() {
  const creatures = EXAMPLE_CARDS.filter((c) => c.kind === 'creature');
  let session = createSession(
    {
      seed: 'momir-drag-test/v0',
      decks: [
        { name: 'You', cards: MOMIR_DECK },
        { name: 'Opponent', cards: MOMIR_DECK },
      ],
      momirPool: creatures,
      startingPlayer: 0,
    },
    [humanSeat('You'), botSeat(simpleAgent('Opponent'))],
  );
  // Keep opening hands and play a land so Momir has X options (e.g., X=1) ready in main phase.
  for (let guard = 0; guard < 20; guard += 1) {
    const pending = session.pending;
    if (pending === null) break;
    if (pending.kind === 'mulligan') {
      const keep = pending.options.find((o) => o.type === 'keepHand') ?? pending.options[0]!;
      session = chooseAction(session, keep);
      continue;
    }
    const playLand = pending.options.find((o) => o.type === 'playLand');
    if (playLand !== undefined) {
      session = chooseAction(session, playLand);
      continue;
    }
    if (pending.options.some((o) => o.type === 'activateMomir')) break;
    const pass = pending.options.find((o) => o.type === 'passPriority') ?? pending.options[0]!;
    session = chooseAction(session, pass);
  }
  return session;
}

afterEach(() => {
  cleanup();
});

describe('Momir drag-land-to-avatar gesture', () => {
  it('dragging a land onto the Momir button opens the X chooser and immediately activates on X selection', () => {
    const session = readyMomirSession();
    const pending = session.pending;
    expect(pending).not.toBeNull();
    const momirOptions = pending!.options.filter((o) => o.type === 'activateMomir');
    expect(momirOptions.length).toBeGreaterThan(0);

    const onChoose = vi.fn();
    const { container } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose,
      }),
    );

    const root = asEl(container);
    const momirBtn = root.querySelector(".mtg-avatar-action[data-ready='true']");
    expect(momirBtn).not.toBeNull();
    momirBtn!.getBoundingClientRect = () => ({
      left: 520,
      right: 600,
      top: 300,
      bottom: 344,
      width: 80,
      height: 44,
    });

    const handSlots = Array.from(root.querySelectorAll(".mtg-slot[data-slot='hand'][data-permanent-key]"));
    expect(handSlots.length).toBeGreaterThan(0);
    const draggedSlot = handSlots[0]!;
    const draggedKey = draggedSlot.getAttribute('data-permanent-key')!;
    draggedSlot.getBoundingClientRect = () => ({
      left: 40,
      right: 120,
      top: 290,
      bottom: 390,
      width: 80,
      height: 100,
    });

    const row = root.querySelector(".mtg-zone__body[data-layout='rail']")!;

    // Drag the land from its slot over the Momir button and release.
    act(() => {
      draggedSlot.dispatchEvent(pointerEvent('pointerdown', { x: 80, y: 340 }));
      row.dispatchEvent(pointerEvent('pointermove', { x: 260, y: 330 }));
      row.dispatchEvent(pointerEvent('pointermove', { x: 560, y: 320 }));
    });
    expect(momirBtn!.getAttribute('data-drop-hover')).toBe('true');

    act(() => {
      row.dispatchEvent(pointerEvent('pointerup', { x: 560, y: 320 }));
    });
    expect(momirBtn!.getAttribute('data-drop-hover')).toBeNull();

    // The X picker should now be open with the dragged land already queued as the discard.
    const xChoices = pending!.options.filter((o) => o.type === 'activateMomir' && o.discard === draggedKey);
    expect(xChoices.length).toBeGreaterThan(0);
    const chosenX = xChoices[0]!.type === 'activateMomir' ? xChoices[0]!.x : 0;
    expect(screen.getByText(/Choose a value for X/i)).toBeTruthy();

    // Clicking the X option immediately submits activateMomir with that dragged land.
    const xButton = screen.getByRole('button', { name: new RegExp(`^X\\s*=\\s*${String(chosenX)}$`) });
    fireEvent.click(xButton);

    expect(onChoose).toHaveBeenCalledTimes(1);
    const chosenIndex = onChoose.mock.calls[0]?.[0] as number;
    const chosenAction = pending!.options[chosenIndex];
    expect(chosenAction).toEqual({
      type: 'activateMomir',
      player: 0,
      x: chosenX,
      discard: draggedKey,
    });
  });

  it('releasing a dragged land away from the Momir button does not trigger Momir', () => {
    const session = readyMomirSession();
    const onChoose = vi.fn();
    const { container } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose,
      }),
    );

    const root = asEl(container);
    const momirBtn = root.querySelector(".mtg-avatar-action[data-ready='true']")!;
    momirBtn.getBoundingClientRect = () => ({
      left: 520,
      right: 600,
      top: 300,
      bottom: 344,
      width: 80,
      height: 44,
    });
    const draggedSlot = root.querySelector(".mtg-slot[data-slot='hand'][data-permanent-key]")!;
    draggedSlot.getBoundingClientRect = () => ({
      left: 40,
      right: 120,
      top: 290,
      bottom: 390,
      width: 80,
      height: 100,
    });
    const row = root.querySelector(".mtg-zone__body[data-layout='rail']")!;

    act(() => {
      draggedSlot.dispatchEvent(pointerEvent('pointerdown', { x: 80, y: 340 }));
      row.dispatchEvent(pointerEvent('pointermove', { x: 200, y: 200 }));
      row.dispatchEvent(pointerEvent('pointerup', { x: 200, y: 200 }));
    });

    expect(screen.queryByText(/Choose a value for X/i)).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('touch dragging the rightmost card straight right onto the Momir button lifts instead of getting stuck in hand scrub', () => {
    const session = readyMomirSession();
    const pending = session.pending!;
    const onChoose = vi.fn();
    const { container } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose,
      }),
    );

    const root = asEl(container);
    const momirBtn = root.querySelector(".mtg-avatar-action[data-ready='true']")!;
    momirBtn.getBoundingClientRect = () => ({
      left: 520,
      right: 600,
      top: 300,
      bottom: 344,
      width: 80,
      height: 44,
    });

    const row = root.querySelector(".mtg-zone__body[data-layout='rail']")!;
    const handSlots = Array.from(row.querySelectorAll(".mtg-slot[data-slot='hand'][data-permanent-key]"));
    expect(handSlots.length).toBeGreaterThan(1);
    const rightmostSlot = handSlots[handSlots.length - 1]!;
    const rightmostKey = rightmostSlot.getAttribute('data-permanent-key')!;
    rightmostSlot.getBoundingClientRect = () => ({
      left: 420,
      right: 490,
      top: 290,
      bottom: 390,
      width: 70,
      height: 100,
    });

    // Pure horizontal touch drag straight right from rightmost card onto Momir button.
    act(() => {
      rightmostSlot.dispatchEvent(pointerEvent('pointerdown', { x: 455, y: 340 }, 'touch'));
      row.dispatchEvent(pointerEvent('pointermove', { x: 485, y: 340 }, 'touch'));
      row.dispatchEvent(pointerEvent('pointermove', { x: 540, y: 330 }, 'touch'));
    });
    expect(momirBtn.getAttribute('data-drop-hover')).toBe('true');

    act(() => {
      row.dispatchEvent(pointerEvent('pointerup', { x: 540, y: 330 }, 'touch'));
    });
    expect(screen.getByText(/Choose a value for X/i)).toBeTruthy();

    const momirChoice = pending.options.find(
      (o) => o.type === 'activateMomir' && o.discard === rightmostKey,
    )!;
    const chosenX = momirChoice.type === 'activateMomir' ? momirChoice.x : 0;
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^X\\s*=\\s*${String(chosenX)}$`) }));
    expect(onChoose).toHaveBeenCalledTimes(1);
    const chosenIndex = onChoose.mock.calls[0]?.[0] as number;
    expect(pending.options[chosenIndex]).toEqual({
      type: 'activateMomir',
      player: 0,
      x: chosenX,
      discard: rightmostKey,
    });
  });
});
