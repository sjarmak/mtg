// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectView } from '@mtg/engine';
import { exampleCard } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import {
  backendStackPresentationKey,
  kernelStackPresentationKey,
  LEARNING_FIRST_TIME_NOTE,
  READ_PAUSE_NO_RESPONSE_NOTE,
  ReadPaceControl,
  useReadPace,
} from '../../src/routes/play/read-pace';
import { useStackHold } from '../../src/routes/play/stack-hold';
import { priorityFoot } from '../../src/routes/play/priority';

function Reading({
  held = 'spell:1',
  presentationKey,
}: {
  readonly held?: string | null;
  readonly presentationKey?: string | null;
}): ReturnType<typeof createElement> {
  const preference = useReadPace();
  const done = (): void => {
    completed.push(held);
  };
  const status = useStackHold(held, preference.pace, done, presentationKey);
  return createElement(
    'div',
    {
      'data-waiting': String(status.waitingForContinue),
      'data-learning-first': String(status.learningFirstTime),
    },
    createElement(ReadPaceControl, preference),
  );
}

const completed: (string | null)[] = [];

afterEach(() => {
  cleanup();
  localStorage.clear();
  completed.length = 0;
  vi.useRealTimers();
});

describe('card reading time', () => {
  it('keeps the existing short default, remembers a longer pause and changes no action by itself', () => {
    vi.useFakeTimers();
    const view = render(createElement(Reading));
    const control = screen.getByRole('combobox', { name: 'Card read time' });
    expect((control as { readonly value: string }).value).toBe('short');
    act(() => vi.advanceTimersByTime(1499));
    expect(completed).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(completed).toEqual(['spell:1']);
    completed.length = 0;
    fireEvent.change(control, { target: { value: 'long' } });
    act(() => vi.advanceTimersByTime(5999));
    expect(completed).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(completed).toEqual(['spell:1']);
    view.unmount();
    render(createElement(Reading));
    expect(
      (screen.getByRole('combobox', { name: 'Card read time' }) as { readonly value: string }).value,
    ).toBe('long');
  });

  it('waits for Continue, cancels the old timer, and allows turning the delay off', () => {
    vi.useFakeTimers();
    render(createElement(Reading));
    fireEvent.change(screen.getByRole('combobox', { name: 'Card read time' }), {
      target: { value: 'hold' },
    });
    act(() => vi.advanceTimersByTime(60_000));
    expect(completed).toEqual([]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Card read time' }), {
      target: { value: 'off' },
    });
    expect(completed).toEqual([]);
    act(() => vi.advanceTimersByTime(0));
    expect(completed).toEqual(['spell:1']);
  });

  it('cancels a dismissed reveal and gives a new spell its full reading time', () => {
    vi.useFakeTimers();
    const view = render(createElement(Reading));
    act(() => vi.advanceTimersByTime(1000));
    view.rerender(createElement(Reading, { held: 'spell:2' }));
    act(() => vi.advanceTimersByTime(500));
    expect(completed).toEqual([]);
    act(() => vi.advanceTimersByTime(1000));
    expect(completed).toEqual(['spell:2']);
    view.rerender(createElement(Reading, { held: 'spell:3' }));
    view.rerender(createElement(Reading, { held: null }));
    act(() => vi.advanceTimersByTime(10_000));
    expect(completed).toEqual(['spell:2']);
  });

  it('holds only the first unfamiliar card+face/mode in Learning set pace and flows repeats normally', () => {
    vi.useFakeTimers();
    localStorage.setItem('mtg.play.read-pace', 'learning');
    const view = render(
      createElement(Reading, { held: 'stack:1:o1', presentationKey: 'card:Lightning Lash|via:cast' }),
    );
    const control = screen.getByRole('combobox', { name: 'Card read time' });
    expect((control as { readonly value: string }).value).toBe('learning');
    expect(screen.getByRole('option', { name: 'Learning set (first time only)' })).toBeTruthy();

    // First presentation holds indefinitely even across re-renders of the same beat.
    act(() => vi.advanceTimersByTime(60_000));
    expect(completed).toEqual([]);
    view.rerender(
      createElement(Reading, { held: 'stack:1:o1', presentationKey: 'card:Lightning Lash|via:cast' }),
    );
    act(() => vi.advanceTimersByTime(10_000));
    expect(completed).toEqual([]);

    // Player presses Continue (beat clears), then bot casts the same card+mode again: flows normally (0ms).
    view.rerender(createElement(Reading, { held: null, presentationKey: null }));
    view.rerender(
      createElement(Reading, { held: 'stack:3:o9', presentationKey: 'card:Lightning Lash|via:cast' }),
    );
    act(() => vi.advanceTimersByTime(0));
    expect(completed).toEqual(['stack:3:o9']);

    // Different mode or face on the same card is unfamiliar and holds once.
    completed.length = 0;
    view.rerender(
      createElement(Reading, { held: 'stack:4:o12', presentationKey: 'card:Lightning Lash|via:cast|mode:1' }),
    );
    act(() => vi.advanceTimersByTime(30_000));
    expect(completed).toEqual([]);

    // Repeat of that second mode flows normally too.
    view.rerender(createElement(Reading, { held: null, presentationKey: null }));
    view.rerender(
      createElement(Reading, { held: 'stack:5:o15', presentationKey: 'card:Lightning Lash|via:cast|mode:1' }),
    );
    act(() => vi.advanceTimersByTime(0));
    expect(completed).toEqual(['stack:5:o15']);
  });

  it('builds stable presentation keys separating modes/faces while ignoring target ids', () => {
    const bolt = exampleCard('slc-lightning-lash');
    const base = scenario({ hands: [[], [bolt]] }).state;
    const oid = base.players[1].hand[0]!;
    const entryA = {
      oid,
      controller: 1 as const,
      targets: [{ kind: 'player' as const, player: 0 as const }],
      ability: null,
      mode: 0,
      triggerContext: null,
      x: null,
      sourceCharacteristics: null,
    };
    const entryB = {
      ...entryA,
      targets: [{ kind: 'player' as const, player: 1 as const }],
    };
    const entryMode1 = {
      ...entryA,
      mode: 1,
    };
    const beat = { kind: 'stack' as const, oid, player: 1 as const, via: 'cast' as const };
    const keyA = kernelStackPresentationKey(beat, { ...base, stack: [entryA] });
    const keyB = kernelStackPresentationKey(beat, { ...base, stack: [entryB] });
    const keyMode1 = kernelStackPresentationKey(beat, { ...base, stack: [entryMode1] });
    expect(keyA).toBe(keyB);
    expect(keyMode1).not.toBe(keyA);

    const viewObj = (oidVal: string, modes: readonly string[]): ObjectView => ({
      oid: oidVal,
      name: 'Azorius Charm',
      typeLine: 'Instant',
      power: null,
      toughness: null,
      tapped: false,
      attacking: false,
      damage: 0,
      controller: 1,
      counters: {},
      stackItem: { id: oidVal, kind: 'spell', description: 'Azorius Charm', modes, targets: [] },
    });
    expect(backendStackPresentationKey(viewObj('s1', ['Draw a card']))).toBe(
      backendStackPresentationKey(viewObj('s2', ['Draw a card'])),
    );
    expect(backendStackPresentationKey(viewObj('s1', ['Draw a card']))).not.toBe(
      backendStackPresentationKey(viewObj('s2', ['Creatures gain lifelink'])),
    );
  });

  it('clarifies Continue on a reading pause with no response opportunity', () => {
    const onContinue = vi.fn();
    render(
      priorityFoot({
        holder: 1,
        names: ['You', 'Bot'],
        stackDepth: 1,
        overYourOwn: false,
        stepText: 'Main phase',
        passAt: null,
        onPass: vi.fn(),
        onContinue,
        continueNote: LEARNING_FIRST_TIME_NOTE,
      }),
    );
    const button = screen.getByRole('button', { name: 'Continue' });
    expect((button as { getAttribute(name: string): string | null }).getAttribute('aria-description')).toBe(
      LEARNING_FIRST_TIME_NOTE,
    );
    expect(screen.getByText(LEARNING_FIRST_TIME_NOTE)).toBeTruthy();
    expect(READ_PAUSE_NO_RESPONSE_NOTE).toContain('no response available');
    fireEvent.click(button);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
