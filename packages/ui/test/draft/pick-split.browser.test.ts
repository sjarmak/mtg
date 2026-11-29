// @vitest-environment node
/**
 * The deck and sideboard split while drafting, in a real browser (issue 343).
 *
 * A live kernel draft (`./live-pick-split-entry.ts`) at 1280x800 and at a
 * 390x844 phone. Three picks are made, two of them into the sideboard through
 * the destination control beside the Pick button; one of the two is moved back
 * to the deck from the pool; the draft is then finished with every later pick
 * left at the default; and the builder the route opens must start from that
 * split rather than from the suggestion.
 *
 * What is measured, because jsdom can say none of it:
 *
 * - the destination control and the commit are on screen and uncovered, and on
 *   the phone the pinned commit bar is still one row tall, which is the height
 *   `../../src/styles/draft-mobile.ts` reserves above the tab row for it;
 * - the destination goes back to Deck after each pick;
 * - the pool head and the sideboard column agree on the split, and a move
 *   changes both;
 * - the builder's pool pane counts exactly the one sideboarded pick as not in
 *   the deck. The suggestion leaves about twenty out, so a builder that ignored
 *   the split reads twenty-odd here.
 *
 * Before the change there is no `Pick into` group, so every case fails on its
 * first reading.
 *
 * | size    | foot height | sideboard after moves | builder: not in deck |
 * | ------- | ----------- | --------------------- | -------------------- |
 * | before  | no control  | not drawn             | suggestion's ~22     |
 * | after   | one row     | 1                     | 1                    |
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-pick-split-entry.ts');
const SLACK_PX = 1;
/** `../../src/styles/draft-mobile.ts`'s COMMIT_BAR at the rig's 16px root. */
const COMMIT_BAR_PX = TOUCH_TARGET_PX + 2 * 8 + 1;

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelector('[aria-label^="Draft pack"] button') !== null) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('the draft never drew a pack')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

/**
 * The three presses of one pick, each its own evaluation so React renders
 * between them: a press reads the state the last render left, and a Pick
 * pressed in the same task as the card it names finds itself still disabled.
 */
const CHOOSE = `(() => {
  const pack = document.querySelector('[aria-label^="Draft pack"]');
  if (pack === null) return false;
  pack.querySelector('button').click();
  return true;
})()`;
const DESTINATION = (into: 'Deck' | 'Sideboard'): string => `(() => {
  const dest = [...document.querySelectorAll('[aria-label="Pick into"] button')]
    .find((b) => b.textContent === '${into}');
  if (dest === undefined) throw new Error('no ${into} destination');
  dest.click();
  return true;
})()`;
const COMMIT = `(() => {
  const commit = [...document.querySelectorAll('.mtg-rail__foot > button')]
    .find((b) => /^Pick .+/.test(b.textContent ?? '') && !b.disabled);
  if (commit === undefined) throw new Error('no live Pick button');
  commit.click();
  return true;
})()`;

/** Selects the first sideboard strip and presses the rail's move button. */
const MOVE_BACK = `(() => {
  const cols = [...document.querySelectorAll('.mtg-draft__poolbox .mtg-strips__col')];
  const side = cols.find((c) => (c.getAttribute('aria-label') ?? '').startsWith('Sideboard'));
  if (side === undefined) throw new Error('no sideboard column');
  side.querySelector('.mtg-strips__card').click();
  return true;
})()`;
const PRESS_MOVE = `(() => {
  const move = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Move to deck');
  if (move === undefined) throw new Error('no Move to deck button');
  move.click();
  return true;
})()`;

const READ_DRAFT = `(() => {
  const visible = (el) => {
    if (el === null || el === undefined) return null;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      width: Math.round(r.width),
      inView: r.width > 0 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5
        && r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5,
      onTop: hit === el || el.contains(hit),
    };
  };
  const foot = [...document.querySelectorAll('.mtg-rail__foot')]
    .find((f) => f.getBoundingClientRect().width > 0) ?? null;
  const dest = foot?.querySelector('[aria-label="Pick into"]') ?? null;
  const buttons = dest === null ? [] : [...dest.querySelectorAll('button')];
  const cols = [...document.querySelectorAll('.mtg-draft__poolbox .mtg-strips__col')];
  const side = cols.find((c) => (c.getAttribute('aria-label') ?? '').startsWith('Sideboard'));
  return {
    hasControl: dest !== null,
    pressed: buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
    deckButton: visible(buttons[0]),
    sideButton: visible(buttons[1]),
    commit: visible(foot?.querySelector(':scope > button')),
    footHeight: foot === null ? null : Math.round(foot.getBoundingClientRect().height),
    head: document.querySelector('.mtg-draft__pool .mtg-deck__pane-note')?.textContent ?? null,
    sideStrips: side === undefined ? 0 : side.querySelectorAll('.mtg-strips__card').length,
    pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

const READ_BUILDER = `(() => ({
  pack: document.querySelector('[aria-label^="Draft pack"]') !== null,
  poolNote: document.querySelector('[data-pane="pool"] .mtg-deck__pane-note')?.textContent ?? null,
  stored: Object.keys(localStorage).filter((k) => k.startsWith('mtg.draft.split:')),
  picks: (globalThis.__draftParams?.picks ?? '').length > 0,
}))()`;

interface Control {
  readonly width: number;
  readonly inView: boolean;
  readonly onTop: boolean;
}

interface DraftReading {
  readonly hasControl: boolean;
  readonly pressed: readonly string[];
  readonly deckButton: Control | null;
  readonly sideButton: Control | null;
  readonly commit: Control | null;
  readonly footHeight: number | null;
  readonly head: string | null;
  readonly sideStrips: number;
  readonly pageOverflowX: number;
}

interface BuilderReading {
  readonly pack: boolean;
  readonly poolNote: string | null;
  readonly stored: readonly string[];
  readonly picks: boolean;
}

async function drive(
  width: number,
  height: number,
): Promise<{
  readonly readings: readonly DraftReading[];
  readonly builder: BuilderReading;
}> {
  const page = await livePage(ENTRY, 'Pick split');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-pick-split-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-pick-split-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'split.html');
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
      throw new Error(`the draft page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  const frame = (): Promise<unknown> =>
    evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    );
  const read = async (): Promise<DraftReading> => {
    await frame();
    return (await evaluate(READ_DRAFT)) as DraftReading;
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
    const pick = async (into: 'Deck' | 'Sideboard' | null): Promise<boolean> => {
      if (!((await evaluate(CHOOSE)) as boolean)) return false;
      await frame();
      if (into !== null) {
        await evaluate(DESTINATION(into));
        await frame();
      }
      await evaluate(COMMIT);
      return true;
    };
    // Read with a card chosen: at a desk the foot is hidden until there is
    // something to commit (`../../src/styles/printed-reading.ts`).
    await evaluate(CHOOSE);
    const readings: DraftReading[] = [await read()];
    await pick('Sideboard');
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    await pick(null);
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    await pick('Sideboard');
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    await evaluate(MOVE_BACK);
    await frame();
    await evaluate(PRESS_MOVE);
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    for (let guard = 0; guard < 60; guard += 1) {
      await frame();
      if (!(await pick(null))) break;
    }
    await frame();
    const builder = (await evaluate(READ_BUILDER)) as BuilderReading;
    return { readings, builder };
  } finally {
    if (targetId !== '' && sessionId !== '') {
      await cleanupTarget(chrome.client, targetId, sessionId).catch(() => undefined);
    }
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });
  }
}

function expectSplit(at: string, phone: boolean, result: Awaited<ReturnType<typeof drive>>): void {
  const [fresh, sideboarded, decked, second, moved] = result.readings;
  expect(fresh?.hasControl, `${at}: no destination control beside Pick`).toBe(true);
  expect(fresh?.pressed, `${at}: the default destination is not Deck`).toEqual(['Deck']);
  expect(sideboarded?.pressed, `${at}: the destination did not fall back to Deck`).toEqual(['Deck']);
  expect(sideboarded?.head).toBe('0 in deck · 1 in sideboard');
  expect(decked?.head).toBe('1 in deck · 1 in sideboard');
  expect(second?.head).toBe('1 in deck · 2 in sideboard');
  expect(second?.sideStrips, `${at}: the sideboard column disagrees with its head`).toBe(2);
  expect(moved?.head, `${at}: Move to deck did not move the pick`).toBe('2 in deck · 1 in sideboard');
  expect(moved?.sideStrips).toBe(1);
  for (const reading of result.readings) {
    expect(reading.pageOverflowX, `${at}: the page scrolls sideways`).toBeLessThanOrEqual(SLACK_PX);
    for (const [name, control] of [
      ['Deck', reading.deckButton],
      ['Sideboard', reading.sideButton],
      ['the commit', reading.commit],
    ] as const) {
      expect(control?.inView, `${at}: ${name} is off screen`).toBe(true);
      expect(control?.onTop, `${at}: something is drawn over ${name}`).toBe(true);
    }
    expect(reading.commit?.width ?? 0, `${at}: the commit is crushed by the control`).toBeGreaterThanOrEqual(
      100,
    );
    if (phone) {
      expect(reading.footHeight ?? Infinity, `${at}: the pinned bar grew a second row`).toBeLessThanOrEqual(
        COMMIT_BAR_PX + SLACK_PX,
      );
    }
  }
  expect(result.builder.pack, `${at}: the draft did not finish`).toBe(false);
  expect(result.builder.stored, `${at}: no split was recorded`).toHaveLength(1);
  expect(result.builder.poolNote ?? '', `${at}: the builder did not start from the drafted split`).toContain(
    '1 not in the deck',
  );
}

describe('the deck and sideboard split while drafting', () => {
  browserIt(
    'picks into the sideboard, moves a pick back, and opens the builder on the split at 1280x800',
    async () => {
      expectSplit('1280x800', false, await drive(1280, 800));
    },
    180_000,
  );

  browserIt(
    'does the same on a 390x844 phone with the pinned bar one row tall',
    async () => {
      expectSplit('390x844', true, await drive(390, 844));
    },
    180_000,
  );
});
