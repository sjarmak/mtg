// @vitest-environment node
/**
 * Undo and Redo on the Constructed builder, in a real browser (issue 328).
 *
 * The jsdom tests in `./saved-decks.test.ts` drive the same history through
 * `fireEvent`, which proves the handlers and nothing about the page a person
 * meets: whether the two buttons are on screen at a phone's width, whether
 * anything is drawn over them, and whether a real Ctrl+Z, sent through the
 * browser's own input pipeline rather than synthesized on a node, reaches the
 * document listener. This rig asks those three things at 1280x800 and at
 * 390x844, on a live `ConstructedGame` (`./live-deck-history-entry.ts`).
 *
 * Without the change there is no button named Undo and no key binding, so
 * every case here fails on its first read.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-deck-history-entry.ts');

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelector('[data-history="undo"]') !== null &&
        document.querySelector('[aria-label^="Play another "]') !== null) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('the builder never drew Undo and a pool card')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

/** Plays one copy each of the first `n` pool cards, through their own buttons. */
const PLAY = (n: number): string => `(() => {
  const seen = new Set();
  let played = 0;
  for (const button of document.querySelectorAll('[aria-label^="Play another "]')) {
    const name = button.getAttribute('aria-label');
    if (seen.has(name)) continue;
    seen.add(name);
    button.click();
    played += 1;
    if (played === ${String(n)}) break;
  }
  document.activeElement?.blur?.();
  return played;
})()`;

/** The pick count the deck pane states, the history buttons, and what is on top of each. */
const READ = `(() => {
  const note = [...document.querySelectorAll('*')].map((el) => el.textContent ?? '')
    .find((text) => / of \\d+ cards ·/.test(text) && text.length < 200) ?? '';
  const creatures = /(\\d+) creatures?(?: |$)/.exec(note);
  const spells = /(\\d+) noncreature spells?(?: |$)/.exec(note);
  const button = (kind) => {
    const el = document.querySelector('[data-history="' + kind + '"]');
    if (el === null) return null;
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      name: el.getAttribute('aria-label'),
      disabled: el.disabled,
      inView: rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0,
      onTop: hit === el || el.contains(hit),
    };
  };
  const bar = document.querySelector('.mtg-builder__bar');
  return {
    picked: creatures === null || spells === null ? null : Number(creatures[1]) + Number(spells[1]),
    undo: button('undo'),
    redo: button('redo'),
    barPx: bar === null ? null : Math.round(bar.getBoundingClientRect().height),
  };
})()`;

interface HistoryButton {
  readonly name: string;
  readonly disabled: boolean;
  readonly inView: boolean;
  readonly onTop: boolean;
}

interface Reading {
  readonly picked: number | null;
  readonly undo: HistoryButton | null;
  readonly redo: HistoryButton | null;
  readonly barPx: number | null;
}

/** CDP's modifier bits: Ctrl is 2, Shift is 8. */
const CTRL = 2;
const SHIFT = 8;

async function drive(width: number, height: number): Promise<readonly Reading[]> {
  const page = await livePage(ENTRY, 'Deck history');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-deck-history-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-deck-history-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'history.html');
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
      throw new Error(`the history page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  const frame = (): Promise<unknown> =>
    evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    );
  const read = async (): Promise<Reading> => {
    await frame();
    await evaluate(`(() => {
      const toggle = document.querySelector('.mtg-builder-tools-toggle');
      if (toggle?.getClientRects().length && toggle.getAttribute('aria-expanded') === 'false') toggle.click();
    })()`);
    await frame();
    return (await evaluate(READ)) as Reading;
  };
  const key = async (letter: string, modifiers: number): Promise<void> => {
    const code = `Key${letter.toUpperCase()}`;
    const text = modifiers & SHIFT ? letter.toUpperCase() : letter;
    const base = { modifiers, key: text, code, windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0) };
    await chrome.client.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }, sessionId);
    await chrome.client.call('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, sessionId);
  };
  try {
    const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
    targetId = String(target['targetId']);
    const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await chrome.client.call('Page.enable', {}, sessionId);
    await chrome.client.call('Runtime.enable', {}, sessionId);
    const mobile = width < 500;
    await chrome.client.call(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile },
      sessionId,
    );
    await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
    await evaluate(SETTLED);
    const readings: Reading[] = [await read()];
    await evaluate(PLAY(3));
    readings.push(await read());
    const undo = readings[1]?.undo?.name ?? '';
    await evaluate(`document.querySelector('[data-history="undo"]').click()`);
    readings.push(await read());
    await key('z', CTRL);
    readings.push(await read());
    await key('z', CTRL | SHIFT);
    readings.push(await read());
    await key('y', CTRL);
    readings.push(await read());
    console.log(width, height, undo, JSON.stringify(readings));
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

function expectSteps(readings: readonly Reading[]): void {
  const [fresh, played, button, ctrlZ, ctrlShiftZ, ctrlY] = readings;
  expect(fresh?.undo?.disabled, 'Undo is live on an empty deck').toBe(true);
  expect(played?.picked).toBe(3);
  expect(played?.undo?.disabled).toBe(false);
  expect(played?.undo?.name ?? '', 'Undo does not say what it reverses').toMatch(/^Undo −1 /u);
  expect(button?.picked, 'the Undo button did not take a card back').toBe(2);
  expect(ctrlZ?.picked, 'Ctrl+Z did not take a card back').toBe(1);
  expect(ctrlShiftZ?.picked, 'Ctrl+Shift+Z did not put a card back').toBe(2);
  expect(ctrlY?.picked, 'Ctrl+Y did not put a card back').toBe(3);
  expect(ctrlY?.redo?.disabled).toBe(true);
  for (const reading of readings) {
    for (const control of [reading.undo, reading.redo]) {
      expect(control?.inView, 'a history button is off screen').toBe(true);
      expect(control?.onTop, 'something is drawn over a history button').toBe(true);
    }
  }
}

describe('undo and redo on the Constructed builder', () => {
  browserIt(
    'steps through three adds by button and by key at 1280x800',
    async () => {
      expectSteps(await drive(1280, 800));
    },
    120_000,
  );

  browserIt(
    'does the same on a 390x844 phone, with both buttons on screen and uncovered',
    async () => {
      expectSteps(await drive(390, 844));
    },
    120_000,
  );
});
