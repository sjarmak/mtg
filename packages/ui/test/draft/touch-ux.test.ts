// @vitest-environment jsdom
/**
 * Touch-first draft pack UX: back navigation to the Draft lobby, collapsed
 * viewer rail by default on coarse pointers, compact status header, double-tap
 * picking, and full-screen card inspection via Inspect button or context menu.
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DraftRoute } from '../../src/routes/DraftRoute';
import type { DraftRouteParams, DraftSetState } from '../../src/routes/DraftRoute';
import { DRAFT_NEW_LABEL, DRAFT_RESUME_LABEL } from '../../src/routes/draft/DraftChooser';
import { clearDraftSession } from '../../src/routes/draft/draft-session';
import { DRAFT_MOBILE_CSS } from '../../src/styles/draft-mobile';
import { COARSE_POINTER_QUERY } from '../../src/routes/play/pointer';
import { clearPreferences } from '../support/preferences';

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
const READY: DraftSetState = { status: 'ready', cards: SET };

interface ElementLike {
  readonly textContent: string | null;
  readonly getAttribute: (name: string) => string | null;
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly querySelectorAll: (selector: string) => {
    readonly length: number;
    readonly [index: number]: ElementLike;
  };
}

function stubCoarsePointer(matches: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === COARSE_POINTER_QUERY ? matches : false,
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
  }));
}

function DraftHost(props: { readonly initial?: DraftRouteParams }): ReturnType<typeof h> {
  const [params, setParams] = useState<DraftRouteParams>(props.initial ?? {});
  return h(DraftRoute, {
    set: READY,
    params,
    onSetParams: (next: Readonly<Record<string, string>>): void => {
      setParams((current) => {
        const merged: Record<string, string> = { ...current, ...next };
        for (const [key, value] of Object.entries(merged)) {
          if (value.length === 0) delete merged[key];
        }
        return merged as DraftRouteParams;
      });
    },
  });
}

afterEach(() => {
  cleanup();
  clearDraftSession();
  clearPreferences();
  vi.unstubAllGlobals();
});

describe('draft back navigation and touch pack UX', () => {
  it('returns cleanly to the Draft lobby via ‹ Draft without losing progress', () => {
    stubCoarsePointer(true);
    render(h(DraftHost, {}));

    fireEvent.click(screen.getByRole('button', { name: DRAFT_NEW_LABEL }));
    const pack = screen.getByRole('group', { name: /Draft pack 1, pick 1/ });
    const first = (pack as unknown as ElementLike).querySelector('button');
    if (first === null) throw new Error('expected at least one card in pack');
    fireEvent.click(first as unknown as Element);
    fireEvent.click(screen.getByRole('button', { name: /^Pick / }));
    expect(screen.getByText('Pack 1 · Pick 2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Draft' }));
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeTruthy();
  });

  it('collapses the card viewer by default on coarse pointers and compacts the header', () => {
    stubCoarsePointer(true);
    const { container } = render(h(DraftHost, { initial: { seed: 'touch/compact' } }));
    const root = (container as unknown as ElementLike).querySelector('.mtg-draft');
    if (root === null) throw new Error('expected draft root');

    expect(root.getAttribute('data-touch')).toBe('true');
    expect(root.querySelector('.mtg-work')?.getAttribute('data-rail')).toBe('shut');
    expect(root.querySelector('.mtg-rail__body')).toBeNull();

    // Compact header labels on touch
    expect(screen.getByText('Pack 1 · Pick 1')).toBeTruthy();
    expect(screen.getByText(/^\d+ left$/u)).toBeTruthy();
    const ratingsGroup = screen.getByRole('group', { name: 'Ratings mode' });
    expect(within(ratingsGroup).getByRole('button', { name: 'Global' })).toBeTruthy();
    expect(within(ratingsGroup).getByRole('button', { name: 'Recs' })).toBeTruthy();
    expect(within(ratingsGroup).getByRole('button', { name: 'Off' })).toBeTruthy();

    // Inspect button starts disabled until a card is selected
    const inspect = screen.getByRole('button', { name: 'Inspect card' }) as unknown as ElementLike;
    expect(inspect.getAttribute('disabled')).not.toBeNull();
  });

  it('inspects a selected card full-screen and drafts from FullCardView or double-activation', () => {
    stubCoarsePointer(true);
    render(h(DraftHost, { initial: { seed: 'touch/inspect' } }));

    const pack = screen.getByRole('group', { name: /Draft pack 1, pick 1/ });
    const cards = within(pack).getAllByRole('button');
    const first = cards[0];
    if (first === undefined) throw new Error('expected a card in pack 1');

    // Single tap selects without drafting and enables Inspect
    fireEvent.click(first);
    expect(screen.getByText('Pack 1 · Pick 1')).toBeTruthy();
    const inspect = screen.getByRole('button', { name: /^Inspect / });
    fireEvent.click(inspect);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();

    // Draft directly from the full-screen modal
    fireEvent.click(within(dialog).getByRole('button', { name: /^Pick / }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Pack 1 · Pick 2')).toBeTruthy();

    // Context menu / long press opens full-screen view directly
    const pack2 = screen.getByRole('group', { name: /Draft pack 1, pick 2/ });
    const secondCard = within(pack2).getAllByRole('button')[0];
    if (secondCard === undefined) throw new Error('expected a card in pack 2');
    fireEvent.contextMenu(secondCard);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Double-activation (double-tap / double-click) drafts the card
    fireEvent.doubleClick(secondCard);
    expect(screen.getByText('Pack 1 · Pick 3')).toBeTruthy();
  });

  it('prevents iPad WebKit right-edge scroll clipping on the draft pack grid', () => {
    expect(DRAFT_MOBILE_CSS).toContain('.mtg-draft .mtg-thumbs--pack {\n    container-type: normal;\n  }');
    expect(DRAFT_MOBILE_CSS).toContain('overflow-x: hidden;\n    overflow-y: auto;');
  });
});
