// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { exampleCard } from '@mtg/dsl';
import { DEFAULT_AUTO_PASS, humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import type { GameSession } from '@mtg/kernel';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';
import type { SafeAreaInsets } from '../support/chrome';

const SPELLS = [exampleCard('slc-skywatch-sentinel'), exampleCard('slc-windrider-drake')] as const;
const LANDS = [exampleCard('slc-plains'), exampleCard('slc-island')] as const;

const NO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const INSETS = [
  NO_INSETS,
  { top: 0, right: 59, bottom: 21, left: 0 },
  { top: 0, right: 0, bottom: 21, left: 59 },
  { top: 0, right: 47, bottom: 21, left: 47 },
  { top: 0, right: 59, bottom: 21, left: 59 },
] as const satisfies readonly SafeAreaInsets[];
const SIDEWAYS = [
  [725, 331],
  [844, 390],
  [844, 340],
  [932, 430],
] as const;
const SLACK_PX = 0.5;

function table(): GameSession {
  const battlefield = ([0, 1] as const).flatMap((controller) =>
    [...SPELLS, ...LANDS].map((card) => ({ card, controller, tapped: false, summoningSick: false })),
  );
  const built = scenario({
    seed: 'ui/landscape-safe-area',
    battlefield,
    hands: [
      [SPELLS[0], SPELLS[1], LANDS[0], LANDS[1], SPELLS[0], SPELLS[1], LANDS[0]],
      [SPELLS[1], SPELLS[0], LANDS[1], LANDS[0], SPELLS[1], SPELLS[0], LANDS[1]],
    ],
    active: 0,
    turn: 5,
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

function page(): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(
        'div',
        { className: 'mtg-play-route' },
        h(PlayView, {
          session: table(),
          viewer: 0,
          names: ['You', 'Bot'],
          onChoose: () => undefined,
          autoPass: DEFAULT_AUTO_PASS,
          onAutoPass: () => undefined,
          onYield: () => undefined,
        }),
      ),
    }),
  );
  const staged = markup
    .replace('data-rail="open"', 'data-rail="shut"')
    .replace('data-ask="open"', 'data-ask="shut"');
  if (staged === markup || staged.includes('="open"')) {
    throw new Error('the mat did not carry both columns open, so the shut state cannot be written onto it');
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Landscape safe area</title><style>${uiStyleSheet()}</style></head><body><div id="root">${staged}</div></body></html>`;
}

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 100) / 100;
  const probe = document.createElement('div');
  probe.style.cssText = 'position: fixed; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  document.body.append(probe);
  const read = getComputedStyle(probe);
  const insets = {
    top: parseFloat(read.paddingTop),
    right: parseFloat(read.paddingRight),
    bottom: parseFloat(read.paddingBottom),
    left: parseFloat(read.paddingLeft),
  };
  probe.remove();
  const box = (node) => {
    const rect = node.getBoundingClientRect();
    const seen = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    for (let parent = node.parentElement; parent !== null; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clip = parent.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        seen.left = Math.max(seen.left, clip.left);
        seen.right = Math.min(seen.right, clip.right);
      }
      if (style.overflowY !== 'visible') {
        seen.top = Math.max(seen.top, clip.top);
        seen.bottom = Math.min(seen.bottom, clip.bottom);
      }
    }
    return { left: round(seen.left), top: round(seen.top), right: round(seen.right), bottom: round(seen.bottom) };
  };
  const mat = document.querySelector('.mtg-board');
  const bounds = (selector) => {
    const { left, right } = document.querySelector(selector).getBoundingClientRect();
    return { left: round(left), right: round(right) };
  };
  const drawn = (node) => {
    const seen = box(node);
    return seen.right > seen.left && seen.bottom > seen.top && getComputedStyle(node).visibility !== 'hidden';
  };
  const named = (node) => (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 40);
  return {
    viewport: [window.innerWidth, window.innerHeight],
    insets,
    textSizeAdjust: getComputedStyle(document.documentElement).getPropertyValue('text-size-adjust'),
    mat: mat === null ? null : box(mat),
    lanes: bounds('.mtg-board__lanes'),
    handRow: bounds(".mtg-board__side[data-seat='you'] .mtg-zone[data-tone='rail']"),
    rail: bounds('.mtg-board__rail'),
    controls: mat === null ? [] : [...mat.querySelectorAll('button, [role="button"], select, .mtg-pod__life')]
      .filter(drawn)
      .map((node) => ({ name: named(node), ...box(node) })),
    hand: [...document.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-slot[data-slot='hand'] > .mtg-card")]
      .map((node) => box(node)),
    pageOverflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    pageOverflowY: round(document.documentElement.scrollHeight - document.documentElement.clientHeight),
  };
})()`;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Reading {
  readonly viewport: readonly [number, number];
  readonly insets: SafeAreaInsets;
  readonly textSizeAdjust: string;
  readonly mat: Box | null;
  readonly lanes: Pick<Box, 'left' | 'right'>;
  readonly handRow: Pick<Box, 'left' | 'right'>;
  readonly rail: Pick<Box, 'left' | 'right'>;
  readonly controls: readonly (Box & { readonly name: string })[];
  readonly hand: readonly Box[];
  readonly pageOverflowX: number;
  readonly pageOverflowY: number;
}

describe('a phone held sideways keeps the table clear of its notch and its home bar', () => {
  browserIt(
    'paints the mat edge to edge and keeps controls and cards inside the safe area',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-landscape-safe-area-'));
      const file = join(directory, 'board.html');
      const openFile = join(directory, 'board-open.html');
      const bothFile = join(directory, 'board-both.html');
      const collapsed = page();
      await writeFile(file, collapsed, 'utf8');
      const openMarkup = collapsed.replace('data-rail="shut"', 'data-rail="open"');
      const bothMarkup = openMarkup.replace('data-ask="shut"', 'data-ask="open"');
      await writeFile(openFile, openMarkup, 'utf8');
      await writeFile(bothFile, bothMarkup, 'utf8');
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        const at = async (
          width: number,
          height: number,
          safeArea: SafeAreaInsets,
          fixture = file,
        ): Promise<Reading> =>
          (await measurePage(
            chrome!.client,
            fixture,
            width,
            height,
            MEASURE,
            'landscape safe area',
            ".mtg-slot[data-slot='play'] > .mtg-card",
            true,
            { mobile: true, pointer: 'coarse', safeArea },
          )) as unknown as Reading;

        for (const [width, height, insets] of SIDEWAYS.flatMap(([w, h]) =>
          INSETS.map((insets) => [w, h, insets] as const),
        )) {
          const where = `${String(width)}x${String(height)} ${JSON.stringify(insets)}`;
          const reading = await at(width, height, insets);
          console.log(
            `${where}: mat ${JSON.stringify(reading.mat)}, controls ${String(reading.controls.length)}, hand ${String(reading.hand.length)}`,
          );

          expect(reading.insets, `${where}: the browser did not apply the test insets`).toEqual(insets);
          expect(reading.textSizeAdjust, `${where}: the page lets the browser resize its text`).toBe('100%');

          const safe = {
            left: insets.left - SLACK_PX,
            right: width - insets.right + SLACK_PX,
            bottom: height - insets.bottom + SLACK_PX,
          };
          expect(reading.mat, `${where}: the mat should paint to the viewport edges`).toEqual({
            left: 0,
            top: 0,
            right: width,
            bottom: height,
          });
          expect(reading.lanes.right, `${where}: the lanes extend into the inset`).toBeLessThanOrEqual(
            safe.right,
          );

          const open = await at(width, height, insets, openFile);
          expect(open.rail.right, `${where}: open panel extends into the inset`).toBeLessThanOrEqual(
            safe.right,
          );
          expect(open.lanes.right, `${where}: open panel overlays the battlefield`).toBeLessThanOrEqual(
            open.rail.left + SLACK_PX,
          );
          expect(open.handRow.right, `${where}: open panel overlays the hand`).toBeLessThanOrEqual(
            open.rail.left + SLACK_PX,
          );
          expect(open.handRow.right, `${where}: hand doesn't make room for the open panel`).toBeLessThan(
            reading.handRow.right,
          );
          const both = await at(width, height, insets, bothFile);
          expect(both.handRow.right, `${where}: open details and panel overlay the hand`).toBeLessThanOrEqual(
            both.rail.left + SLACK_PX,
          );

          expect(reading.controls.length, `${where}: the mat drew no control to check`).toBeGreaterThan(3);
          for (const control of reading.controls) {
            expect(control.left, `${where}: ${control.name} starts under the notch`).toBeGreaterThanOrEqual(
              safe.left,
            );
            expect(control.right, `${where}: ${control.name} ends under the far corner`).toBeLessThanOrEqual(
              safe.right,
            );
          }
          expect(reading.hand.length, `${where}: the hand drew no card`).toBeGreaterThan(0);
          for (const card of reading.hand) {
            expect(card.left, `${where}: a hand card starts under the notch`).toBeGreaterThanOrEqual(
              safe.left,
            );
            expect(card.right, `${where}: a hand card ends under the notch`).toBeLessThanOrEqual(safe.right);
            expect(card.bottom, `${where}: a hand card ends under the home bar`).toBeLessThanOrEqual(
              safe.bottom,
            );
          }
          expect(reading.pageOverflowX, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(SLACK_PX);
          expect(reading.pageOverflowY, `${where}: the page scrolls past the home bar`).toBeLessThanOrEqual(
            SLACK_PX,
          );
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
          `landscape safe area Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    120_000,
  );
});
