// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { DraftStrip } from '../../src/routes/draft/DraftStrip';
import { SET_GUIDE_BUTTON_LABEL } from '../../src/routes/draft/SetGuideSheet';
import { uiStyleSheet } from '../../src/styles';
import { DRAFT_MOBILE_CSS } from '../../src/styles/draft-mobile';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';

afterEach(cleanup);

interface TextNodeLike {
  readonly textContent: string | null;
}

const textOf = (node: unknown): string | null => (node as TextNodeLike).textContent;

function sectionFor(sheet: string, marker: string): string {
  const start = sheet.indexOf(marker);
  if (start === -1) throw new Error(`Missing CSS marker: ${marker}`);
  let depth = 0;
  let opened = false;
  for (let i = start; i < sheet.length; i += 1) {
    if (sheet[i] === '{') {
      depth += 1;
      opened = true;
    } else if (sheet[i] === '}') {
      depth -= 1;
      if (opened && depth === 0) return sheet.slice(start, i + 1);
    }
  }
  return sheet.slice(start);
}

describe('Draft pack toolbar narrow & coarse responsive rules', () => {
  it('wraps cleanly at <= 48rem without collapsing sort pills or clipping controls', () => {
    const narrow = sectionFor(DRAFT_MOBILE_CSS, '@media (max-width: 48rem)');
    expect(narrow).toContain('.mtg-draft > .mtg-strip');
    expect(narrow).toContain('box-sizing: border-box');
    expect(narrow).toContain('max-inline-size: 100%');
    expect(narrow).toContain('flex-wrap: wrap');
    expect(narrow).toContain('.mtg-draft > .mtg-strip > .mtg-strip__spacer { display: none; }');
    expect(narrow).toContain('.mtg-draft > .mtg-strip > .mtg-draft__details { margin-inline-start: auto; }');
    expect(narrow).toContain('.mtg-draft > .mtg-strip > .mtg-draft__ratings');
    expect(narrow).toContain('flex: 0 0 auto');
    expect(narrow).toContain('.mtg-draft .mtg-draft__sort { overflow-x: visible; }');

    const coarse = sectionFor(DRAFT_MOBILE_CSS, '@media (pointer: coarse) {');
    expect(coarse).toContain('.mtg-draft > .mtg-strip');
    expect(coarse).toContain('flex-wrap: wrap');
    expect(coarse).toContain(`min-block-size: ${String(TOUCH_TARGET_PX)}px`);
    expect(coarse).toContain('min-block-size: 40px');
    expect(coarse).toContain('.mtg-draft__sort { flex: 0 0 auto; flex-wrap: nowrap; overflow-x: visible;');

    // Included in the global UI stylesheet order after panel rules.
    const sheet = uiStyleSheet();
    expect(sheet).toContain('@media (max-width: 48rem)');
  });

  it('keeps short landscape single-row with trailing clearance for the home FAB', () => {
    const landscape = sectionFor(DRAFT_MOBILE_CSS, '@media (max-height: 34rem)');
    expect(landscape).toContain('flex-wrap: nowrap');
    expect(landscape).toContain('padding-inline-end: calc(var(--mtg-space-2) + 42px)');
    expect(landscape).toContain('overflow-x: auto');
    expect(landscape).toContain('.mtg-draft .mtg-draft__sort-pill { min-block-size: 38px; }');
  });

  it('renders unclipped standard and Supreme Draft controls with full sort labels and touch compact copy', () => {
    const noop = (): void => undefined;
    const baseProps = {
      taken: 0,
      hasAdvice: true,
      viewerCollapsed: true,
      onExpandViewer: noop,
      surface: { current: null },
      hasRatingSource: true,
      ratingSource: '17lands',
      ratingMode: 'global' as const,
      onRatingModeChange: noop,
      sortMode: 'rarity' as const,
      onSortChange: noop,
      onNewDraft: noop,
      onBack: noop,
      touch: true,
      clock: null,
      onToggleClock: noop,
      onOpenSetGuide: noop,
    };

    const { rerender } = render(
      h(DraftStrip, {
        ...baseProps,
        next: { round: 1, pickNumber: 1, packSize: 14 },
      }),
    );

    const sortGroup = screen.getByRole('group', { name: 'Sort pack by' });
    expect(within(sortGroup).getByRole('button', { name: 'Rarity' })).toBeTruthy();
    expect(within(sortGroup).getByRole('button', { name: 'Color' })).toBeTruthy();
    expect(within(sortGroup).getByRole('button', { name: 'Rating' })).toBeTruthy();
    expect(screen.getByRole('button', { name: SET_GUIDE_BUTTON_LABEL })).toBeTruthy();
    const ratingsGroup = screen.getByRole('group', { name: 'Ratings mode' });
    expect(textOf(within(ratingsGroup).getByRole('button', { name: 'Global' }))).toBe('Global');
    expect(textOf(within(ratingsGroup).getByRole('button', { name: 'Recs' }))).toBe('Recs');
    expect(textOf(within(ratingsGroup).getByRole('button', { name: 'Off' }))).toBe('Off');
    expect(screen.getByText('Details')).toBeTruthy();
    expect(screen.getByText('Pack 1 · Pick 1')).toBeTruthy();
    expect(screen.getByText('14 left')).toBeTruthy();

    rerender(
      h(DraftStrip, {
        ...baseProps,
        next: { round: 1, pickNumber: 1, packSize: 14 },
        stripMeta: {
          packLabel: 'Pack 1/18 · Pick 1/2',
          modeNote: 'Supreme',
          compactNote: '14 left',
        },
      }),
    );

    expect(screen.getByText('Pack 1/18 · Pick 1/2')).toBeTruthy();
    expect(screen.getByText('Supreme')).toBeTruthy();
    expect(
      textOf(
        within(screen.getByRole('group', { name: 'Ratings mode' })).getByRole('button', { name: 'Global' }),
      ),
    ).toBe('Global');
    expect(screen.getByText('Details')).toBeTruthy();
  });
});
