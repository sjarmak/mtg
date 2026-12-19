/**
 * The turn label on an upright phone reads whole (mtg-lab issue 186).
 *
 * The head of the step bar was capped at 3.5rem on a phone, which left its
 * label 28px of the 63 that `Turn 1: You` wants and the 70 that `Turn 12: You`
 * wants, so every turn read `Tu…`. `styles/mobile.ts`'s `PHONE_HEAD_MAX_REM`
 * carries the sweep behind the fix: on a phone tall enough for the steps to
 * wrap, the head now wraps with them as the first item of one row, so its width
 * costs line one alone and no longer a line of steps; on a short phone the
 * steps are a sideways scroller and the head's width costs the bar no height.
 *
 * Measured in chrome-headless-shell as a coarse-pointer phone, label
 * clientWidth / scrollWidth in px, and the bar's height:
 *
 *   viewport   turn   before     after
 *   390x844    1      28 / 63    63 / 63
 *   390x844    12     28 / 70    70 / 70
 *   375x553    1      28 / 63    63 / 63
 *   375x553    12     28 / 70    70 / 70
 *   360x780    12     28 / 70    70 / 70
 *   bar at 360x780 and 390x844    136        136
 *
 * The bar's height is asserted beside the label, because the cheap fix — lift
 * the cap and leave the head beside the steps — reads the label whole and pays
 * for it with a line of steps: a 182px bar at 360x780, 23px off the opponent's
 * battlefield. 360x780 is in the sweep for that reason; at 390x844 the cheap
 * fix only pays once the seat name is longer than `You`.
 *
 * The sideways phone (844x390) is not under the phone cap and is
 * `landscape-phone.browser.test.ts`'s to measure.
 *
 * A full hand also guards the portrait mana strips (issue 413). At 390x763,
 * opening details left the far land at 0px high before the portrait reserve,
 * against 36px after it. Both seats now retain complete strips with details
 * open and shut; the label-only cases retain their original empty hand.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { basicLand, exampleCard } from '@mtg/dsl';
import { DEFAULT_AUTO_PASS, humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import type { GameSession } from '@mtg/kernel';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';

// A neutral basic: the label measured here reads the turn and the seat, and no
// card on the board changes its width.
const PLAINS = basicLand('Plains', 'TST', 250);

function session(turn: number, handSize = 0, spells = 0): GameSession {
  const built = scenario({
    seed: 'ui/phone-turn-label',
    battlefield: [
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 1 },
      ...Array.from({ length: spells * 2 }, (_unused, index) => ({
        card: { ...exampleCard('slc-skywatch-sentinel'), id: `portrait-creature-${String(index)}` },
        controller: index < spells ? (0 as const) : (1 as const),
      })),
    ],
    hands: [Array.from({ length: handSize }, () => PLAINS), []],
    active: 0,
    turn,
  });
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state: built.state,
    events: built.events,
    result: null,
    pending: pendingDecision(built.state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function page(game: GameSession): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(PlayView, {
        session: game,
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: () => undefined,
        autoPass: DEFAULT_AUTO_PASS,
        onAutoPass: () => undefined,
        onYield: () => undefined,
      }),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Phone turn label</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

const MEASURE = `(() => {
  const label = document.querySelector('.mtg-phasebar .mtg-turnstops__label');
  const bar = document.querySelector('.mtg-phasebar');
  const hand = document.querySelector(".mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head");
  const board = document.querySelector('.mtg-board');
  const originalAsk = board.dataset.ask;
  board.dataset.ask = 'shut';
  const box = selector => document.querySelector(selector)?.getBoundingClientRect();
  const held = box(".mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail']");
  const pass = box('.mtg-priority .mtg-play__pass');
  const opponent = box(".mtg-pod[data-seat='opponent']");
  const farField = box(".mtg-board__side[data-seat='opponent']");
  const thumbDock = held && pass && opponent && farField ? {
    besideHand: pass.left >= held.right - 1 && pass.top >= held.top && pass.bottom <= held.bottom + 1,
    opponentAboveField: opponent.bottom <= farField.top + 1,
    passHeight: pass.height,
  } : null;
  const landStates = ['open', 'shut'].map(ask => {
    board.dataset.ask = ask;
    return { ask, lands: [...document.querySelectorAll('.mtg-lands > .mtg-slot')].map(land => {
      const tile = land.getBoundingClientRect(), well = land.closest('.mtg-zone__body').getBoundingClientRect();
      return { width: tile.width, height: tile.height, inside: tile.top >= well.top && tile.bottom <= well.bottom };
    }), rows: [...document.querySelectorAll('.mtg-board__spells')].map(row => ({
      height: row.getBoundingClientRect().height,
      cardHeight: row.querySelector('.mtg-slot')?.getBoundingClientRect().height ?? 0,
    })) };
  });
  board.dataset.ask = originalAsk;
  return {
    thumbDock,
    landStates,
    viewport: [window.innerWidth, window.innerHeight],
    coarse: matchMedia('(pointer: coarse)').matches,
    text: label?.textContent ?? null,
    clientWidth: label?.clientWidth ?? null,
    scrollWidth: label?.scrollWidth ?? null,
    clippedSteps: [...document.querySelectorAll('.mtg-phasebar__text')]
      .filter(step => {
        if (step.getClientRects().length === 0) return false;
        const text = step.getBoundingClientRect(), node = step.closest('.mtg-phasebar__node').getBoundingClientRect();
        return step.scrollWidth > step.clientWidth + 1 || text.left < node.left - 1 || text.right > node.right + 1;
      })
      .map(step => step.textContent),
    barHeight: bar === null ? null : Math.round(bar.getBoundingClientRect().height * 10) / 10,
    phaseRows: new Set([...bar.querySelectorAll('.mtg-phasebar__node')]
      .map(step => Math.round(step.getBoundingClientRect().top))).size,
    phaseOverflow: [...bar.querySelectorAll('.mtg-phasebar__nodes')].some(row => row.scrollWidth > row.clientWidth + 1),
    phaseReachable: [...bar.querySelectorAll('.mtg-phasebar__nodes')].every(row => {
      const saved = row.scrollLeft;
      row.scrollLeft = 0;
      const start = row.firstElementChild.getBoundingClientRect(), bounds = row.getBoundingClientRect();
      row.scrollLeft = row.scrollWidth;
      const end = row.lastElementChild.getBoundingClientRect();
      row.scrollLeft = saved;
      return start.left >= bounds.left - 1 && start.right <= bounds.right + 1 && end.left >= bounds.left - 1 && end.right <= bounds.right + 1;
    }),
    brokenWords: [...bar.querySelectorAll('.mtg-phasebar__text, .mtg-phasebar__compact')].flatMap(label => {
      if (label.getClientRects().length === 0) return [];
      return [...label.textContent.matchAll(/[A-Za-z]+/g)].filter(word => {
        const range = document.createRange();
        range.setStart(label.firstChild, word.index);
        range.setEnd(label.firstChild, word.index + word[0].length);
        return range.getClientRects().length > 1;
      }).map(word => word[0]);
    }),
    handHeaderClear: hand === null ? null : hand.getClientRects().length === 0 || hand.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom,
  };
})()`;

interface Reading {
  readonly thumbDock: {
    readonly besideHand: boolean;
    readonly opponentAboveField: boolean;
    readonly passHeight: number;
  } | null;
  readonly landStates: readonly {
    readonly ask: string;
    readonly lands: readonly { readonly width: number; readonly height: number; readonly inside: boolean }[];
    readonly rows: readonly { readonly height: number; readonly cardHeight: number }[];
  }[];
  readonly viewport: readonly [number, number];
  readonly coarse: boolean;
  readonly text: string | null;
  readonly clientWidth: number | null;
  readonly scrollWidth: number | null;
  readonly clippedSteps: readonly string[];
  readonly barHeight: number | null;
  readonly phaseRows: number;
  readonly phaseOverflow: boolean;
  readonly phaseReachable: boolean;
  readonly brokenWords: readonly string[];
  readonly handHeaderClear: boolean | null;
}

const UPRIGHT = [
  [390, 763, 'tall'],
  [390, 844, 'tall'],
  [375, 553, 'short'],
  [360, 780, 'tall'],
  [667, 375, 'landscape'],
  [844, 390, 'landscape'],
  [1024, 768, 'desktop'],
  [1280, 800, 'desktop'],
  [1440, 900, 'desktop'],
] as const;

const TALL_BAR_PX = 112;

const SLACK_PX = 0.5;

describe('an upright phone draws the turn label whole', () => {
  for (const [title, cases] of [
    [
      'fits `Turn 1: You` and `Turn 12: You` without a taller bar',
      [
        [1, 0, 0],
        [12, 0, 0],
      ],
    ],
    [
      'keeps empty-row lands visible without shrinking occupied spell rows',
      [
        [1, 7, 0],
        [12, 7, 0],
        [1, 7, 4],
        [12, 7, 12],
      ],
    ],
  ] as const) {
    browserIt(
      title,
      async () => {
        const directory = await mkdtemp(join(tmpdir(), 'mtg-phone-turn-label-'));
        let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
        let bodyError: unknown;
        try {
          chrome = await launchChrome(join(directory, 'chrome'));
          for (const [turn, handSize, spells] of cases) {
            const file = join(
              directory,
              `turn-${String(turn)}-hand-${String(handSize)}-spells-${String(spells)}.html`,
            );
            await writeFile(file, page(session(turn, handSize, spells)), 'utf8');
            for (const [width, height, tier] of UPRIGHT) {
              if (handSize > 0 && tier !== 'tall') continue;
              const where = `${String(width)}x${String(height)} turn ${String(turn)} hand ${String(handSize)} spells ${String(spells)}`;
              const reading = (await measurePage(
                chrome.client,
                file,
                width,
                height,
                MEASURE,
                'phone turn label',
                ".mtg-slot[data-slot='play'] > .mtg-card",
                true,
                { mobile: tier !== 'desktop', pointer: tier === 'desktop' ? 'fine' : 'coarse' },
              )) as unknown as Reading;
              console.log(
                `${where}: "${String(reading.text)}" ${String(reading.clientWidth)}/${String(reading.scrollWidth)}, bar ${String(reading.barHeight)}`,
                reading.landStates,
              );
              expect(reading.viewport, where).toEqual([width, height]);
              expect(reading.coarse, `${where}: input model`).toBe(tier !== 'desktop');
              expect(reading.text, where).toBe(`Turn ${String(turn)}: You`);
              expect(reading.clientWidth, `${where}: the label was not drawn`).toBeGreaterThan(0);
              expect(
                reading.scrollWidth ?? Infinity,
                `${where}: the turn label is clipped`,
              ).toBeLessThanOrEqual(reading.clientWidth ?? 0);
              expect(reading.brokenWords, `${where}: phase words must not split across lines`).toEqual([]);
              expect(reading.clippedSteps, `${where}: phase names should be readable`).toEqual([]);
              expect(reading.phaseReachable, `${where}: first and last phases must be reachable`).toBe(true);
              if (tier === 'desktop') {
                expect(reading.phaseOverflow, `${where}: desktop phases fit without scrolling`).toBe(false);
                expect(
                  reading.phaseRows,
                  `${where}: phases use at most two rows on a narrow desktop`,
                ).toBeLessThanOrEqual(width < 1280 ? 2 : 1);
              }
              if (tier === 'tall') {
                if (handSize > 0) {
                  expect(reading.thumbDock?.besideHand, `${where}: Pass sits beside the hand`).toBe(true);
                  expect(
                    reading.thumbDock?.opponentAboveField,
                    `${where}: opponent vitals lead the table`,
                  ).toBe(true);
                  expect(
                    reading.thumbDock?.passHeight,
                    `${where}: Pass remains a full thumb target`,
                  ).toBeGreaterThanOrEqual(48);
                }
                for (const state of reading.landStates) {
                  if (spells > 0) {
                    expect(state.rows, `${where}: both occupied rows exist`).toHaveLength(2);
                    for (const row of state.rows) {
                      expect(row.cardHeight, `${where}: spells remain drawn`).toBeGreaterThan(0);
                      expect(
                        row.height + SLACK_PX,
                        `${where}: details ${state.ask} must not squash spells below a card`,
                      ).toBeGreaterThanOrEqual(row.cardHeight);
                    }
                    continue;
                  }
                  expect(
                    state.lands,
                    `${where}: both seats retain their lands with details ${state.ask}`,
                  ).toHaveLength(2);
                  for (const land of state.lands) {
                    expect(
                      land.height,
                      `${where}: readable land art with details ${state.ask}`,
                    ).toBeGreaterThanOrEqual(32);
                    expect(
                      land.width,
                      `${where}: land art has width with details ${state.ask}`,
                    ).toBeGreaterThan(land.height);
                    expect(
                      land.inside,
                      `${where}: land art stays inside its battlefield with details ${state.ask}`,
                    ).toBe(true);
                  }
                }
                expect(reading.phaseRows, `${where}: phases stay in one scrolling row`).toBe(1);
                expect(reading.handHeaderClear, `${where}: the hand header covers the strip`).toBe(true);
                expect(
                  reading.barHeight ?? Infinity,
                  `${where}: the whole label cost the bar a line of steps`,
                ).toBeLessThanOrEqual(TALL_BAR_PX + SLACK_PX);
              }
            }
          }
        } catch (error) {
          bodyError = error;
        }

        const cleanupErrors: Error[] = [];
        if (chrome !== null) {
          try {
            await shutdownChrome(chrome);
          } catch (error) {
            cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
          }
        }
        try {
          await rm(directory, { recursive: true, force: true });
        } catch (error) {
          cleanupErrors.push(new Error(`could not remove Chrome fixture ${directory}: ${reason(error)}`));
        }
        if (bodyError !== undefined) {
          cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(String(bodyError)));
        }
        if (cleanupErrors.length > 0) {
          throw new AggregateError(
            cleanupErrors,
            `phone turn label Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
          );
        }
      },
      120_000,
    );
  }
});
