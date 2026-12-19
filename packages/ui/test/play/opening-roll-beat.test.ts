// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { BEGIN_LABEL, OpeningRollBeat, ROLL_LABEL, SKIP_ROLL_LABEL } from '../../src/routes/play/OpeningRoll';
import type { OpeningRoll } from '../../src/routes/play/opening-roll';

const NAMES = ['You', 'Bot'] as const;

interface HostNode {
  readonly textContent?: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): unknown;
  querySelectorAll(selector: string): ArrayLike<unknown>;
}

function nodeOf(value: unknown): HostNode {
  return value as HostNode;
}

function textOf(value: unknown): string {
  return nodeOf(value).textContent ?? '';
}

function all(root: unknown, selector: string): unknown[] {
  return Array.from(nodeOf(root).querySelectorAll(selector));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function tints(root: unknown): string[] {
  return all(root, '.mtg-d20-stage').map((stage) => nodeOf(stage).getAttribute('data-tint') ?? '');
}

describe('OpeningRollBeat', () => {
  it('starts the roll on the press, settles on the seeded faces, and hands the game on', () => {
    const roll: OpeningRoll = { rounds: [[17, 4]], winner: 0 };
    const onDone = vi.fn();
    const { container } = render(h(OpeningRollBeat, { roll, names: NAMES, viewer: 0, onDone }));
    expect(screen.getByRole('dialog', { name: ROLL_LABEL })).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(tints(container)).toEqual(['pink', 'purple']);

    fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: SKIP_ROLL_LABEL })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(textOf(screen.getByRole('status'))).toBe('You play first');
    expect(all(container, '.mtg-d20__pip').map(textOf)).toEqual(['4', '17']);
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: BEGIN_LABEL }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('announces the deciding roll after one animation even after a tie', () => {
    const roll: OpeningRoll = {
      rounds: [
        [9, 9],
        [2, 14],
      ],
      winner: 1,
    };
    render(h(OpeningRollBeat, { roll, names: NAMES, viewer: 0, onDone: vi.fn() }));
    fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(textOf(screen.getByRole('status'))).toBe('Bot plays first');
    expect(screen.getByRole('button', { name: BEGIN_LABEL })).toBeTruthy();
  });

  it('skips straight to the final faces on a tap while rolling', () => {
    const roll: OpeningRoll = {
      rounds: [
        [5, 5],
        [20, 1],
      ],
      winner: 0,
    };
    render(h(OpeningRollBeat, { roll, names: NAMES, viewer: 0, onDone: vi.fn() }));
    fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
    fireEvent.click(screen.getByRole('dialog'));
    expect(textOf(screen.getByRole('status'))).toBe('You play first');
    expect(screen.getByRole('button', { name: BEGIN_LABEL })).toBeTruthy();
  });

  it('seats the viewer on the purple die whichever seat they hold', () => {
    const roll: OpeningRoll = { rounds: [[6, 15]], winner: 1 };
    const { container } = render(
      h(OpeningRollBeat, { roll, names: ['Bot', 'You'], viewer: 1, onDone: vi.fn() }),
    );
    expect(tints(container)).toEqual(['pink', 'purple']);
    const seats = all(container, '.mtg-opening-roll__seat');
    expect(seats.map((seat) => textOf(nodeOf(seat).querySelector('.mtg-opening-roll__name')))).toEqual([
      'Bot',
      'You',
    ]);
    fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
    fireEvent.click(screen.getByRole('dialog'));
    expect(textOf(screen.getByRole('status'))).toBe('You play first');
  });

  it('settles immediately when reduced motion is preferred', () => {
    const roll: OpeningRoll = { rounds: [[18, 7]], winner: 0 };
    const host = globalThis as unknown as {
      matchMedia?: ((query: string) => { readonly matches: boolean }) | undefined;
    };
    const original = host.matchMedia;
    host.matchMedia = (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' });
    try {
      const { container } = render(h(OpeningRollBeat, { roll, names: NAMES, viewer: 0, onDone: vi.fn() }));
      fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
      expect(textOf(screen.getByRole('status'))).toBe('You play first');
      expect(all(container, '.mtg-d20__pip').map(textOf)).toEqual(['7', '18']);
      expect(
        all(container, '.mtg-d20__canvas').map((canvas) => nodeOf(canvas).getAttribute('data-front-face')),
      ).toEqual(['7', '18']);
    } finally {
      host.matchMedia = original;
    }
  });
});

describe('LiveGame with an opening roll', () => {
  it('opens on the roll, then the table, with the roll said above it through turn one', () => {
    const game = dealMirrorGame(EXAMPLE_CARDS, { youName: 'You', opponentName: 'Bot' });
    const roll = game.config.openingRoll;
    expect(roll).toBeDefined();
    expect(game.config.setup.startingPlayer).toBe(roll?.winner);
    render(h(LiveGame, { config: game.config, report: null }));
    expect(screen.getByRole('dialog', { name: ROLL_LABEL })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ROLL_LABEL }));
    fireEvent.click(screen.getByRole('dialog'));
    fireEvent.click(screen.getByRole('button', { name: BEGIN_LABEL }));
    expect(screen.queryByRole('dialog', { name: ROLL_LABEL })).toBeNull();
    expect(nodeOf(screen.getByText(/^(You play|Bot plays) first$/)).getAttribute('class')).toBe(
      'mtg-page-note',
    );
  });

  it('skips the beat for a resumed recording', () => {
    const fresh = dealMirrorGame(EXAMPLE_CARDS, { youName: 'You', opponentName: 'Bot' });
    const resumed = dealMirrorGame(EXAMPLE_CARDS, { youName: 'You', opponentName: 'Bot', choices: [0] });
    expect(resumed.config.openingRoll).toEqual(fresh.config.openingRoll);
    render(h(LiveGame, { config: resumed.config, report: null }));
    expect(screen.queryByRole('dialog', { name: ROLL_LABEL })).toBeNull();
  });
});
