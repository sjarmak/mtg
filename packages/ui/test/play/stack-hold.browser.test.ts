// @vitest-environment node
/**
 * Issue 359: the other seat's spell is shown on the stack, readable, before it
 * resolves, on a kernel table and on a Forge table, at desktop and phone sizes.
 *
 * Before the change neither table drew it. The kernel table settled the bot's
 * cast and its resolution inside one `advance`, so the first frame painted had
 * an empty stack; the Forge table was handed priority with the spell on the
 * stack and `automaticBackendPass` passed it before the first paint. Each case
 * below fails on that: the kernel table never shows the spell, and the Forge
 * table has already submitted its pass when the spell is looked for.
 *
 * Measured on 2026-11-27 with chrome-headless-shell 1254, at Normal pace (a
 * 1500ms hold). Before: the kernel table never drew Lightning Lash (the spell
 * had resolved inside the settle loop) and the Forge table had submitted its
 * pass before the spell was looked for, at both sizes. After:
 *
 * | table  | viewport | stack row on screen | panel sentence                                             | continued after |
 * | ------ | -------- | ------------------- | ---------------------------------------------------------- | --------------- |
 * | kernel | 1280x800 | yes                 | Bot casts Lightning Lash targeting your Emberflow Raider.  | 1532ms          |
 * | kernel | 390x844  | yes                 | Bot casts Lightning Lash targeting your Emberflow Raider.  | 1518ms          |
 * | forge  | 1280x800 | yes                 | Forge bot's Lightning Bolt is on the stack.                | 1528ms          |
 * | forge  | 390x844  | yes                 | Forge bot's Lightning Bolt is on the stack.                | 1526ms          |
 *
 * The bound asserted is over 1000ms rather than the 1500 it measured, so a
 * loaded box that paints late cannot fail it; the pre-change table acted at 0.
 * No art: nothing here reads `out/art/`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'stack-hold-entry.ts');

let pending: Promise<string> | null = null;
function builtPage(): Promise<string> {
  pending ??= livePage(ENTRY, 'Stack hold');
  return pending;
}

interface Held {
  readonly rowVisible: boolean;
  readonly continueVisible: boolean;
  readonly blockingPanel: boolean;
  readonly sentence: string;
  readonly actedBeforeHold: number;
  readonly actedAfterMs: number;
  readonly readPace?: string;
  readonly settingsContained?: boolean;
  readonly controlReachable?: boolean;
}

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
  { name: 'phone landscape', width: 844, height: 390, mobile: true },
  { name: 'tablet landscape', width: 1180, height: 820, mobile: true },
] as const;

const TABLES = [
  { table: 'kernel', spell: 'Lightning Lash', pace: 'short' },
  { table: 'forge', spell: 'Lightning Bolt', pace: 'short' },
  { table: 'kernel', spell: 'Lightning Lash', pace: 'hold' },
  { table: 'forge', spell: 'Lightning Bolt', pace: 'hold' },
] as const;

describe('the other seat plays a spell', () => {
  browserIt(
    'keeps reading settings reachable above a full opening hand',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-read-settings-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      const file = join(directory, 'opening.html');
      await writeFile(
        file,
        await livePage(join(dirname(ENTRY), 'opening-fit-live-entry.ts'), 'Reading settings'),
      );
      try {
        for (const viewport of VIEWPORTS) {
          const seen = await measurePage(
            chrome.client,
            file,
            viewport.width,
            viewport.height,
            `(async () => {
              [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Keep this hand').click();
              await new Promise(resolve => requestAnimationFrame(resolve));
              document.querySelector('.mtg-turnstops__head').click();
              await new Promise(resolve => requestAnimationFrame(resolve));
              const panel = document.querySelector('.mtg-turnstops__panel').getBoundingClientRect();
              const control = document.querySelector('.mtg-turnstops select');
              const box = control.getBoundingClientRect();
              const main = document.querySelector('.mtg-shell__main').getBoundingClientRect();
              return {
                contained: panel.top >= Math.max(0, main.top) && panel.bottom <= innerHeight,
                reachable: box.top >= panel.top && box.bottom <= panel.bottom
                  && control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
              };
            })()`,
            viewport.name,
            '.mtg-prompt',
            true,
            { mobile: viewport.mobile, pointer: viewport.mobile ? 'coarse' : 'fine' },
          );
          expect(seen, viewport.name).toEqual({ contained: true, reachable: true });
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );

  for (const { table, spell, pace } of TABLES) {
    for (const viewport of VIEWPORTS) {
      browserIt(
        `holds it on the stack before it resolves (${table}, ${viewport.name}, ${pace})`,
        async () => {
          const directory = await mkdtemp(join(tmpdir(), 'mtg-stack-hold-'));
          const chromeDirectory = await mkdtemp(join(tmpdir(), 'mtg-stack-hold-chrome-'));
          const file = join(directory, 'stack-hold.html');
          await writeFile(file, await builtPage(), 'utf8');
          const chrome = await launchChrome(chromeDirectory);
          let targetId = '';
          let sessionId: string | null = null;
          try {
            const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
            targetId = String(target['targetId']);
            const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
            sessionId = String(attached['sessionId']);
            await chrome.client.call('Page.enable', {}, sessionId);
            await chrome.client.call(
              'Emulation.setDeviceMetricsOverride',
              {
                width: viewport.width,
                height: viewport.height,
                deviceScaleFactor: viewport.mobile ? 3 : 1,
                mobile: viewport.mobile,
              },
              sessionId,
            );
            if (viewport.mobile) {
              await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
            }
            await chrome.client.call(
              'Page.addScriptToEvaluateOnNewDocument',
              { source: `localStorage.setItem('mtg.play.read-pace', ${JSON.stringify(pace)});` },
              sessionId,
            );
            const url = `${pathToFileURL(file).href}?table=${table}`;
            await chrome.client.call('Page.navigate', { url }, sessionId);
            const evaluated = await chrome.client.call(
              'Runtime.evaluate',
              {
                expression: `(async () => {
                  const acted = () => (window.mtgStackHold?.moves.length ?? 0) + (window.mtgStackHold?.continued ?? 0);
                  const visible = (element) => {
                    if (!(element instanceof HTMLElement)) return false;
                    const box = element.getBoundingClientRect();
                    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight
                      && box.right > 0 && box.left < innerWidth;
                  };
                  const deadline = Date.now() + 8000;
                  let row = null;
                  while (Date.now() < deadline && row === null) {
                    if (acted() > 0) break;
                    row = Array.from(document.querySelectorAll('.mtg-stack__entry'))
                      .find((each) => (each.textContent ?? '').includes(${JSON.stringify(spell)})) ?? null;
                    if (row === null) await new Promise((resolve) => requestAnimationFrame(resolve));
                  }
                  if (row === null) {
                    return { rowVisible: false, actedBeforeHold: acted(), actedAfterMs: -1 };
                  }
                  const shownAt = performance.now();
                  row.scrollIntoView({ block: 'nearest' });
                  const reading = {
                    rowVisible: visible(row),
                    continueVisible: visible(document.querySelector('.mtg-priority .mtg-play__pass')),
                    blockingPanel: document.querySelector('.mtg-ask-flyout, [role="dialog"], .mtg-prompt') !== null,
                    sentence: document.querySelector('.mtg-beat [role="status"]')?.textContent ?? '',
                  };
                  if (${JSON.stringify(pace)} === 'hold') {
                    document.querySelector('.mtg-turnstops__head')?.click();
                    await new Promise((resolve) => requestAnimationFrame(resolve));
                    const control = document.querySelector('.mtg-turnstops select');
                    const readPace = control?.value ?? '';
                    const panel = document.querySelector('.mtg-turnstops__panel')?.getBoundingClientRect();
                    const box = control?.getBoundingClientRect();
                    const mainTop = document.querySelector('.mtg-shell__main')?.getBoundingClientRect().top ?? 0;
                    const settingsContained = panel !== undefined && panel.top >= Math.max(0, mainTop) && panel.bottom <= innerHeight;
                    const controlReachable = box !== undefined && panel !== undefined
                      && box.top >= panel.top && box.bottom <= panel.bottom
                      && box.height >= ${viewport.mobile ? 44 : 24}
                      && control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
                    document.querySelector('.mtg-turnstops__close')?.click();
                    await new Promise((resolve) => setTimeout(resolve, 2000));
                    const actedBeforeHold = acted();
                    document.querySelector('.mtg-priority .mtg-play__pass')?.click();
                    await new Promise((resolve) => requestAnimationFrame(resolve));
                    return { ...reading, readPace, settingsContained, controlReachable, actedBeforeHold, actedAfterMs: acted() > 0 ? performance.now() - shownAt : -1 };
                  }
                  await new Promise((resolve) => setTimeout(resolve, 400));
                  const actedBeforeHold = acted();
                  while (acted() === 0 && performance.now() - shownAt < 6000) {
                    await new Promise((resolve) => setTimeout(resolve, 20));
                  }
                  return { ...reading, actedBeforeHold, actedAfterMs: acted() > 0 ? performance.now() - shownAt : -1 };
                })()`,
                awaitPromise: true,
                returnByValue: true,
              },
              sessionId,
              20_000,
            );
            expect(evaluated['exceptionDetails']).toBeUndefined();
            const held = (evaluated['result'] as { readonly value: Held }).value;
            expect(held.actedBeforeHold, 'the table passed on before the spell was shown').toBe(0);
            expect(held.rowVisible, `${spell} is on screen on the stack`).toBe(true);
            expect(held.blockingPanel).toBe(false);
            expect(held.continueVisible).toBe(true);
            expect(held.sentence).toContain(spell);
            if (pace === 'hold') {
              expect(held.readPace).toBe('hold');
              expect(held.settingsContained, 'settings stay inside the viewport').toBe(true);
              expect(held.controlReachable, 'the read-time control is not clipped or covered').toBe(true);
            }
            expect(held.actedAfterMs, 'the hold ends automatically or on Continue').toBeGreaterThan(1000);
          } finally {
            if (targetId.length > 0) await cleanupTarget(chrome.client, targetId, sessionId);
            await shutdownChrome(chrome);
            await rm(directory, { recursive: true, force: true });
            await rm(chromeDirectory, { recursive: true, force: true });
          }
        },
        120_000,
      );
    }
  }
});
