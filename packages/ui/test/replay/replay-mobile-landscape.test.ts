// @vitest-environment jsdom
/**
 * Replay mobile landscape safe-area clearance, viewport fit, and floating Home d20 FAB.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/app/App';
import type { UiViews } from '../../src/app/App';
import { Shell } from '../../src/app/Shell';
import { hashSource } from '../../src/app/router';
import { SHORT_VIEWPORT_QUERY, TABLE } from '../../src/styles/board/geometry';
import { uiStyleSheet } from '../../src/styles/index';
import { TRANSPORT_CLASS } from '../../src/styles/replay';
import { REPLAY_MOBILE_CSS } from '../../src/styles/replay-mobile';
import { viewScope } from '../../src/styles/tokens';

afterEach(cleanup);

function mediaSection(css: string, header: string): string {
  const at = css.indexOf(header);
  if (at < 0) return '';
  let depth = 0;
  for (let index = css.indexOf('{', at); index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}') depth -= 1;
    if (depth === 0) return css.slice(at, index + 1);
  }
  return '';
}

describe('replay mobile landscape CSS clearance and single-screen fit', () => {
  const css = uiStyleSheet();
  const replayScope = viewScope('analysis', 'replay');
  const landscapeHeader = `@media ${SHORT_VIEWPORT_QUERY} and (orientation: landscape) {`;
  const landscapeBlock = mediaSection(REPLAY_MOBILE_CSS, landscapeHeader);
  const portraitBlock = mediaSection(REPLAY_MOBILE_CSS, '@media (max-width: 40rem) {');

  it('scopes compact landscape rules cleanly under max-height: 36rem and orientation: landscape', () => {
    expect(SHORT_VIEWPORT_QUERY).toBe('(max-height: 36rem)');
    expect(landscapeBlock.length).toBeGreaterThan(0);
    expect(portraitBlock).toContain(
      `${replayScope} .mtg-replay,\n  ${replayScope} .mtg-replay__table { flex: none; min-height: auto; }`,
    );
  });

  it('respects all four shell safe-area insets with env() fallbacks on Replay in landscape', () => {
    expect(landscapeBlock).toContain(`${replayScope} .mtg-shell__main:has(.mtg-board)`);
    expect(landscapeBlock).toContain(
      'padding-block-start: max(var(--mtg-space-1), var(--shell-safe-top, env(safe-area-inset-top, 0px)));',
    );
    expect(landscapeBlock).toContain(
      'padding-block-end: max(var(--mtg-space-1), var(--shell-safe-bottom, env(safe-area-inset-bottom, 0px)));',
    );
    expect(landscapeBlock).toContain(
      'padding-inline-start: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px)));',
    );
    expect(landscapeBlock).toContain(
      'padding-inline-end: max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));',
    );
  });

  it('keeps .mtg-replay and .mtg-replay__table bounded inside the viewport without scrolling', () => {
    expect(landscapeBlock).toContain(`${replayScope} .mtg-replay:has(.mtg-board) {`);
    expect(landscapeBlock).toContain(`${replayScope} .mtg-replay__table {`);
    expect(landscapeBlock).toContain('flex: 1 1 auto;');
    expect(landscapeBlock).toContain('min-block-size: 0;');
    expect(landscapeBlock).toContain('overflow: hidden;');
  });

  it('compacts the Replay transport bar, turn heading, lanes, and Decision panel for one landscape screen', () => {
    expect(landscapeBlock).toContain(`${replayScope} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS}`);
    expect(landscapeBlock).toContain('padding-inline-end: 3.25rem;');
    expect(landscapeBlock).toContain('min-height: 1.875rem;');
    expect(landscapeBlock).toContain('font-size: var(--mtg-text-sm);');
    expect(landscapeBlock).toContain('--hand-face-cap: 2.75rem;');
    expect(landscapeBlock).toContain(`${replayScope} .mtg-board[data-rail='shut'] { --rail-w: 2.75rem; }`);
    expect(landscapeBlock).toContain(
      `${replayScope} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head > button`,
    );
    expect(landscapeBlock).toContain(`${replayScope} .mtg-board__lanes { min-height: 0; gap: 2px; }`);
    expect(landscapeBlock).toContain(
      `${replayScope} .mtg-board__side { flex: 1 1 0; min-height: 0; gap: 2px; }`,
    );
    expect(landscapeBlock).toContain(`${replayScope} .mtg-board__pods > .mtg-prompt .mtg-empty`);
    // The full sheet includes the updated replay-mobile block after mobile.ts.
    expect(css).toContain(landscapeHeader);
  });
});

describe('floating d20 Back to Home FAB when mobile shell bar is hidden', () => {
  it('hides .mtg-shell__home-fab by default and reveals it wherever .mtg-shell__bar is hidden', () => {
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-shell__home-fab {\n  display: none;');
    expect(css).toContain('z-index: 48;');
    expect(css).toContain(
      'inset-block-start: max(6px, var(--shell-safe-top, env(safe-area-inset-top, 0px)));',
    );
    expect(css).toContain(
      'inset-inline-end: max(8px, var(--shell-safe-right, env(safe-area-inset-right, 0px)));',
    );
    expect(css).toContain(`.mtg-shell${TABLE}:has(.mtg-board) > .mtg-shell__home-fab {`);
    expect(css).toContain('inset-block-start: auto;');
    expect(css).toContain(
      'inset-block-end: max(8px, var(--shell-safe-bottom, env(safe-area-inset-bottom, 0px)));',
    );
    expect(css).toContain('.mtg-shell:has(.mtg-screen) > .mtg-shell__home-fab { display: inline-flex; }');
    expect(css).toContain('.mtg-shell__home-fab::after');
    expect(css).toContain('.mtg-shell:has(.mtg-screen) .mtg-draft > .mtg-strip');
    expect(css).toContain(".mtg-shell:has(.mtg-screen) [data-builder='limited'] .mtg-builder__bar");
    expect(css).toContain('.mtg-shell:has(.mtg-screen) .mtg-deck-screen > .mtg-page-head');
  });

  it('renders outside .mtg-shell__bar without duplicating The Taproom link and navigates home on click', async () => {
    const onSelectMode = vi.fn();
    render(
      h(Shell, {
        mode: 'analysis',
        sub: 'replay',
        onSelectMode,
        children: h('div', null, 'Replay content'),
      }),
    );

    const fab = screen.getByRole('button', { name: 'Back to Home' });
    expect((fab as unknown as { closest(selector: string): unknown }).closest('.mtg-shell__bar')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'The Taproom, Play' })).toHaveLength(1);

    fireEvent.click(fab);
    expect(onSelectMode).toHaveBeenCalledWith('play', {});

    cleanup();

    const source = hashSource();
    if (source === null) throw new Error('expected browser hash source');
    source.location.hash = '#/analysis/replay?game=0&seq=5';
    const views: UiViews = {
      play: (router) => h('p', null, `play:${router.route.sub}`),
      customize: (router) => h('p', null, `customize:${router.route.sub}`),
      cards: (router) => h('p', null, `cards:${router.route.sub}`),
      analysis: (router) => h('p', null, `analysis:${router.route.sub}`),
    };
    render(h(App, { views, withStyles: false }));
    await waitFor(() => {
      expect(screen.getByText('analysis:replay')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
    await waitFor(() => {
      expect(screen.getByText('play:library')).toBeTruthy();
    });
    expect(source.location.hash).toBe('#/play');
  });
});
