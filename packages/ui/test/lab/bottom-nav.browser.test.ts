// @vitest-environment node
/**
 * The destinations at the foot of a phone, measured rather than described.
 *
 * `mtg-tewc.3`. the playtester's specification asks for "persistent bottom
 * navigation" on mobile with the same destinations the desktop draws, and for
 * the two breakpoints not to grow different information architecture. The
 * implementation is one `<nav>` re-laid-out by `../../src/styles/mobile.ts`
 * rather than a second bar in the markup, and that is exactly the kind of claim
 * a jsdom test cannot make: jsdom performs no layout, so "it is at the bottom"
 * has to be read off a real Chrome.
 *
 * There are four of them now: Play, Customize, Cards and Analysis
 * (`../../src/app/router.ts`'s `PRIMARY_MODES`). Draft, Decks, Replay and
 * Design used to be their own destinations; each is a section of the mode
 * that owns it now (`mtg-a982g.1`), so the bar shrank from seven names to four
 * without losing anywhere for a section to go. Four across a 390px screen
 * gives each one 97.5px, and the width assertions below stay load-bearing
 * rather than decorative regardless of which label is longest: *Customize* is
 * the nine-letter word that has to fit now, and the assertion is what proves
 * it does rather than a comment that guesses so. If the labels ever stop
 * fitting, this is where it is found.
 *
 * `mtg-dcxg.6` is the reading that made the second sentence below necessary,
 * found on the seven-item bar this replaced: the columns were always equal
 * and always inside the glass, so every box the first version of this file
 * measured was correct while the row looked broken. A label can want more
 * room than its column gives it, and a word wider than its box does not wrap
 * and does not clip — it bleeds past the padding into its neighbor. A
 * measurement of the box cannot see that. A range over the text can, so that
 * is what sentence 2 reads, whichever label is longest under whatever number
 * of columns draws it.
 *
 * Five sentences:
 *
 * 1. On a portrait phone the nav sits on the bottom edge, spans the screen, and
 *    holds all four.
 * 2. Every label is inside the column it is drawn in, and none reaches the right
 *    edge of the screen.
 * 3. Every one of the four is a finger-sized target.
 * 4. The page ends above it rather than under it — the last row of a list is
 *    reachable, not covered.
 * 5. A desktop window is unchanged: the nav is in the bar at the top.
 *
 * The route drawn is Customize, on its Decks section, which draws neither a
 * board nor a `.mtg-screen`. What happens on the two modes that do — Play's
 * own screens and Customize's deck editor — is `../play/`'s and `../deck/`'s
 * subject: the bar is hidden there and takes this with it, because the nav is
 * inside it.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { PRIMARY_MODES } from '../../src/app/router';
import { PreconPicker } from '../../src/routes/play/PreconPicker';
import { uiStyleSheet } from '../../src/styles/index';
import { BOTTOM_NAV_REM } from '../../src/styles/mobile';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

/**
 * A page longer than the screen, so the foot of the content is somewhere the nav
 * could cover.
 *
 * The length is load-bearing and was measured: twenty rows came to 751px of an
 * 844px screen, the document never scrolled, and the last row sat above the nav
 * whether or not the page reserved any room for it. A claim that holds when the
 * rule under test is deleted is not a claim.
 */
function page(play = false, chooser = false): string {
  const list = h(
    'div',
    { className: 'mtg-panel' },
    h(
      'section',
      { className: 'mtg-draft' },
      h(
        'div',
        { className: 'mtg-rail__foot', style: { width: '300px' } },
        h(
          'button',
          { className: 'mtg-btn', id: 'long-pick' },
          'Pick ',
          h('span', { className: 'mtg-draft__pick-name' }, 'An Extraordinary Creature with a Long Title'),
        ),
      ),
    ),
    ...Array.from({ length: 60 }, (_unused, index) =>
      h('p', { key: index, className: 'mtg-page-note' }, `A row of a list, number ${String(index)}.`),
    ),
    h(
      play ? 'button' : 'p',
      { key: 'last', id: 'last-row', className: play ? 'mtg-btn' : 'mtg-page-note' },
      play ? 'Play against bot' : 'The last row of the list.',
    ),
  );
  const picker = h(PreconPicker, {
    decks: Array.from({ length: 5 }, (_unused, index) => ({
      id: String(index),
      name: `Deck ${String(index)}`,
      plan: 'A deck with a plan and a complete card count.',
      cards: [],
      colors: ['U', 'R'] as const,
      spells: 36,
      lands: 24,
      creatures: 19,
      rares: 14,
      centerpiece: 'A large creature',
      complete: true,
      origin: 'precon' as const,
      sets: ['TEST'],
    })),
    yourDeckId: '0',
    opponentDeckId: '1',
    onChooseYours: () => undefined,
    onChooseTheirs: () => undefined,
    onPlay: () => undefined,
  });
  const markup = renderToStaticMarkup(
    h(Shell, {
      ...(play
        ? ({ mode: 'play', sub: 'constructed' } as const)
        : ({ mode: 'customize', sub: 'decks' } as const)),
      onSelectMode: () => undefined,
      title: 'MTG Lab',
      tools: h(
        'div',
        { style: { display: 'flex', gap: '4px' } },
        h('a', { className: 'mtg-btn', href: '#/cards' }, 'Browse cards'),
        h('button', { className: 'mtg-btn mtg-cardbar__toggle' }, 'Filters'),
        h('button', { className: 'mtg-btn', hidden: true }, 'Remove item'),
        h('a', { className: 'mtg-btn', href: '#/cards', hidden: true }, 'Hidden destination'),
      ),
      children: play
        ? h(
            'div',
            { className: 'mtg-play-route' },
            h('section', { className: 'mtg-playsection' }, chooser ? picker : list),
          )
        : list,
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Bottom nav</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

/**
 * Non-table shell padding at 844x390 (top/right/bottom/left, CSS px):
 *
 * | camera inset | before | symmetric frame |
 * | --- | --- | --- |
 * | left 59, bottom 21 | 0/0/21/59 | 0/59/21/59 |
 * | right 59, bottom 21 | 0/59/21/0 | 0/59/21/59 |
 * | top 47, bottom 34 after native rotation | 47/0/34/0 | 0/47/34/47 |
 */
browserIt(
  'keeps non-table landscape pages inside symmetric camera gutters',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-page-camera-'));
    const file = join(directory, 'index.html');
    await writeFile(file, page());
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const insets of [
        { top: 0, right: 0, bottom: 21, left: 59 },
        { top: 0, right: 59, bottom: 21, left: 0 },
        { top: 47, right: 0, bottom: 34, left: 0 },
      ]) {
        const seen = await measurePage(
          chrome.client,
          file,
          844,
          390,
          `(() => {
        const shell = document.querySelector('.mtg-shell');
        const css = getComputedStyle(shell);
        const bar = document.querySelector('.mtg-shell__bar').getBoundingClientRect();
        return { padding: [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft],
          left: bar.left, right: bar.right, overflow: document.documentElement.scrollWidth - innerWidth };
      })()`,
          'landscape page camera clearance',
          '.mtg-shell',
          true,
          { mobile: true, pointer: 'coarse', safeArea: insets },
        );
        const gutter = Math.max(insets.top, insets.left, insets.right);
        expect(seen['padding']).toEqual([
          '0px',
          `${String(gutter)}px`,
          `${String(insets.bottom)}px`,
          `${String(gutter)}px`,
        ]);
        expect(seen['left']).toBe(gutter);
        expect(seen['right']).toBe(844 - gutter);
        expect(seen['overflow']).toBe(0);
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 100) / 100;
  const modes = document.querySelector('.mtg-modes');
  const main = document.querySelector('.mtg-shell__main');
  const last = document.getElementById('last-row') ?? document.querySelector('.mtg-deckcard:last-child .mtg-deckcard__actions');
  if (modes === null || main === null || last === null) return null;
  const box = modes.getBoundingClientRect();
  const items = [...modes.querySelectorAll('.mtg-modes__item')];
  // Where the *word* is, not where its box is. A label wider than the content
  // box it sits in neither wraps nor clips — it bleeds past the padding — so the
  // box measurements below cannot see the defect and a range over the text can.
  const overflow = items.map((item) => {
    const style = getComputedStyle(item);
    const inner = item.getBoundingClientRect();
    const left = inner.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
    const right = inner.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
    const range = document.createRange();
    range.selectNodeContents(item);
    const text = range.getBoundingClientRect();
    return { label: item.textContent, over: round(Math.max(left - text.left, text.right - right)) };
  });
  // The page is scrolled to its end first: the claim is that the last row can be
  // read, which is only interesting once there is nothing left to scroll.
  window.scrollTo(0, document.documentElement.scrollHeight);
  main.scrollTop = main.scrollHeight;
  const lastBottom = round(last.getBoundingClientRect().bottom);
  const navTop = round(modes.getBoundingClientRect().top);
  return {
    viewport: [window.innerWidth, window.innerHeight],
    position: getComputedStyle(modes).position,
    navTop: round(box.top),
    navBottom: round(box.bottom),
    navLeft: round(box.left),
    navRight: round(box.right),
    navHeight: round(box.height),
    hiddenControlCount: [...document.querySelectorAll('.mtg-btn[hidden]')].filter(item => item.getClientRects().length > 0).length,
    pickVerbVisible: (() => {
      const button = document.querySelector('#long-pick');
      if (button === null) return null;
      const range = document.createRange();
      range.setStart(button.firstChild, 0);
      range.setEnd(button.firstChild, 4);
      const text = range.getBoundingClientRect();
      const target = button.getBoundingClientRect();
      return text.left >= target.left && text.right <= target.right;
    })(),
    labelCenterError: round(Math.max(...[...document.querySelectorAll('.mtg-modes__item, .mtg-subs__item, .mtg-btn')].filter(item => item.getClientRects().length > 0).map((item) => {
      const target = item.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(item);
      const text = range.getBoundingClientRect();
      return Math.abs((target.top + target.bottom - text.top - text.bottom) / 2);
    }))),
    itemCount: items.length,
    itemLabels: items.map((item) => item.textContent),
    shortestItem: round(Math.min(...items.map((item) => item.getBoundingClientRect().height))),
    shortestSub: round(Math.min(...[...document.querySelectorAll('.mtg-subs__item')].map((item) => item.getBoundingClientRect().height))),
    narrowestItem: round(Math.min(...items.map((item) => item.getBoundingClientRect().width))),
    mainPadEnd: round(parseFloat(getComputedStyle(main).paddingBottom)),
    mainBottom: round(main.getBoundingClientRect().bottom),
    pageOverflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    lastRowCovered: lastBottom > navTop,
    worstLabelOverflow: round(Math.max(...overflow.map((entry) => entry.over))),
    widestLabel: overflow.reduce((worst, entry) => (entry.over > worst.over ? entry : worst)).label,
    labelRight: round(Math.max(...items.map((item) => {
      const range = document.createRange();
      range.selectNodeContents(item);
      return range.getBoundingClientRect().right;
    }))),
  };
})()`;

interface Reading {
  readonly viewport: readonly number[];
  readonly position: string;
  readonly navTop: number;
  readonly navBottom: number;
  readonly navLeft: number;
  readonly navRight: number;
  readonly navHeight: number;
  readonly hiddenControlCount: number;
  readonly pickVerbVisible: boolean | null;
  readonly labelCenterError: number;
  readonly itemCount: number;
  readonly itemLabels: readonly string[];
  readonly shortestItem: number;
  readonly shortestSub: number;
  readonly narrowestItem: number;
  readonly mainPadEnd: number;
  readonly mainBottom: number;
  readonly pageOverflowX: number;
  readonly lastRowCovered: boolean;
  readonly worstLabelOverflow: number;
  readonly widestLabel: string | null;
  readonly labelRight: number;
}

const SLACK_PX = 0.5;

/** The rem-to-px factor the sheet is written against. */
const REM_PX = 16;

const PHONE = { width: 390, height: 844, coarse: true } as const;
const TABLET = { width: 1024, height: 768, coarse: true } as const;
const DESKTOP = { width: 1440, height: 900, coarse: false } as const;

async function read(
  client: Parameters<typeof measurePage>[0],
  file: string,
  size: { readonly width: number; readonly height: number; readonly coarse: boolean },
  homeInset = 0,
): Promise<Reading> {
  const at = `${String(size.width)}x${String(size.height)}`;
  const seen = (await measurePage(
    client,
    file,
    size.width,
    size.height,
    MEASURE,
    at,
    '.mtg-modes',
    true,
    size.coarse
      ? { mobile: true, pointer: 'coarse', safeArea: { top: 0, right: 0, bottom: homeInset, left: 0 } }
      : { mobile: false, pointer: 'fine' },
  )) as unknown as Reading | null;
  if (seen === null) throw new Error(`${at}: the page drew no mode nav`);
  return seen;
}

describe('the destinations on a phone', () => {
  browserIt(
    'sit on the bottom edge, finger-sized, without covering the end of the page',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-bottom-nav-'));
      const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-bottom-nav-chrome-'));
      const chrome = await launchChrome(userDataDir);
      const file = join(directory, 'nav.html');
      await writeFile(file, page(), 'utf8');
      try {
        const phone = await read(chrome.client, file, PHONE);
        expect(phone.hiddenControlCount, 'hidden controls became visible').toBe(0);
        expect(phone.pickVerbVisible, 'a long pick label loses its action verb').toBe(true);
        expect(phone.labelCenterError, 'labels sit above their button centers').toBeLessThanOrEqual(2);
        const tablet = await read(chrome.client, file, TABLET);
        expect(tablet.labelCenterError, 'tablet controls have oversized lower areas').toBeLessThanOrEqual(2);
        expect(tablet.shortestSub, 'tablet sections are too short to press').toBeGreaterThanOrEqual(44);
        expect(phone.shortestSub, 'phone sections are too short to press').toBeGreaterThanOrEqual(44);
        expect(phone.navHeight, 'the dock adds padding beyond its targets and border').toBeCloseTo(45, 0);
        const safePhone = await read(chrome.client, file, PHONE, 34);
        expect(safePhone.shortestItem, 'home clearance stretches the tab buttons').toBeCloseTo(44, 0);
        expect(safePhone.navHeight, 'home clearance is missing or counted twice').toBeCloseTo(79, 0);
        expect(safePhone.labelCenterError, 'home clearance shifts the tab labels').toBeLessThanOrEqual(2);
        expect(safePhone.lastRowCovered, 'home clearance covers the final row').toBe(false);

        // 1. On the bottom edge, spanning it, holding the four and only the four.
        expect(phone.position, 'the nav is not pinned to the viewport').toBe('fixed');
        expect(phone.navBottom, 'the nav is not on the bottom edge').toBeCloseTo(PHONE.height, 0);
        expect(phone.navLeft, 'the nav does not reach the left edge').toBeLessThanOrEqual(SLACK_PX);
        expect(phone.navRight, 'the nav does not reach the right edge').toBeCloseTo(PHONE.width, 0);
        expect(phone.itemCount, 'the phone draws a different set of destinations').toBe(PRIMARY_MODES.length);
        expect(phone.itemLabels, 'the phone draws different destinations').toEqual([
          'Play',
          'Customize',
          'Cards',
          'Analysis',
        ]);
        expect(phone.pageOverflowX, 'four across makes the page scroll sideways').toBeLessThanOrEqual(
          SLACK_PX,
        );

        // 2. Every label is inside the column it is drawn in, and the last of
        // them is not against the bezel (`mtg-dcxg.6`, found on the seven-item
        // bar this replaced: a label can outgrow its column at one text size
        // and clear it at another, and a word that does neither is the one
        // this check cannot pass by accident). This is the assertion the box
        // readings could not make: a word that outgrows its box overflows it
        // silently. No slack on this one: a label is inside its content box or
        // it is not.
        expect(
          phone.worstLabelOverflow,
          `the label ${phone.widestLabel ?? 'unknown'} is wider than its own column`,
        ).toBeLessThanOrEqual(0);
        expect(phone.labelRight, 'the last label runs past the right edge').toBeLessThanOrEqual(PHONE.width);

        // 3. Every one of them is a target, not a word.
        expect(phone.shortestItem, 'a destination is under the touch floor').toBeGreaterThanOrEqual(
          TOUCH_TARGET_PX - SLACK_PX,
        );
        expect(phone.narrowestItem, 'a destination is too narrow to press').toBeGreaterThan(
          PHONE.width / PRIMARY_MODES.length - 1,
        );

        // 4. The page ends above it. Both halves: the reserved space is at least
        // the bar, and the last row of a scrolled-to-the-end list is not under it.
        expect(phone.mainPadEnd, 'the page reserves less room than the nav takes').toBeGreaterThanOrEqual(
          BOTTOM_NAV_REM * REM_PX - SLACK_PX,
        );
        expect(phone.mainPadEnd, 'the reserved room is less than the nav is tall').toBeGreaterThanOrEqual(
          phone.navHeight - SLACK_PX,
        );
        expect(phone.lastRowCovered, 'the last row of the page is under the nav').toBe(false);

        await writeFile(file, page(true), 'utf8');
        const play = await read(chrome.client, file, PHONE);
        expect(play.lastRowCovered, 'the Play against bot button is under the nav').toBe(false);

        await writeFile(file, page(true, true), 'utf8');
        const chooser = await read(chrome.client, file, PHONE);
        expect(chooser.mainBottom, 'the chooser scrollport extends behind the dock').toBeLessThanOrEqual(
          chooser.navTop,
        );
        expect(chooser.lastRowCovered, 'the final deck actions cannot scroll above the dock').toBe(false);

        // 5. A desktop window is the bar it always was.
        const desktop = await read(chrome.client, file, DESKTOP);
        expect(desktop.position, 'a desktop window grew a bottom bar').not.toBe('fixed');
        expect(desktop.navTop, 'the desktop nav left the top bar').toBeLessThan(DESKTOP.height / 4);
        expect(desktop.itemCount, 'the two breakpoints draw different destinations').toBe(phone.itemCount);
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(userDataDir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
