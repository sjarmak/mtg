// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadPaceControl, useReadPace } from '../../src/routes/play/read-pace';
import { useStackHold } from '../../src/routes/play/stack-hold';

function Reading({ held = 'spell:1' }: { readonly held?: string | null }): ReturnType<typeof createElement> {
  const preference = useReadPace();
  const done = (): void => {
    completed.push(held);
  };
  useStackHold(held, preference.pace, done);
  return createElement(ReadPaceControl, preference);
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
});
