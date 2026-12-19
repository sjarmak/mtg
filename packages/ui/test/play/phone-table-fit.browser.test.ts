// @vitest-environment node
/**
 * mtg-lab issues 363 and 364: in combat, an attacker in the band is drawn
 * whole, and the hand's thumbnail label stays out of the step bar above it.
 * Checked on a kernel table and a Forge table, on three phones and three
 * desktop windows.
 *
 * Each case mounts `./stack-hold-entry.ts` at its combat pause, inside the
 * app's `Shell`. Every rule that sizes a table is scoped to the Play route, and
 * a page without the `Shell` measures a layout no player sees. The kernel table
 * holds an empty hand, and the Forge table holds two cards.
 *
 * Measured with chrome-headless-shell 1254 on 2026-11-27, top and bottom edges
 * in CSS px:
 *
 * | where                 | before                                                       | after                                   |
 * | --------------------- | ------------------------------------------------------------ | --------------------------------------- |
 * | 844x390, both tables  | strip 59px, slot 80px (MIN_SLOT_REM): 13px of the card cut   | strip 83px, slot ends on its bottom edge |
 * | 932x430, both tables  | strip 66px against the same 80px slot: 6px cut               | strip 83px, slot ends on its bottom edge |
 * | 390x844, both tables  | 124px strip, whole                                           | unchanged                               |
 * | 844x390, kernel hand  | label 220 to 280 over a 231 to 269 row, 11px into the bar    | label 253 to 279 inside a 247 to 285 row |
 * | 932x430, kernel hand  | label 238 to 298 over a 249 to 287 row, 11px into the bar    | label 26px, inside its 38px row         |
 * | 390x844, kernel hand  | label 1080 to 1140 over a 1091 to 1129 row, 11px into the bar | label 1097 to 1123, inside its row     |
 * | desktop, kernel hand  | the same 60px label, 11px into the bar at all three windows  | label 26px, inside its 38px row         |
 * | desktop band          | the 18% share is already over the floor                       | unchanged                               |
 * | Forge hand, any size  | a 70px row held the 49px label                               | unchanged                               |
 *
 * Both cases fail on the table from before the fix and pass after it, on
 * ds-5090. The label overlap was not only a phone's: an empty hand in combat
 * pushed it into the bar at every window measured.
 *
 * No art: nothing here reads `out/art/`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'stack-hold-entry.ts');

let pending: Promise<string> | null = null;
function builtPage(): Promise<string> {
  pending ??= livePage(ENTRY, 'Phone table fit');
  return pending;
}

const VIEWPORTS = [
  { width: 844, height: 340, finger: true },
  { width: 844, height: 390, finger: true },
  { width: 932, height: 430, finger: true },
  { width: 390, height: 844, finger: true },
  { width: 1024, height: 768, finger: false },
  { width: 1280, height: 800, finger: false },
  { width: 1440, height: 900, finger: false },
] as const;

/** top, bottom */
type Span = readonly [number, number];

interface Reading {
  readonly strip: Span | null;
  readonly slots: readonly Span[];
  readonly bar: Span | null;
  readonly label: Span | null;
  readonly row: Span | null;
}

/** Wait for the combat band to hold its attacker, then read the boxes. */
const READING = `(async () => {
  const deadline = Date.now() + 8000;
  const entry = () => document.querySelector('.mtg-combat__entry');
  while (Date.now() < deadline && entry() === null) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const span = (element) => {
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return [rect.top, rect.bottom];
  };
  const row = document.querySelector(".mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail']");
  const head = row?.querySelector(':scope > .mtg-zone__head') ?? null;
  return {
    strip: span(document.querySelector('.mtg-combat__strip')),
    slots: Array.from(document.querySelectorAll('.mtg-combat__entry .mtg-slot')).map(span),
    bar: span(document.querySelector('.mtg-phasebar')),
    label: head === null || getComputedStyle(head).display === 'none' ? null : span(head),
    row: span(row),
  };
})()`;

const SLACK = 0.5;
const px = (span: Span): string => span.map((each) => each.toFixed(1)).join(' to ');

/** What is wrong with one reading, in words a failure can print. */
function problems(read: Reading): string[] {
  const found: string[] = [];
  if (read.strip === null || read.slots.length === 0) return ['the combat band holds no attacker'];
  for (const slot of read.slots) {
    if (slot[0] < read.strip[0] - SLACK || slot[1] > read.strip[1] + SLACK) {
      found.push(`an attacker's slot [${px(slot)}] is cut by the band's strip [${px(read.strip)}]`);
    }
  }
  if (read.bar === null) found.push('no step bar is drawn');
  else if (
    read.label !== null &&
    read.label[0] < read.bar[1] - SLACK &&
    read.label[1] > read.bar[0] + SLACK
  ) {
    found.push(`the hand's label [${px(read.label)}] overlaps the step bar [${px(read.bar)}]`);
  }
  if (read.label !== null && read.row !== null) {
    if (read.label[0] < read.row[0] - SLACK || read.label[1] > read.row[1] + SLACK) {
      found.push(`the hand's label [${px(read.label)}] runs outside its row [${px(read.row)}]`);
    }
  }
  return found;
}

describe('a combat table fits a phone', () => {
  for (const table of ['kernel', 'forge'] as const) {
    browserIt(
      `draws the attacker whole and keeps the hand label off the step bar (${table})`,
      async () => {
        const directory = await mkdtemp(join(tmpdir(), 'mtg-phone-table-fit-'));
        const chromeDirectory = await mkdtemp(join(tmpdir(), 'mtg-phone-table-fit-chrome-'));
        const file = join(directory, 'phone-table-fit.html');
        await writeFile(file, await builtPage(), 'utf8');
        const chrome = await launchChrome(chromeDirectory);
        const found: string[] = [];
        try {
          for (const viewport of VIEWPORTS) {
            const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
            const targetId = String(target['targetId']);
            const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
            const sessionId = String(attached['sessionId']);
            try {
              await chrome.client.call(
                'Emulation.setDeviceMetricsOverride',
                {
                  width: viewport.width,
                  height: viewport.height,
                  deviceScaleFactor: viewport.finger ? 3 : 1,
                  mobile: viewport.finger,
                },
                sessionId,
              );
              if (viewport.finger) {
                await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
              }
              const url = `${pathToFileURL(file).href}?table=${table}&beat=combat`;
              await chrome.client.call('Page.navigate', { url }, sessionId);
              const evaluated = await chrome.client.call(
                'Runtime.evaluate',
                { expression: READING, awaitPromise: true, returnByValue: true },
                sessionId,
                20_000,
              );
              expect(evaluated['exceptionDetails']).toBeUndefined();
              const read = (evaluated['result'] as { readonly value: Reading }).value;
              const at = `${String(viewport.width)}x${String(viewport.height)}`;
              found.push(...problems(read).map((problem) => `${at}: ${problem}`));
            } finally {
              await cleanupTarget(chrome.client, targetId, sessionId);
            }
          }
        } finally {
          await shutdownChrome(chrome);
          await rm(directory, { recursive: true, force: true });
          await rm(chromeDirectory, { recursive: true, force: true });
        }
        expect(found).toEqual([]);
      },
      120_000,
    );
  }
});
