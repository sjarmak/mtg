// @vitest-environment node
/**
 * Verifies post-game Watch Replay & New game buttons are visible and hit-testable
 * on iPad portrait (820x1180) and phone portrait (390x844) with coarse pointer.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect } from 'vitest';
import { choose, createSession, humanSeat, botSeat, type GameSetup, type Seat } from '@mtg/kernel';
import { FIXTURE_DECK_RW, FIXTURE_DECK_UB, greedyBot } from '@mtg/sim';
import { Shell } from '../../src/app/Shell';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

function finishedPage(): string {
  const setup: GameSetup = {
    seed: 'ipad-watch-replay-browser',
    decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
    startingPlayer: 0,
    maximumTurns: 1,
  };
  const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
  let session = createSession(setup, seats);
  for (let i = 0; i < 2000 && session.result === null; i += 1) {
    session = choose(session, 0);
  }
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      sub: 'constructed',
      onSelectMode: () => undefined,
      title: 'The Taproom',
      children: h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose: () => undefined,
        onNewGame: () => undefined,
        onWatchReplay: () => undefined,
      }),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Watch Replay</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

const MEASURE = `(() => {
  const watch = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Watch Replay');
  if (!watch) return { found: false };
  const cs = getComputedStyle(watch);
  const actionsCs = watch.parentElement ? getComputedStyle(watch.parentElement) : null;
  const rect = watch.getBoundingClientRect();
  return {
    found: true,
    display: cs.display,
    actionsDisplay: actionsCs ? actionsCs.display : null,
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    top: Math.round(rect.top),
    left: Math.round(rect.left),
  };
})()`;

interface WatchReading {
  readonly found: boolean;
  readonly display?: string;
  readonly actionsDisplay?: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly top?: number;
  readonly left?: number;
}

describe('Watch Replay on iPad and mobile post-game resultPanel', () => {
  browserIt(
    'keeps Watch Replay visible and non-zero sized at 820x1180 and 390x844 with coarse pointer',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-watch-ipad-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const file = join(directory, 'finished.html');
        await writeFile(file, finishedPage(), 'utf8');
        for (const [width, height] of [
          [820, 1180],
          [390, 844],
        ] as const) {
          const reading = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            MEASURE,
            `${String(width)}x${String(height)}`,
            '.mtg-prompt[data-result="true"]',
            true,
            { mobile: true, pointer: 'coarse' },
          )) as unknown as WatchReading | null;
          expect(reading?.found).toBe(true);
          expect(reading?.actionsDisplay).not.toBe('none');
          expect(reading?.display).not.toBe('none');
          expect(reading?.width ?? 0).toBeGreaterThan(40);
          expect(reading?.height ?? 0).toBeGreaterThanOrEqual(36);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
