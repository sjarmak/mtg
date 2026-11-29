// @vitest-environment jsdom
/**
 * The optional per-pick clock: off unless switched on, and when on, a pick that
 * runs out of time is made through the ordinary pick path.
 *
 * Fake timers move the clock; nothing here waits on a real one. The draft that
 * continues after an expiry is the evidence that the auto-pick was an ordinary
 * pick: the next pack is offered, and the link's pick log grew by the card the
 * rule says it should have taken.
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DRAFTMANCER_SIMPLE_BOT_POLICY } from '@mtg/draft-export';
import { DraftRoute } from '../../src/routes/DraftRoute';
import type { DraftRouteParams } from '../../src/routes/DraftRoute';
import {
  clockText,
  PICK_CLOCK_KEY,
  pickAllowanceSeconds,
  readPickClockEnabled,
  secondsLeft,
} from '../../src/routes/draft/pick-clock';

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);
const SET: readonly Card[] = (
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { cards: unknown[] }
).cards.map((card) => parseCard(card));

interface ElementLike {
  readonly querySelectorAll: (selector: string) => ArrayLike<ElementLike>;
  readonly getAttribute: (name: string) => string | null;
  readonly textContent: string | null;
}
const el = (value: unknown): ElementLike => value as ElementLike;

interface Storage {
  clear(): void;
  setItem(key: string, value: string): void;
}
const storage = (): Storage => (globalThis as unknown as { localStorage: Storage }).localStorage;

beforeEach(() => storage().clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  storage().clear();
});

describe('the clock arithmetic', () => {
  it('gives a full pack more time than the last card, and counts down to zero', () => {
    expect(pickAllowanceSeconds(15)).toBe(80);
    expect(pickAllowanceSeconds(1)).toBe(10);
    expect(secondsLeft(1, 0, 0)).toBe(10);
    // Rounded up, so 0 means the time is really gone and not 0.4s left.
    expect(secondsLeft(1, 0, 9_600)).toBe(1);
    expect(secondsLeft(1, 0, 10_000)).toBe(0);
    expect(secondsLeft(1, 0, 99_000)).toBe(0);
    expect(clockText(65)).toBe('1:05');
    expect(clockText(9)).toBe('0:09');
  });

  it('is off by default, and only an explicit on turns it on', () => {
    expect(readPickClockEnabled()).toBe(false);
    storage().setItem(PICK_CLOCK_KEY, 'yes');
    expect(readPickClockEnabled()).toBe(false);
    storage().setItem(PICK_CLOCK_KEY, 'on');
    expect(readPickClockEnabled()).toBe(true);
  });
});

function Route(props: { readonly seen: (params: DraftRouteParams) => void }): ReturnType<typeof DraftRoute> {
  const [params, setParams] = useState<DraftRouteParams>({
    seed: 'clock/one',
    picks: '',
    bot: DRAFTMANCER_SIMPLE_BOT_POLICY,
  });
  props.seen(params);
  return h(DraftRoute, {
    set: { status: 'ready', cards: SET },
    params,
    onSetParams: (next) => setParams((current) => ({ ...current, ...next })),
  });
}

function pickLog(params: DraftRouteParams | null): readonly string[] {
  return params?.picks === undefined || params.picks === '' ? [] : (JSON.parse(params.picks) as string[]);
}

function packButtons(): readonly ElementLike[] {
  const pack = el(screen.getByRole('group', { name: /draft pack/i }));
  return Array.from(pack.querySelectorAll('button'));
}

describe('the clock on the pack screen', () => {
  it('draws nothing and never picks while it is off', () => {
    vi.useFakeTimers();
    let latest: DraftRouteParams | null = null;
    render(h(Route, { seen: (params) => (latest = params) }));
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByRole('button', { name: 'Timed picks: off' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(screen.getByText('Pack 1 · Pick 1')).toBeTruthy();
    expect(pickLog(latest)).toEqual([]);
  });

  it('takes the selected card when the time runs out', () => {
    vi.useFakeTimers();
    let latest: DraftRouteParams | null = null;
    render(h(Route, { seen: (params) => (latest = params) }));
    fireEvent.click(screen.getByRole('button', { name: 'Timed picks: off' }));
    const timer = el(screen.getByRole('timer'));
    expect(timer.getAttribute('aria-label')).toMatch(/^Pick clock: \d+ seconds left$/u);

    // Choose the last card drawn, so a wrong rule (take the first) is visible.
    const faces = packButtons();
    const last = faces.at(-1);
    if (last === undefined) throw new Error('an empty pack');
    fireEvent.click(last as never);
    const commit = el(screen.getByRole('button', { name: /^Pick .+/ }));
    const chosenName = (commit.textContent ?? '').replace(/^Pick /u, '');

    const packSize = faces.length;
    act(() => {
      vi.advanceTimersByTime(pickAllowanceSeconds(packSize) * 1000 + 500);
    });
    expect(screen.getByText('Pack 1 · Pick 2')).toBeTruthy();
    const taken = pickLog(latest);
    expect(taken).toHaveLength(1);
    expect(SET.find((card) => card.id === taken[0])?.name).toBe(chosenName);
    // A new pack starts a fresh allowance.
    expect(el(screen.getByRole('timer')).textContent).toBe(clockText(pickAllowanceSeconds(packSize - 1)));
  });

  it('takes the first card in drawn order when nothing is selected', () => {
    vi.useFakeTimers();
    let latest: DraftRouteParams | null = null;
    render(h(Route, { seen: (params) => (latest = params) }));
    fireEvent.click(screen.getByRole('button', { name: 'Timed picks: off' }));
    const faces = packButtons();
    const firstLabel = faces[0]?.getAttribute('aria-label') ?? '';
    act(() => {
      vi.advanceTimersByTime(pickAllowanceSeconds(faces.length) * 1000 + 500);
    });
    expect(screen.getByText('Pack 1 · Pick 2')).toBeTruthy();
    const taken = pickLog(latest);
    expect(taken).toHaveLength(1);
    const name = SET.find((card) => card.id === taken[0])?.name ?? '?';
    expect(firstLabel.startsWith(name)).toBe(true);
  });
});
