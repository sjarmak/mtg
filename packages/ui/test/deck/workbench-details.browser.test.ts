// @vitest-environment node
/**
 * The workbench opens on the deck, with the plan, the shortfalls and the mana
 * base behind `Deck details` in the frame's head (issue 107).
 *
 * The live Decks tab opened on a variation link (`./live-workbench-details-entry.ts`):
 * fourteen rows, a three-sentence plan, four shortfalls and a two-color mana
 * base, the shape the issue measured. "First row" is the first card row's top
 * in the viewport; "rows in view" counts rows wholly inside the deck pane and
 * the viewport; "mana base" is the table's offset inside its pane, after
 * with the panel open.
 *
 * | viewport | first row    | rows in view | mana base    |
 * | -------- | ------------ | ------------ | ------------ |
 * | 1024x768 | 763 -> 518   | 0 -> 2       | 2162 -> 544  |
 * | 1280x800 | 718 -> 495   | 0 -> 4       | 1731 -> 479  |
 * | 1440x900 | 718 -> 495   | 3 -> 4       | 1676 -> 479  |
 * | 390x844  | 2412 -> 2100 | 0 -> 0       | 3025 -> 708  |
 *
 * Before is `origin/main` at `36826f5711`, where the plan and shortfalls sat
 * above the rows and the mana base below the last of them. After, all three are
 * one region behind the head's button, and the mana base is drawn only once it
 * is asked for. At 390x844 the deck pane sits under the form, as it did before,
 * so its rows are not on the first screen either way; what is asserted there is
 * that the button is on screen and that the panel is the same one.
 *
 * Without the change there is no `Deck details` button on this screen, so
 * every case fails on its first read.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-workbench-details-entry.ts');

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelectorAll('.mtg-workbench__entry').length > 0) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('the workbench never drew a row: ' + document.body.innerText.slice(0, 400))); return; }
    setTimeout(check, 25);
  };
  check();
})`;

const READ = `(() => {
  const round = (value) => Math.round(value);
  const right = document.querySelector('.mtg-workbench__right');
  const pane = right.getBoundingClientRect();
  const rows = [...document.querySelectorAll('.mtg-workbench__entry')];
  const top = (selector) => {
    const el = document.querySelector(selector);
    return el === null ? null : round(el.getBoundingClientRect().top - pane.top + right.scrollTop);
  };
  const button = [...document.querySelectorAll('button')].find((el) => el.textContent === 'Deck details') ?? null;
  const control = (() => {
    if (button === null) return null;
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      expanded: button.getAttribute('aria-expanded'),
      inView: rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
      onTop: hit === button || button.contains(hit),
    };
  })();
  const region = document.querySelector('[role="region"][aria-label="Deck details"]');
  return {
    viewport: innerWidth + 'x' + innerHeight,
    paneTop: round(pane.top),
    paneHeight: round(pane.height),
    rows: rows.length,
    firstRowTop: round(rows[0].getBoundingClientRect().top),
    firstRowOffset: round(rows[0].getBoundingClientRect().top - document.querySelector('.mtg-workbench__variation').getBoundingClientRect().top),
    shortNote: document.querySelector('.mtg-workbench__short-note')?.textContent ?? null,
    rowsInView: rows.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= pane.top && r.bottom <= Math.min(pane.bottom, innerHeight);
    }).length,
    planTop: top('.mtg-workbench__plan'),
    shortfallsTop: top('.mtg-workbench__shortfalls'),
    manaTop: top('.mtg-workbench__mana'),
    details: control,
    region: region === null ? null : {
      plan: region.querySelector('.mtg-workbench__plan') !== null,
      shortfalls: region.querySelectorAll('.mtg-workbench__shortfalls li').length,
      mana: region.querySelector('.mtg-workbench__mana') !== null,
      aboveRows: region.getBoundingClientRect().bottom <= rows[0].getBoundingClientRect().top,
    },
    pageScrolls: document.documentElement.scrollWidth > innerWidth,
  };
})()`;

interface Control {
  readonly expanded: string | null;
  readonly inView: boolean;
  readonly onTop: boolean;
}

interface Reading {
  readonly rows: number;
  readonly firstRowTop: number;
  readonly rowsInView: number;
  readonly shortNote: string | null;
  readonly planTop: number | null;
  readonly shortfallsTop: number | null;
  readonly manaTop: number | null;
  readonly details: Control | null;
  readonly region: {
    readonly plan: boolean;
    readonly shortfalls: number;
    readonly mana: boolean;
    readonly aboveRows: boolean;
  } | null;
  readonly pageScrolls: boolean;
}

async function drive(width: number, height: number): Promise<readonly Reading[]> {
  const page = await livePage(ENTRY, 'Workbench details');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-workbench-details-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-workbench-details-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'workbench.html');
  await writeFile(file, page, 'utf8');
  let targetId = '';
  let sessionId = '';
  const evaluate = async (expression: string): Promise<unknown> => {
    const answer = await chrome.client.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
      30_000,
    );
    if (answer['exceptionDetails'] !== undefined) {
      throw new Error(`the workbench page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  const shot = async (name: string): Promise<void> => {
    const png = await chrome.client.call('Page.captureScreenshot', { format: 'png' }, sessionId);
    await writeFile(`/tmp/mtg-107-${name}-${String(width)}.png`, Buffer.from(String(png['data']), 'base64'));
  };
  try {
    const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
    targetId = String(target['targetId']);
    const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await chrome.client.call('Page.enable', {}, sessionId);
    await chrome.client.call('Runtime.enable', {}, sessionId);
    await chrome.client.call(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 500 },
      sessionId,
    );
    await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
    await evaluate(SETTLED);
    const readings: Reading[] = [(await evaluate(READ)) as Reading];
    console.log(JSON.stringify(readings[0]));
    if (width < 500) await evaluate(`document.querySelector('.mtg-workbench__variation').scrollIntoView()`);
    await shot('closed');
    await evaluate(
      `[...document.querySelectorAll('button')].find((el) => el.textContent === 'Deck details').click()`,
    );
    await evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    );
    readings.push((await evaluate(READ)) as Reading);
    if (width < 500) await evaluate(`document.querySelector('.mtg-workbench__variation').scrollIntoView()`);
    await shot('open');
    console.log(JSON.stringify(readings[1]));
    return readings;
  } finally {
    if (targetId !== '' && sessionId !== '') {
      await cleanupTarget(chrome.client, targetId, sessionId).catch(() => undefined);
    }
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });
  }
}

function expectReadings(readings: readonly Reading[], desktop: boolean): void {
  const [closed, open] = readings;
  expect(closed?.rows).toBe(14);
  expect(closed?.details, 'no Deck details button in the head').toStrictEqual({
    expanded: 'false',
    inView: true,
    onTop: true,
  });
  expect(closed?.region).toBeNull();
  expect(
    [closed?.planTop, closed?.shortfallsTop, closed?.manaTop],
    'details drawn before asked for',
  ).toStrictEqual([null, null, null]);
  expect(closed?.shortNote).toBe('This build fell short in 4 ways; Deck details says which.');
  // Before this, 0 rows at 1024x768 and 1280x800.
  if (desktop) expect(closed?.rowsInView, 'the deck does not open on its cards').toBeGreaterThanOrEqual(2);
  expect(open?.details).toStrictEqual({ expanded: 'true', inView: true, onTop: true });
  expect(open?.region).toStrictEqual({ plan: true, shortfalls: 4, mana: true, aboveRows: true });
  for (const reading of readings) expect(reading.pageScrolls, 'the page scrolls sideways').toBe(false);
}

describe('the workbench opens on the deck, with its details behind a button', () => {
  for (const [width, height] of [
    [1024, 768],
    [1280, 800],
    [1440, 900],
    [390, 844],
  ] as const) {
    browserIt(
      `at ${String(width)}x${String(height)}`,
      async () => {
        expectReadings(await drive(width, height), width >= 500);
      },
      120_000,
    );
  }
});
