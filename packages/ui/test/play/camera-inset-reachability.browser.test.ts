// @vitest-environment node
/**
 * Landscape right camera inset containment on compact phones (#506).
 *
 * When a phone is held sideways with the camera on the right (59px inset),
 * the battlefield lanes and bottom bars (phase bar and hand tray) must stay
 * inside the full right safe edge (`width - 59`) without shrinking the
 * non-camera left edge down to a second 59px gutter.
 */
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
import { TOUCH_TARGET_PX } from '../../src/styles/touch';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';
import type { SafeAreaInsets } from '../support/chrome';

const SPELLS = [exampleCard('slc-skywatch-sentinel'), exampleCard('slc-windrider-drake')] as const;
const LANDS = [exampleCard('slc-plains'), exampleCard('slc-island')] as const;

const VIEWPORTS = [
  [725, 331],
  [844, 390],
] as const;

const RIGHT_CAMERA_INSET = 59;
const HOME_BAR_INSET = 21;
const CURVED_EDGE_PX = 18;
const SLACK_PX = 0.5;

const RIGHT_ONLY_INSETS: SafeAreaInsets = {
  top: 0,
  right: RIGHT_CAMERA_INSET,
  bottom: HOME_BAR_INSET,
  left: 0,
};

const SYMMETRIC_IOS_INSETS: SafeAreaInsets = {
  top: 0,
  right: RIGHT_CAMERA_INSET,
  bottom: HOME_BAR_INSET,
  left: RIGHT_CAMERA_INSET,
};

function sessionFixture(): GameSession {
  const battlefield = ([0, 1] as const).flatMap((controller) =>
    [...SPELLS, ...LANDS].map((card) => ({
      card,
      controller,
      tapped: false,
      summoningSick: false,
    })),
  );
  const built = scenario({
    seed: 'ui/camera-inset-reachability',
    battlefield,
    hands: [
      [SPELLS[0], SPELLS[1], LANDS[0], LANDS[1], SPELLS[0], SPELLS[1], LANDS[0]],
      [SPELLS[1], SPELLS[0], LANDS[1], LANDS[0], SPELLS[1]],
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

function page(cameraEdge: 'right' | 'left' | null): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(
        'div',
        { className: 'mtg-play-route' },
        h(PlayView, {
          session: sessionFixture(),
          viewer: 0,
          names: ['You', 'Bot'],
          onChoose: () => undefined,
          autoPass: DEFAULT_AUTO_PASS,
          onAutoPass: () => undefined,
          onYield: () => undefined,
          onUndo: () => undefined,
          canUndo: true,
          passStop: { where: 'Go to combat', skips: null, text: 'Go to combat', name: 'Go to combat' },
        }),
      ),
    }),
  );
  const staged = markup
    .replace('data-rail="open"', 'data-rail="shut"')
    .replace('data-ask="open"', 'data-ask="shut"');
  if (staged === markup || staged.includes('="open"')) {
    throw new Error('expected both play rail columns to start open before staging shut');
  }
  const edgeAttr = cameraEdge === null ? '' : ` data-camera-edge="${cameraEdge}"`;
  return `<!doctype html><html lang="en"${edgeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Camera inset reachability</title><style>${uiStyleSheet()}</style></head><body><div id="root">${staged}</div></body></html>`;
}

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 100) / 100;
  const rect = (selector) => {
    const node = document.querySelector(selector);
    if (node === null) return null;
    const r = node.getBoundingClientRect();
    return {
      left: round(r.left),
      right: round(r.right),
      top: round(r.top),
      bottom: round(r.bottom),
      width: round(r.width),
      height: round(r.height),
    };
  };
  return {
    lanes: rect('.mtg-board__lanes'),
    phasebar: rect('.mtg-phasebar'),
    handRow: rect(".mtg-board__side[data-seat='you'] .mtg-zone[data-tone='rail']"),
    pods: rect('.mtg-board__pods'),
    askToggle: rect('.mtg-ask__toggle'),
    pass: rect('.mtg-play__pass'),
    undo: rect('.mtg-undo'),
    pageOverflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    pageOverflowY: round(document.documentElement.scrollHeight - document.documentElement.clientHeight),
  };
})()`;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface Reading {
  readonly lanes: Box | null;
  readonly phasebar: Box | null;
  readonly handRow: Box | null;
  readonly pods: Box | null;
  readonly askToggle: Box | null;
  readonly pass: Box | null;
  readonly undo: Box | null;
  readonly pageOverflowX: number;
  readonly pageOverflowY: number;
}

describe('right camera inset keeps lanes and bottom bars safe without shrinking the left side', () => {
  browserIt(
    'contains lanes, phase bar, and hand tray inside the 59px right inset at 725x331 and 844x390',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-camera-inset-'));
      const rightEdgeFile = join(directory, 'camera-right.html');
      const leftEdgeFile = join(directory, 'camera-left.html');
      const fallbackFile = join(directory, 'camera-none.html');
      await writeFile(rightEdgeFile, page('right'), 'utf8');
      await writeFile(leftEdgeFile, page('left'), 'utf8');
      await writeFile(fallbackFile, page(null), 'utf8');

      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        const measure = async (
          file: string,
          width: number,
          height: number,
          safeArea: SafeAreaInsets,
          label: string,
        ): Promise<Reading> =>
          (await measurePage(
            chrome!.client,
            file,
            width,
            height,
            MEASURE,
            label,
            ".mtg-slot[data-slot='play'] > .mtg-card",
            true,
            { mobile: true, pointer: 'coarse', safeArea },
          )) as unknown as Reading;

        for (const [width, height] of VIEWPORTS) {
          const safeRight = width - RIGHT_CAMERA_INSET + SLACK_PX;
          const safeBottom = height - HOME_BAR_INSET + SLACK_PX;
          const sizeLabel = `${String(width)}x${String(height)}`;

          const symmetric = await measure(
            fallbackFile,
            width,
            height,
            RIGHT_ONLY_INSETS,
            `${sizeLabel} fallback`,
          );
          expect(symmetric.lanes, `${sizeLabel} fallback lanes`).not.toBeNull();
          expect(symmetric.phasebar, `${sizeLabel} fallback phasebar`).not.toBeNull();
          expect(symmetric.handRow, `${sizeLabel} fallback handRow`).not.toBeNull();
          if (symmetric.lanes === null || symmetric.phasebar === null || symmetric.handRow === null) {
            continue;
          }
          expect(symmetric.lanes.right, `${sizeLabel} fallback lanes right`).toBeLessThanOrEqual(safeRight);
          expect(symmetric.phasebar.right, `${sizeLabel} fallback phasebar right`).toBeLessThanOrEqual(
            safeRight,
          );
          expect(symmetric.handRow.right, `${sizeLabel} fallback handRow right`).toBeLessThanOrEqual(
            safeRight,
          );

          for (const [mode, insets] of [
            ['right-only', RIGHT_ONLY_INSETS],
            ['symmetric-ios', SYMMETRIC_IOS_INSETS],
          ] as const) {
            const where = `${sizeLabel} camera=right (${mode})`;
            const seen = await measure(rightEdgeFile, width, height, insets, where);
            expect(seen.lanes, `${where} lanes`).not.toBeNull();
            expect(seen.phasebar, `${where} phasebar`).not.toBeNull();
            expect(seen.handRow, `${where} handRow`).not.toBeNull();
            expect(seen.pods, `${where} pods`).not.toBeNull();
            expect(seen.askToggle, `${where} Game details`).not.toBeNull();
            expect(seen.pass, `${where} Pass`).not.toBeNull();
            expect(seen.undo, `${where} Take back`).not.toBeNull();
            if (
              seen.lanes === null ||
              seen.phasebar === null ||
              seen.handRow === null ||
              seen.pods === null ||
              seen.askToggle === null ||
              seen.pass === null ||
              seen.undo === null
            ) {
              continue;
            }

            expect(seen.lanes.right, `${where}: lanes cross right camera inset`).toBeLessThanOrEqual(
              safeRight,
            );
            expect(seen.phasebar.right, `${where}: phase bar crosses right camera inset`).toBeLessThanOrEqual(
              safeRight,
            );
            expect(seen.handRow.right, `${where}: hand bar crosses right camera inset`).toBeLessThanOrEqual(
              safeRight,
            );
            expect(seen.handRow.bottom, `${where}: hand bar crosses home bar inset`).toBeLessThanOrEqual(
              safeBottom,
            );

            // Non-camera left side stays at curved-corner clearance (18px), not a second 59px gutter.
            expect(seen.pods.left, `${where}: non-camera left side lost width`).toBeLessThanOrEqual(
              CURVED_EDGE_PX + SLACK_PX,
            );
            expect(seen.lanes.width, `${where}: lanes should keep non-camera left width`).toBeGreaterThan(
              symmetric.lanes.width + 35,
            );
            expect(
              seen.handRow.width,
              `${where}: bottom bar should keep non-camera left width`,
            ).toBeGreaterThan(symmetric.handRow.width + 35);

            // Primary controls on the left strip keep >= 44px touch height with Pass prominent.
            expect(seen.askToggle.height, `${where}: Game details touch height`).toBeGreaterThanOrEqual(
              TOUCH_TARGET_PX,
            );
            expect(seen.pass.height, `${where}: Pass touch height`).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
            expect(seen.undo.height, `${where}: Take back touch height`).toBeGreaterThanOrEqual(
              TOUCH_TARGET_PX,
            );
            expect(
              seen.pass.height,
              `${where}: Pass stays at least as tall as Take back`,
            ).toBeGreaterThanOrEqual(seen.undo.height);
            expect(seen.pageOverflowX, `${where}: horizontal page scroll`).toBeLessThanOrEqual(SLACK_PX);
            expect(seen.pageOverflowY, `${where}: vertical page scroll`).toBeLessThanOrEqual(SLACK_PX);
          }

          // Even if camera edge defaulted to left, an asymmetric right inset still protects the right side.
          const mismatched = await measure(
            leftEdgeFile,
            width,
            height,
            RIGHT_ONLY_INSETS,
            `${sizeLabel} mismatched edge`,
          );
          expect(
            mismatched.lanes?.right ?? Infinity,
            `${sizeLabel} mismatched lanes right`,
          ).toBeLessThanOrEqual(safeRight);
          expect(
            mismatched.phasebar?.right ?? Infinity,
            `${sizeLabel} mismatched phasebar right`,
          ).toBeLessThanOrEqual(safeRight);
          expect(
            mismatched.handRow?.right ?? Infinity,
            `${sizeLabel} mismatched handRow right`,
          ).toBeLessThanOrEqual(safeRight);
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
          `camera inset Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    120_000,
  );
});
