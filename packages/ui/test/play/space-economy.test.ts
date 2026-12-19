// @vitest-environment jsdom
/**
 * Space economy #4 and #6, shared by phone and desktop: the hand folds away
 * behind one toggle that remembers itself, and a double-click on a card opens
 * its full view, which a press outside or Escape closes without a choice.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { exampleCard } from '@mtg/dsl';
import type { Choice, GameSession } from '@mtg/kernel';
import { botSeat, humanSeat, pendingDecision, scenario, simpleAgent } from '@mtg/kernel';
import { PlayView } from '../../src/routes/play/PlayView';
import { HAND_TOGGLE_LABEL } from '../../src/routes/play/hand-collapse';
import { FULL_VIEW_SUFFIX } from '../../src/routes/play/full-view';
import { clearPreferences } from '../support/preferences';

afterEach(() => {
  cleanup();
  clearPreferences();
});

interface NodeLike {
  closest(selector: string): NodeLike | null;
  querySelector(selector: string): NodeLike | null;
  getAttribute(name: string): string | null;
}

function table(chosen: Choice[]): void {
  const state = scenario({
    battlefield: [{ card: exampleCard('slc-windrider-drake'), controller: 1 }],
    hands: [[exampleCard('slc-mountain'), exampleCard('slc-emberflow-raider')], []],
  }).state;
  const pending = pendingDecision(state);
  if (pending === null) throw new Error('the scenario left nobody to ask');
  const session: GameSession = {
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
  render(h(PlayView, { session, viewer: 0, names: ['You', 'Bot'], onChoose: (c: Choice) => chosen.push(c) }));
}

const handToggle = (): NodeLike =>
  screen.getByRole('button', { name: new RegExp(`^${HAND_TOGGLE_LABEL}, 2 cards$`) }) as unknown as NodeLike;
const frame = (): NodeLike | null => handToggle().closest('[data-play-frame]');

describe('the hand fold', () => {
  it('folds the hand away, says so on the frame, and remembers it across a remount', () => {
    table([]);
    expect(handToggle().getAttribute('aria-expanded')).toBe('true');
    expect(frame()?.getAttribute('data-hand')).toBeNull();
    fireEvent.click(handToggle() as never);
    expect(handToggle().getAttribute('aria-expanded')).toBe('false');
    expect(frame()?.getAttribute('data-hand')).toBe('shut');
    cleanup();
    table([]);
    expect(frame()?.getAttribute('data-hand')).toBe('shut');
  });
});

describe('a card full view', () => {
  it('opens on a double-click on an opponent card and closes on a press outside, choosing nothing', () => {
    const chosen: Choice[] = [];
    table(chosen);
    const drake = screen.getByRole('region', { name: 'Game table' }) as unknown as NodeLike;
    const slot = drake.querySelector('[data-permanent-key] .mtg-card');
    if (slot === null) throw new Error('no permanent on the table');
    fireEvent.doubleClick(slot as never);
    const dialog = screen.getByRole('dialog', { name: `Windrider Drake, ${FULL_VIEW_SUFFIX}` });
    expect(dialog).toBeTruthy();
    fireEvent.pointerDown(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(chosen).toEqual([]);
  });

  it('closes on Escape', () => {
    table([]);
    const region = screen.getByRole('region', { name: 'Game table' }) as unknown as NodeLike;
    fireEvent.doubleClick(region.querySelector('[data-permanent-key] .mtg-card') as never);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
