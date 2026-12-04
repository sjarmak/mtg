// @vitest-environment node
/**
 * The three marks issue 325 adds to the pass and to combat, in a real browser
 * at desktop widths and on an upright and a sideways phone.
 *
 *  - **Floating mana.** Two mana in the pool at a main phase over an empty
 *    stack: the pass carries `data-floating-mana`, a keyline and the sentence
 *    above it, and pressing it still submits the kernel's pass index.
 *  - **Combat totals.** A 3/5 trampler and a 2/1 double striker. Attacking with
 *    both reads 7 damage if unblocked (3, plus 2 twice) with first strike in
 *    combat. Blocking the trampler with a 2/1 lets 6 through: 2 trample past the
 *    blocker's 1 lethal, and the unblocked double striker's 4.
 *  - **Where the pass stops.** A whole dealt game through `LiveGame`: before each
 *    press the button names a step or `End turn`, and after it the phase bar's
 *    current node is that step in the same turn, or the turn has moved on.
 *
 * Every assertion reads a mark the change adds, so each fails on `main`: no
 * `data-floating-mana`, no `Combat totals` region, no `data-stop` on the pass.
 *
 * Read on 2026-11-25, at every viewport below: the floating-mana sentence and
 * keyline, the totals line and the pass's sub-label were each on screen and
 * unclipped; on both phones the roster is reached through the shut column's
 * flyout, which is the path a phone player takes.
 *
 * | viewport      | floating mark | attack total | block total | pass names its stop |
 * | ------------- | ------------- | ------------ | ----------- | ------------------- |
 * | 1024x768      | yes           | 7            | 6           | yes                 |
 * | 1280x800      | yes           | 7            | 6           | not driven          |
 * | 390x844 phone | yes           | 7            | 6           | yes                 |
 * | 844x390 phone | yes           | 7            | 6           | not driven          |
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import type { Step } from '@mtg/kernel';
import { stepAbbreviation } from '../../src/routes/play/prompt';
import { livePage } from '../support/live-page';
import type { CdpClient, EmulatedDevice } from '../support/chrome';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'pass-combat-marks-entry.ts');

interface Viewport extends EmulatedDevice {
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' },
  { width: 844, height: 390, mobile: true, pointer: 'coarse' },
];

let built: Promise<string> | null = null;
function bundle(): Promise<string> {
  built ??= livePage(ENTRY, 'Pass and combat marks');
  return built;
}

interface Tab {
  readonly client: CdpClient;
  readonly sessionId: string;
  readonly targetId: string;
}

async function evaluate(tab: Tab, expression: string): Promise<unknown> {
  const answer = await tab.client.call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    tab.sessionId,
    60_000,
  );
  if (answer['exceptionDetails'] !== undefined) {
    throw new Error(`the page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
  }
  return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
}

/** Page helpers, installed ahead of the bundle. */
const HELPERS = `
window.mtgFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
window.mtgVisible = (node) => node !== null && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
window.mtgPass = () => [...document.querySelectorAll('button.mtg-play__pass')].find(window.mtgVisible) ?? null;
window.mtgBox = (node) => { const b = node.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height }; };
window.mtgOnScreen = (node) => { const b = node.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1; };
window.mtgDeclare = async () => {
  const seen = () => [...document.querySelectorAll('.mtg-declare')].find(window.mtgVisible) ?? null;
  if (seen() === null) {
    const alert = document.querySelector('.mtg-ask-alert__button');
    if (alert !== null && alert.getAttribute('aria-expanded') !== 'true') { alert.click(); await window.mtgFrames(); }
  }
  return seen();
};
`;

async function open(client: CdpClient, directory: string, which: string, viewport: Viewport): Promise<Tab> {
  const page = (await bundle()).replace(
    '<div id="root"></div>',
    `<div id="root"></div><script>window.mtgCase = ${JSON.stringify(which)};${HELPERS}</script>`,
  );
  const file = join(directory, `${which}-${String(viewport.width)}.html`);
  await writeFile(file, page, 'utf8');
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
  const tab: Tab = { client, sessionId: String(attached['sessionId']), targetId };
  await client.call('Page.enable', {}, tab.sessionId);
  await client.call('Runtime.enable', {}, tab.sessionId);
  await client.call(
    'Emulation.setDeviceMetricsOverride',
    {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.mobile ?? false,
    },
    tab.sessionId,
  );
  const pointer =
    viewport.pointer === undefined
      ? []
      : [
          { name: 'pointer', value: viewport.pointer },
          { name: 'any-pointer', value: viewport.pointer },
        ];
  await client.call(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...pointer] },
    tab.sessionId,
  );
  const navigation = await client.call('Page.navigate', { url: pathToFileURL(file).href }, tab.sessionId);
  if (navigation['errorText'] !== undefined) throw new Error(String(navigation['errorText']));
  await evaluate(
    tab,
    `new Promise((resolve, reject) => {
      const deadline = Date.now() + 20000;
      const check = () => {
        if (document.readyState === 'complete' && window.mtgPass() !== null) { window.mtgFrames().then(resolve); return; }
        if (Date.now() > deadline) { reject(new Error('no pass button mounted')); return; }
        setTimeout(check, 25);
      };
      check();
    })`,
  );
  return tab;
}

interface FloatingReading {
  readonly marked: boolean;
  readonly landDrop: boolean;
  readonly name: string;
  readonly note: string;
  readonly announced: string;
  readonly keyline: string;
  readonly onScreen: boolean;
  readonly passAt: number | null;
  readonly chosen: readonly unknown[];
}

const READ_FLOATING = `(async () => {
  const pass = window.mtgPass();
  const note = [...document.querySelectorAll('.mtg-priority__mana')].find(window.mtgVisible);
  const region = document.querySelector('[role="status"][aria-label="Floating mana"]');
  const reading = {
    marked: pass.hasAttribute('data-floating-mana'),
    landDrop: pass.hasAttribute('data-land-drop'),
    name: pass.getAttribute('aria-label') ?? pass.textContent,
    note: note === undefined ? '' : note.textContent,
    announced: region === null ? '' : region.textContent,
    keyline: getComputedStyle(pass).boxShadow,
    onScreen: window.mtgOnScreen(pass),
    passAt: window.mtgPassAt,
  };
  pass.click();
  await window.mtgFrames();
  return { ...reading, chosen: window.mtgChosen };
})()`;

interface TotalsReading {
  readonly text: string;
  readonly damage: string | null;
  readonly blocked: string | null;
  readonly unblocked: string | null;
  readonly firstStrike: string | null;
  readonly onScreen: boolean;
}

const READ_TOTALS = `(() => {
  const line = [...document.querySelectorAll('.mtg-declare__totals')].find(window.mtgVisible);
  if (line === undefined) return null;
  return {
    text: line.textContent,
    damage: line.getAttribute('data-damage'),
    blocked: line.getAttribute('data-blocked'),
    unblocked: line.getAttribute('data-unblocked'),
    firstStrike: line.getAttribute('data-first-strike'),
    onScreen: window.mtgOnScreen(line),
  };
})()`;

/** Stages every attacker by pressing each roster row. */
const STAGE_ATTACK = `(async () => {
  const panel = await window.mtgDeclare();
  if (panel === null) return 'no roster';
  for (const row of [...panel.querySelectorAll('.mtg-declare__row')]) { row.click(); await window.mtgFrames(); }
  return 'staged';
})()`;

/** Blocks the trampler with the viewer's one creature. */
const STAGE_BLOCK = `(async () => {
  const panel = await window.mtgDeclare();
  if (panel === null) return 'no roster';
  const row = panel.querySelector('.mtg-declare__row');
  if (row === null) return 'no blocker';
  row.click();
  await window.mtgFrames();
  const again = await window.mtgDeclare();
  const answer = [...again.querySelectorAll('.mtg-declare__answer')].find((node) => node.textContent.includes('Thornhide Guardian'));
  if (answer === undefined) return 'no answer for the trampler';
  answer.click();
  await window.mtgFrames();
  return 'staged';
})()`;

interface Press {
  readonly label: string | null;
  readonly turnBefore: number;
  readonly stepAfter: string | null;
  readonly turnAfter: number;
}

/**
 * Plays the dealt game forward by its own buttons, recording each pass press:
 * the label before it and where the phase bar stands after it, with any beat
 * continued through first, because a beat pauses and asks nothing.
 */
const PLAY_PRESSES = `(async () => {
  const turn = () => { const text = document.querySelector('.mtg-phasebar')?.textContent ?? ''; const m = /Turn (\\d+)/.exec(text); return m === null ? -1 : Number(m[1]); };
  const step = () => document.querySelector('.mtg-phasebar__node[aria-current="step"]')?.getAttribute('data-step') ?? null;
  const button = (name) => [...document.querySelectorAll('button')].find((b) => !b.disabled && (b.getAttribute('aria-label') ?? b.textContent.trim()) === name);
  const settle = async () => {
    for (let i = 0; i < 40; i += 1) {
      const go = button('Continue') ?? button('Keep this hand');
      if (go === undefined) return;
      go.click();
      await window.mtgFrames();
    }
  };
  const railMove = async (wanted) => {
    const alert = document.querySelector('.mtg-ask-alert__button');
    if (alert !== null && alert.getAttribute('aria-expanded') !== 'true') { alert.click(); await window.mtgFrames(); }
    const moves = [...document.querySelectorAll('[role="group"][aria-label="Legal moves"]')].find(window.mtgVisible);
    return moves === undefined ? undefined
      : [...moves.querySelectorAll('button.mtg-choice')].find((b) => !b.disabled && wanted(b.textContent));
  };
  const presses = [];
  for (let i = 0; i < 120 && presses.length < 10; i += 1) {
    await settle();
    const pass = window.mtgPass();
    if (pass === null) break;
    if (pass.disabled) {
      // A declaration, a discard, an ordering: answered with the first move the
      // rail offers, opening the shut column's flyout first on a phone.
      const answer = await railMove((text) => !text.startsWith('Concede'));
      if (answer === undefined) break;
      answer.click();
      await window.mtgFrames();
      continue;
    }
    // The land drop, so the hand ends a turn at seven and a pass from the
    // second main can hand the turn over instead of stopping for a discard.
    const land = await railMove((text) => text.startsWith('Play '));
    if (land !== undefined) { land.click(); await window.mtgFrames(); continue; }
    const label = pass.getAttribute('data-stop');
    const turnBefore = turn();
    pass.click();
    await window.mtgFrames();
    await settle();
    presses.push({ label, turnBefore, stepAfter: step(), turnAfter: turn() });
  }
  return presses;
})()`;

async function inChrome(body: (client: CdpClient, directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'mtg-pass-marks-'));
  const chrome = await launchChrome(join(directory, 'chrome'));
  let failure: unknown;
  try {
    await body(chrome.client, directory);
  } catch (error: unknown) {
    failure = error;
  } finally {
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
  }
  if (failure !== undefined) throw failure;
}

async function closeTab(tab: Tab): Promise<void> {
  await cleanupTarget(tab.client, tab.targetId, tab.sessionId).catch(() => undefined);
}

function where(viewport: Viewport): string {
  return `${String(viewport.width)}x${String(viewport.height)}`;
}

describe('the pass and combat marks', () => {
  browserIt(
    'marks floating mana on the pass and still submits the pass index',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of VIEWPORTS) {
          const tab = await open(client, directory, 'floating', viewport);
          const read = (await evaluate(tab, READ_FLOATING)) as FloatingReading;
          await closeTab(tab);
          const at = where(viewport);
          expect(read.marked, `${at}: the pass carries no floating-mana mark`).toBe(true);
          expect(read.landDrop, `${at}: premise, the land drop is already spent`).toBe(false);
          expect(read.note, at).toBe('2 mana floating, and passing empties the pool');
          expect(read.announced, at).toBe(read.note);
          expect(read.keyline, `${at}: no keyline drawn`).not.toBe('none');
          expect(read.onScreen, `${at}: the pass is off screen`).toBe(true);
          expect(read.passAt, at).not.toBeNull();
          expect(read.chosen, `${at}: the press did not submit the pass index alone`).toEqual([read.passAt]);
        }
      });
    },
    180_000,
  );

  browserIt(
    'totals a staged attack with a double striker and a chump-blocked trampler',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of VIEWPORTS) {
          const at = where(viewport);
          const attack = await open(client, directory, 'attack', viewport);
          expect(await evaluate(attack, STAGE_ATTACK), at).toBe('staged');
          const attacking = (await evaluate(attack, READ_TOTALS)) as TotalsReading | null;
          await closeTab(attack);
          expect(attacking, `${at}: no totals line while attackers are staged`).not.toBeNull();
          expect(attacking?.damage, at).toBe('7');
          expect(attacking?.firstStrike, at).toBe('true');
          expect(attacking?.text, at).toBe('2 attackers, 7 damage if unblocked, first strike in combat');
          expect(attacking?.onScreen, `${at}: the totals line is off screen`).toBe(true);

          const block = await open(client, directory, 'blocks', viewport);
          expect(await evaluate(block, STAGE_BLOCK), at).toBe('staged');
          const blocking = (await evaluate(block, READ_TOTALS)) as TotalsReading | null;
          await closeTab(block);
          expect(blocking, `${at}: no totals line while blocks are staged`).not.toBeNull();
          expect(blocking?.blocked, at).toBe('1');
          expect(blocking?.unblocked, at).toBe('1');
          // 3 trample past the chump's 1 lethal is 2, plus the double striker's 2 twice.
          expect(blocking?.damage, at).toBe('6');
          expect(blocking?.text, at).toBe(
            '2 attackers, 1 blocked, 1 unblocked, 6 damage gets through, first strike in combat',
          );
          expect(blocking?.onScreen, `${at}: the totals line is off screen`).toBe(true);
        }
      });
    },
    240_000,
  );

  browserIt(
    'keeps the visible Pass subtitle whole and names the skipped stop at every width',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of VIEWPORTS) {
          const tab = await open(client, directory, 'skip', viewport);
          const read = (await evaluate(
            tab,
            `(() => {
              const pass = window.mtgPass();
              const lines = [...pass.querySelectorAll('.mtg-play__pass-stop')].filter(window.mtgVisible);
              return {
                name: pass.getAttribute('aria-label'),
                lines: lines.map((line) => line.innerText),
                clipped: lines.map((line) => [line.scrollWidth, line.clientWidth]).filter(([scroll, client]) => scroll > client + 1),
                onScreen: window.mtgOnScreen(pass),
                // What the middle of each line hits, so a taller button that slid
                // under a neighbor in the column is caught rather than only clipped.
                // A word wider than its line is one the browser broke mid-word.
                broken: lines.flatMap((line) => {
                  const font = getComputedStyle(line).font;
                  const ink = document.createElement('canvas').getContext('2d');
                  ink.font = font;
                  return line.innerText.split(' ').filter((word) => ink.measureText(word).width > line.clientWidth + 0.5);
                }),
                covered: lines.filter((line) => {
                  const box = line.getBoundingClientRect();
                  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
                  return hit === null || !pass.contains(hit);
                }).length,
              };
            })()`,
          )) as {
            name: string | null;
            lines: string[];
            clipped: number[][];
            onScreen: boolean;
            covered: number;
            broken: string[];
          };
          await closeTab(tab);
          const at = where(viewport);
          expect(read.lines, at).toEqual(
            viewport.width === 844 ? ['Main 2'] : ['Go to Main 2', 'skips Begin combat'],
          );
          expect(read.name, at).toBe('Pass, go to Main 2, skips Begin combat: nothing to play there');
          expect(read.clipped, `${at}: a line of the label is cut off (scroll, client)`).toEqual([]);
          expect(read.onScreen, `${at}: the pass is off screen`).toBe(true);
          expect(read.covered, `${at}: something is drawn over the label`).toBe(0);
          expect(read.broken, `${at}: a word of the label breaks mid-word`).toEqual([]);
        }
      });
    },
    180_000,
  );

  browserIt(
    'names the step the pass stops at, and play halts there',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]] as const) {
          if (viewport === undefined) continue;
          const at = where(viewport);
          const tab = await open(client, directory, 'live', viewport);
          const presses = (await evaluate(tab, PLAY_PRESSES)) as readonly Press[];
          await closeTab(tab);
          const labeled = presses.filter((press) => press.label !== null);
          expect(
            labeled.length,
            `${at}: no press carried a destination: ${JSON.stringify(presses)}`,
          ).toBeGreaterThan(2);
          expect(
            labeled.some((press) => press.label?.startsWith('Go to ') === true),
            `${at}: ${JSON.stringify(presses)}`,
          ).toBe(true);
          expect(
            labeled.some((press) => press.label?.startsWith('End turn') === true),
            `${at}: no press handed the turn over: ${JSON.stringify(presses)}`,
          ).toBe(true);
          for (const press of labeled) {
            const said = JSON.stringify(press);
            // The destination is the part before the middle dot; what follows names
            // the stops passed on the way, which the halt being later than they
            // already shows.
            const where = press.label?.split(' · ')[0] ?? null;
            if (where === 'End turn') {
              expect(press.turnAfter, `${at}: End turn stayed in the turn: ${said}`).toBeGreaterThan(
                press.turnBefore,
              );
            } else {
              expect(press.turnAfter, `${at}: ${said}`).toBe(press.turnBefore);
              expect(
                press.stepAfter === null ? null : `Go to ${stepAbbreviation(press.stepAfter as Step)}`,
                `${at}: the label and the halt disagree: ${said}`,
              ).toBe(where);
            }
          }
        }
      });
    },
    240_000,
  );
});
