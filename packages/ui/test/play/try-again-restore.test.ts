// @vitest-environment jsdom
/**
 * `Try again` puts back the last position the table drew, rather than losing
 * the game. A live game threw inside the rail once (a stack beat naming an
 * object already gone) and the route's boundary unmounted the whole game, so
 * the retry dealt a fresh one. `LiveGame` now holds a boundary of its own.
 *
 * The failure here is staged through `artFor`, the one input a caller hands the
 * table that it calls while drawing: it throws while `broken` is set.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { RENDER_FAILED_HEADING, RENDER_RETRY_LABEL } from '../../src/app/RenderBoundary';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { LEGAL_MOVES_LABEL } from '../../src/routes/play/rail';
import { readCheckpoint } from '../../src/routes/play/local-checkpoint';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Try again on a live game', () => {
  it('restores the game the table last drew instead of dealing a new one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const state = { broken: false, calls: 0 };
    const artFor = (): null => {
      state.calls += 1;
      if (state.broken) throw new Error('staged draw failure');
      return null;
    };
    const game = dealMirrorGame(EXAMPLE_CARDS, { youName: 'You', opponentName: 'Bot' });
    const key = 'try-again-checkpoint';
    const view = render(
      h(LiveGame, {
        config: game.config,
        report: null,
        artFor,
        checkpoint: { key, saved: null },
      }),
    );
    expect(state.calls, 'the table draws through artFor, so the staging reaches it').toBeGreaterThan(0);

    const moves = screen.getByRole('group', { name: LEGAL_MOVES_LABEL });
    const before = (moves as unknown as { textContent: string | null }).textContent;
    const seed = game.config.setup.seed;
    const drawn = readCheckpoint(key, seed);
    expect(drawn).not.toBeNull();

    state.broken = true;
    const first = (moves as unknown as { querySelector: (s: string) => unknown }).querySelector('button');
    if (first === null) throw new Error('the rail offers no move');
    fireEvent.click(first as Parameters<typeof fireEvent.click>[0]);

    expect(screen.getByRole('alert', { name: RENDER_FAILED_HEADING })).toBeTruthy();
    const savedAtFailure = readCheckpoint(key, seed);
    expect(savedAtFailure?.session.choices).toEqual(drawn?.session.choices);

    state.broken = false;
    fireEvent.click(screen.getByRole('button', { name: RENDER_RETRY_LABEL }));

    expect(screen.queryByRole('alert', { name: RENDER_FAILED_HEADING })).toBeNull();
    const restored = screen.getByRole('group', { name: LEGAL_MOVES_LABEL });
    expect((restored as unknown as { textContent: string | null }).textContent).toBe(before);

    view.unmount();
    render(
      h(LiveGame, {
        config: game.config,
        report: null,
        artFor,
        checkpoint: { key, saved: savedAtFailure },
      }),
    );
    const reloaded = screen.getByRole('group', { name: LEGAL_MOVES_LABEL });
    expect((reloaded as unknown as { textContent: string | null }).textContent).toBe(before);
  });
});
