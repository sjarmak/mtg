// @vitest-environment node
/**
 * Moving a card in your hand with a real mouse and a real finger (issue 332).
 *
 * jsdom performs no layout, so where a card lands is unknowable there; this rig
 * drives Chrome's own input over CDP against a live table and reads the row
 * back. Three gestures, each on a fresh page:
 *
 * - **A mouse drag** of the first card past the third card's center puts it
 *   third, and the click the release produces neither opens a picker nor
 *   submits a choice.
 * - **A finger that lifts the card upward first** and then slides it along the
 *   row does the same. That is the touch shape `../../src/board/hand-drag.ts`
 *   recognizes, because sideways travel on its own is the row's scroll.
 * - **A finger that only slides sideways** moves nothing.
 *
 * Measured at 1024x768 and 1440x900 with a mouse, and at 390x844 and 844x390
 * (an upright and a sideways phone) with touch. Before this change every case
 * that expects a move fails: the hand was drawn in engine order and nothing on
 * it dragged.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'hand-order-entry.ts');

const BUDGET_MS = 120_000;
const LOAD_MS = 1200;
const SETTLE_MS = 150;

type Gesture = 'mouse' | 'lift' | 'swipe';

const CASES: readonly {
  readonly width: number;
  readonly height: number;
  readonly gestures: readonly Gesture[];
}[] = [
  { width: 1024, height: 768, gestures: ['mouse'] },
  { width: 1440, height: 900, gestures: ['mouse'] },
  { width: 390, height: 844, gestures: ['lift', 'swipe'] },
  { width: 844, height: 390, gestures: ['lift', 'swipe'] },
];

const SLOTS = `[...document.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-slot[data-slot='hand'][data-permanent-key]")]`;

const READ = `(() => {
  const slots = ${SLOTS};
  return {
    keys: slots.map((slot) => slot.getAttribute('data-permanent-key')),
    centers: slots.map((slot) => { const b = slot.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }),
    picking: document.querySelectorAll('.mtg-slot[data-picking]').length,
    dragging: document.querySelectorAll(".mtg-slot[data-dragging='true']").length,
    chosen: window.mtgChosen.length,
  };
})()`;

interface Reading {
  readonly keys: readonly string[];
  readonly centers: readonly (readonly [number, number])[];
  readonly picking: number;
  readonly dragging: number;
  readonly chosen: number;
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** A path between two points, in steps small enough to read as one drag. */
function path(from: readonly [number, number], to: readonly [number, number], steps = 8): [number, number][] {
  return Array.from({ length: steps }, (_unused, index) => {
    const t = (index + 1) / steps;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}

describe('a card in your hand moves where you drag it', () => {
  browserIt(
    'reorders on a mouse drag and an upward finger lift, and not on a sideways swipe',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-hand-order-'));
      const file = join(directory, 'page.html');
      await writeFile(file, await livePage(ENTRY, 'Hand order'), 'utf8');
      const chrome = await launchChrome(join(directory, 'chrome'));
      const client = chrome.client;
      const run = async (
        width: number,
        height: number,
        gesture: Gesture,
      ): Promise<{ readonly before: Reading; readonly after: Reading }> => {
        const touch = gesture !== 'mouse';
        const target = await client.call('Target.createTarget', { url: 'about:blank' });
        const targetId = String(target['targetId']);
        const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
        const sid = String(attached['sessionId']);
        try {
          await client.call('Page.enable', {}, sid);
          await client.call(
            'Emulation.setDeviceMetricsOverride',
            { width, height, deviceScaleFactor: 1, mobile: touch },
            sid,
          );
          if (touch) {
            await client.call(
              'Emulation.setEmulatedMedia',
              {
                features: [
                  { name: 'pointer', value: 'coarse' },
                  { name: 'any-pointer', value: 'coarse' },
                ],
              },
              sid,
            );
            await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sid);
          }
          await client.call('Page.navigate', { url: pathToFileURL(file).href }, sid);
          await wait(LOAD_MS);
          const read = async (): Promise<Reading> => {
            const out = await client.call('Runtime.evaluate', { expression: READ, returnByValue: true }, sid);
            return (out['result'] as Record<string, unknown>)['value'] as Reading;
          };
          // On the upright phone the hand sits below the fold, inside the table's
          // own scroller, and a finger has to scroll to it before touching it.
          await client.call(
            'Runtime.evaluate',
            { expression: `${SLOTS}[0].scrollIntoView({ block: 'center', inline: 'nearest' })` },
            sid,
          );
          await wait(SETTLE_MS);
          const before = await read();
          const start = before.centers[0];
          const third = before.centers[2];
          const fourth = before.centers[3];
          if (start === undefined || third === undefined || fourth === undefined) {
            throw new Error(
              `${String(width)}x${String(height)}: the hand drew ${String(before.keys.length)} cards`,
            );
          }
          // Between the third and fourth cards' centers: past the third, so the
          // card lands third, and short of the fourth.
          const dropX = (third[0] + fourth[0]) / 2;
          if (gesture === 'mouse') {
            const press = { x: start[0], y: start[1], button: 'left', clickCount: 1 };
            await client.call(
              'Input.dispatchMouseEvent',
              { type: 'mouseMoved', x: start[0], y: start[1] },
              sid,
            );
            await client.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...press }, sid);
            for (const [x, y] of path(start, [dropX, start[1] - 12])) {
              await client.call(
                'Input.dispatchMouseEvent',
                { type: 'mouseMoved', x, y, button: 'left', buttons: 1 },
                sid,
              );
            }
            await client.call(
              'Input.dispatchMouseEvent',
              { type: 'mouseReleased', x: dropX, y: start[1] - 12, button: 'left', clickCount: 1 },
              sid,
            );
          } else {
            const moves =
              gesture === 'lift'
                ? [
                    ...path(start, [start[0], start[1] - 30], 4),
                    ...path([start[0], start[1] - 30], [dropX, start[1] - 30]),
                  ]
                : path(start, [start[0] + 60, start[1]]);
            await client.call(
              'Input.dispatchTouchEvent',
              { type: 'touchStart', touchPoints: [{ x: start[0], y: start[1], id: 1 }] },
              sid,
            );
            for (const [x, y] of moves) {
              await client.call(
                'Input.dispatchTouchEvent',
                { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] },
                sid,
              );
            }
            await client.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sid);
          }
          await wait(SETTLE_MS);
          return { before, after: await read() };
        } finally {
          await client.call('Target.closeTarget', { targetId }, sid);
        }
      };
      try {
        for (const { width, height, gestures } of CASES) {
          for (const gesture of gestures) {
            const where = `${String(width)}x${String(height)} ${gesture}`;
            const { before, after } = await run(width, height, gesture);
            expect(before.keys, where).toHaveLength(5);
            const [first, second, third, ...rest] = before.keys;
            if (gesture === 'swipe') {
              expect(after.keys, `${where}: a sideways swipe moved a card`).toEqual(before.keys);
            } else {
              expect(after.keys, `${where}: the card did not land third`).toEqual([
                second,
                third,
                first,
                ...rest,
              ]);
            }
            // The drop is over: nothing is left lifted, no picker opened under
            // the release, and the game heard nothing.
            expect(after.dragging, where).toBe(0);
            expect(after.picking, `${where}: the drop also pressed the card`).toBe(0);
            expect(after.chosen, `${where}: a reorder submitted a choice`).toBe(0);
          }
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    BUDGET_MS,
  );
});
