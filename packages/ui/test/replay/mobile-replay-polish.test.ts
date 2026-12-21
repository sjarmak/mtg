// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReplayViewer } from '../../src/routes/replay/ReplayViewer';
import { uiStyleSheet } from '../../src/styles/index';
import { fixtureLog } from './support/log-fixture';

interface NodeLike {
  getAttribute(name: string): string | null;
  querySelector(selector: string): NodeLike | null;
}

function asNode(value: unknown): NodeLike {
  return value as NodeLike;
}

afterEach(cleanup);

describe('mobile and tablet replay polish', () => {
  it('collapses secondary replay controls on narrow phone portraits behind an Options toggle', () => {
    const log = fixtureLog();
    const { container } = render(
      h(ReplayViewer, {
        state: { status: 'ready', log },
        route: { mode: 'analysis', sub: 'replay', params: { seq: '0' } },
        onSetParams: () => undefined,
        savedGames: [
          {
            id: 'saved-1',
            seed: 'seed-1',
            setCode: 'M11',
            format: 'Draft',
            timestamp: '2026-12-21T00:00:00Z',
            status: 'finished',
            seats: [
              { name: 'You', deck: 'Deck A' },
              { name: 'Bot', deck: 'Deck B' },
            ],
            turns: 6,
            decisions: 18,
            winner: 0,
            resultLabel: 'You won · turn 6',
          },
        ],
        selectedSavedId: null,
        onSelectSaved: () => undefined,
        onExportReplay: () => undefined,
      }),
    );

    const root = asNode(container).querySelector('.mtg-replay');
    expect(root?.getAttribute('data-phone-controls')).toBe('shut');

    const toggle = asNode(screen.getByRole('button', { name: 'Options' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle as unknown as Element);
    expect(root?.getAttribute('data-phone-controls')).toBe('open');
    const hideToggle = asNode(screen.getByRole('button', { name: 'Hide options' }));
    expect(hideToggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(hideToggle as unknown as Element);
    expect(root?.getAttribute('data-phone-controls')).toBe('shut');
  });

  it('gives Replay iPad side panels ample width and compact phone portrait controls', () => {
    const css = uiStyleSheet();
    expect(css).toContain('--ask-w: clamp(10.25rem, 19%, 11rem);');
    expect(css).toContain('.mtg-browser__head {\n  flex-wrap: wrap;\n  row-gap: 2px;\n}');
    expect(css).toContain('@media (max-width: 32.5rem)');
    expect(css).toContain(".mtg-replay[data-phone-controls='shut'] .mtg-replay__head-extra");
  });
});
