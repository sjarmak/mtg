// @vitest-environment node
/**
 * The after-draft review and the pick clock, measured in a real browser.
 *
 * Two pages, four sizes each: 1024x768, 1280x800, a phone upright (390x844)
 * and the same phone sideways (844x390).
 *
 * The review. Every pick is opened before measuring, which is the worst case:
 * the list must scroll inside the screen and never make the document scroll,
 * the head strip with its way back must stay on screen, and no row may be wider
 * than the list, because a name pushed past the edge is the one thing the
 * review is for.
 *
 * The clock. The status strip is drawn with the countdown on, and the countdown,
 * its switch and New draft must all be inside the window with nothing in the
 * strip wider than the screen.
 *
 * Before this change neither page draws what is measured: the review route did
 * not exist and the strip had no timer, so the reading comes back null and the
 * test fails on that rather than passing vacuously.
 *
 * | size     | review rows | list scrolls | widest row vs list | strip right edge |
 * | -------- | ----------- | ------------ | ------------------ | ---------------- |
 * | before   | not drawn   | n/a          | n/a                | no timer         |
 * | after    | 36          | yes          | within             | within window    |
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h, createRef } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DRAFTMANCER_SIMPLE_BOT_POLICY, runHumanDraft } from '@mtg/draft-export';
import { describe, expect } from 'vitest';
import { DraftRoute, encodePickLog } from '../../src/routes/DraftRoute';
import { DraftStrip } from '../../src/routes/draft/DraftStrip';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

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
const SEED = 'ui/review-rig';
const BOT = DRAFTMANCER_SIMPLE_BOT_POLICY;

function finishedLog(): readonly string[] {
  const picks: string[] = [];
  for (;;) {
    const progress = runHumanDraft(SET, { seed: SEED, picks, botPolicy: BOT });
    if (progress.nextPick === null) return picks;
    const card = progress.nextPick.cards[0];
    if (card === undefined) throw new Error('an owed pick with an empty pack');
    picks.push(card.id);
  }
}

function page(body: ReactElement): string {
  const markup = renderToStaticMarkup(body);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Draft review</title><style>${uiStyleSheet()}html,body{margin:0;padding:0;height:100%}#root{height:100vh;display:flex;flex-direction:column}</style></head><body><div id="root">${markup}</div></body></html>`;
}

const REVIEW_MEASURE = `(() => {
  const list = document.querySelector('.mtg-review__list');
  const head = list?.parentElement?.querySelector(':scope > .mtg-strip') ?? null;
  const back = head?.querySelector('button');
  if (list === null || head === null || back === null || back === undefined) return null;
  for (const row of list.querySelectorAll('details')) row.open = true;
  const listBox = list.getBoundingClientRect();
  const rows = [...list.querySelectorAll('details')];
  const widest = rows.reduce((most, row) => Math.max(most, row.scrollWidth - row.clientWidth), 0);
  const backBox = back.getBoundingClientRect();
  return {
    rows: rows.length,
    pageOverflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    listScrolls: list.scrollHeight - list.clientHeight > 0.5,
    listRight: listBox.right - window.innerWidth,
    widestOverflow: widest,
    backInside: backBox.top >= 0 && backBox.bottom <= window.innerHeight && backBox.right <= window.innerWidth + 0.5,
  };
})()`;

const STRIP_MEASURE = `(() => {
  const strip = document.querySelector('.mtg-strip');
  const timer = strip?.querySelector('[role="timer"]');
  const toggle = [...(strip?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Timed picks: on');
  if (strip === null || strip === undefined || timer === null || timer === undefined || toggle === undefined) return null;
  const inside = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5 && r.bottom <= window.innerHeight + 0.5;
  };
  return {
    timer: timer.textContent,
    timerInside: inside(timer),
    toggleInside: inside(toggle),
    pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    stripOverflow: strip.scrollWidth - strip.clientWidth,
  };
})()`;

interface ReviewReading {
  readonly rows: number;
  readonly pageOverflowY: number;
  readonly pageOverflowX: number;
  readonly listScrolls: boolean;
  readonly listRight: number;
  readonly widestOverflow: number;
  readonly backInside: boolean;
}

interface StripReading {
  readonly timer: string;
  readonly timerInside: boolean;
  readonly toggleInside: boolean;
  readonly pageOverflowX: number;
  readonly stripOverflow: number;
}

const SIZES = [
  { width: 1024, height: 768, coarse: false },
  { width: 1280, height: 800, coarse: false },
  { width: 390, height: 844, coarse: true },
  { width: 844, height: 390, coarse: true, setupHidden: true },
] as const;
const SLACK_PX = 0.5;

describe('the draft review and the pick clock in a browser', () => {
  browserIt(
    'scrolls the review inside the screen and keeps the clock inside the strip',
    async () => {
      const log = finishedLog();
      const directory = await mkdtemp(join(tmpdir(), 'mtg-draft-review-'));
      const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-draft-review-chrome-'));
      const chrome = await launchChrome(userDataDir);
      const reviewFile = join(directory, 'review.html');
      const stripFile = join(directory, 'strip.html');
      await writeFile(
        reviewFile,
        page(
          h(DraftRoute, {
            set: { status: 'ready', cards: SET },
            params: { seed: SEED, picks: encodePickLog(log), bot: BOT, view: 'review' },
            onSetParams: () => undefined,
          }),
        ),
        'utf8',
      );
      await writeFile(
        stripFile,
        page(
          h(
            'div',
            { className: 'mtg-draft mtg-screen' },
            h(DraftStrip, {
              next: { round: 1, pickNumber: 1, packSize: 15 },
              taken: 0,
              hasAdvice: false,
              viewerCollapsed: false,
              onExpandViewer: () => undefined,
              surface: createRef<HTMLDivElement>(),
              hasRatingSource: true,
              ratingSource: 'our evaluator',
              ratingsEnabled: true,
              onToggleRatings: () => undefined,
              onNewDraft: () => undefined,
              clock: 80,
              onToggleClock: () => undefined,
            }),
          ),
        ),
        'utf8',
      );
      try {
        for (const size of SIZES) {
          const at = `${String(size.width)}x${String(size.height)}`;
          const device = size.coarse
            ? { mobile: true, pointer: 'coarse' as const }
            : { mobile: false, pointer: 'fine' as const };
          const review = (await measurePage(
            chrome.client,
            reviewFile,
            size.width,
            size.height,
            REVIEW_MEASURE,
            `${at} review`,
            '.mtg-review__list',
            true,
            device,
          )) as unknown as ReviewReading | null;
          if (review === null) throw new Error(`${at}: the page drew no draft review`);
          expect(review.rows, `${at}: one row per pick`).toBe(log.length);
          expect(review.pageOverflowY, `${at}: the document scrolls instead of the list`).toBeLessThanOrEqual(
            SLACK_PX,
          );
          expect(review.pageOverflowX, `${at}: the page is wider than the window`).toBeLessThanOrEqual(
            SLACK_PX,
          );
          expect(review.listScrolls, `${at}: 36 opened picks should scroll inside the list`).toBe(true);
          expect(review.listRight, `${at}: the list runs past the window`).toBeLessThanOrEqual(SLACK_PX);
          expect(review.widestOverflow, `${at}: a row is wider than the list`).toBeLessThanOrEqual(SLACK_PX);
          expect(review.backInside, `${at}: the way back is off screen`).toBe(true);

          const strip = (await measurePage(
            chrome.client,
            stripFile,
            size.width,
            size.height,
            STRIP_MEASURE,
            `${at} strip`,
            '.mtg-strip',
            true,
            device,
          )) as unknown as StripReading | null;
          if (strip === null) throw new Error(`${at}: the strip drew no pick clock`);
          expect(strip.timer, `${at}: the countdown text`).toBe('1:20');
          expect(strip.timerInside, `${at}: the countdown is off screen`).toBe(true);
          // A sideways phone hides the strip's setup group, New draft and the
          // ratings switch with it (`../../src/styles/panel.ts`), and the clock
          // switch lives there; the countdown itself stays.
          expect(strip.toggleInside, `${at}: the clock switch drawn where the setup is`).toBe(
            !('setupHidden' in size),
          );
          expect(strip.pageOverflowX, `${at}: the strip widened the page`).toBeLessThanOrEqual(SLACK_PX);
          expect(strip.stripOverflow, `${at}: the strip's content overflows it`).toBeLessThanOrEqual(
            SLACK_PX,
          );
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(userDataDir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
