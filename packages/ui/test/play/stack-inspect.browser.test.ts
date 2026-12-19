// @vitest-environment node
/**
 * A mapped backend spell opens the ordinary card reader from the shared stack.
 * Reading face height before → after (CSS px, coarse pointer except desktop):
 * 1440x900: 377 → 377; 1194x834: 377 → 377; 834x1194: 377 → 377;
 * 852x393: 376 → 246 (246px available). With the real phase bar, the portrait
 * reader collapsed below the table: 393x852 full app, 2.8 → 521 (591px available).
 * The complete face must fit both the panel and the visible viewport.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-stack-inspect-entry.ts');

let pending: Promise<string> | null = null;
function builtPage(): Promise<string> {
  pending ??= livePage(ENTRY, 'Stack inspection');
  return pending;
}

describe('a mapped backend spell on the shared stack', () => {
  browserIt(
    'opens its exact printed face in the ordinary Info rail when its name is clicked',
    async () => {
      const page = await builtPage();
      const directory = await mkdtemp(join(tmpdir(), 'mtg-stack-inspect-'));
      const chromeDirectory = await mkdtemp(join(tmpdir(), 'mtg-stack-inspect-chrome-'));
      const file = join(directory, 'stack.html');
      await writeFile(file, page, 'utf8');
      const chrome = await launchChrome(chromeDirectory);
      let targetId = '';
      let sessionId: string | null = null;
      try {
        const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
        targetId = String(target['targetId']);
        const attached = await chrome.client.call('Target.attachToTarget', {
          targetId,
          flatten: true,
        });
        sessionId = String(attached['sessionId']);
        await chrome.client.call('Page.enable', {}, sessionId);
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
          sessionId,
        );
        await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
        const settled = await chrome.client.call(
          'Runtime.evaluate',
          {
            expression: `new Promise((resolve, reject) => {
              const deadline = Date.now() + 10000;
              const check = () => {
                const entry = document.querySelector('[data-permanent-key="foreign:stack:printed:10"]');
                if (entry !== null) { resolve(true); return; }
                if (Date.now() > deadline) { reject(new Error('the mapped stack spell never mounted')); return; }
                requestAnimationFrame(check);
              };
              check();
            })`,
            awaitPromise: true,
            returnByValue: true,
          },
          sessionId,
          12_000,
        );
        expect(settled['exceptionDetails']).toBeUndefined();

        // Reproduce the persisted state from the live report. The stack's
        // inspect button was present (and therefore showed a hand cursor), but
        // its destination was hidden inside the player's shut side panel. The
        // reload goes through CDP and waits for the new document, as the lab
        // reload tests do: a reload started from inside the page let the next
        // evaluate reach the old document, which Chrome then tore down
        // ("Inspected target navigated or closed") on a loaded machine. The
        // mark on the old document keeps the wait below from reading it.
        await chrome.client.call(
          'Runtime.evaluate',
          {
            expression: `window.localStorage.setItem('mtg.play.side-panel', 'shut');
              document.documentElement.setAttribute('data-before-reload', 'true')`,
          },
          sessionId,
        );
        const loaded = chrome.client.record('Page.domContentEventFired');
        try {
          await Promise.all([loaded.next(), chrome.client.call('Page.reload', {}, sessionId)]);
        } finally {
          loaded.stop();
        }
        const collapsed = await chrome.client.call(
          'Runtime.evaluate',
          {
            expression: `new Promise((resolve, reject) => {
              const deadline = Date.now() + 10000;
              const check = () => {
                const entry = document.querySelector('[data-permanent-key="foreign:stack:printed:10"]');
                const toggle = document.querySelector('[aria-label="Side panel"]');
                const reloaded = !document.documentElement.hasAttribute('data-before-reload');
                if (reloaded && entry !== null && toggle?.getAttribute('aria-expanded') === 'false') {
                  resolve(true);
                  return;
                }
                if (Date.now() > deadline) { reject(new Error('the persisted shut side panel never mounted')); return; }
                requestAnimationFrame(check);
              };
              check();
            })`,
            awaitPromise: true,
            returnByValue: true,
          },
          sessionId,
          12_000,
        );
        expect(collapsed['exceptionDetails']).toBeUndefined();

        const inspect = await chrome.client.call(
          'Runtime.evaluate',
          {
            expression: `(() => {
              const button = document.querySelector(
                '[data-permanent-key="foreign:stack:printed:10"] [data-inspect-card]',
              );
              if (!(button instanceof HTMLElement)) return false;
              button.click();
              return true;
            })()`,
            returnByValue: true,
          },
          sessionId,
        );
        expect((inspect['result'] as { readonly value: boolean }).value).toBe(true);

        const reading = await chrome.client.call(
          'Runtime.evaluate',
          {
            expression: `new Promise((resolve, reject) => {
              const deadline = Date.now() + 5000;
              const check = () => {
                const toggle = document.querySelector('[aria-label="Side panel"]');
                const info = document.querySelector('[role="group"][aria-label="Info"]');
                const face = info?.querySelector('.mtg-card[data-presentation="printed-card"]');
                if (toggle?.getAttribute('aria-expanded') === 'true' && face !== null && face !== undefined) {
                  resolve({
                    name: face.querySelector('.mtg-card__name')?.textContent ?? '',
                    rules: face.querySelector('.mtg-card__text')?.textContent ?? '',
                    art: face.querySelector('[data-region="art"] img')?.getAttribute('src') ?? '',
                  });
                  return;
                }
                if (Date.now() > deadline) { reject(new Error('the Info rail never opened the printed face')); return; }
                requestAnimationFrame(check);
              };
              check();
            })`,
            awaitPromise: true,
            returnByValue: true,
          },
          sessionId,
          7_000,
        );
        expect(reading['exceptionDetails']).toBeUndefined();
        expect((reading['result'] as { readonly value: unknown }).value).toMatchObject({
          name: 'Stack Sentinel',
          rules:
            'VigilanceWhenever this creature attacks, you may return another target artifact you control to its owner’s hand. If you do, draw a card, then discard a card.Other artifact creatures you control get +1/+1.',
        });
        expect((reading['result'] as { readonly value: { readonly art: string } }).value.art).toContain(
          'data:image/svg+xml',
        );
        for (const [width, height] of [
          [1440, 900],
          [1194, 834],
          [834, 1194],
          [852, 393],
          [393, 852],
        ] as const) {
          await chrome.client.call(
            'Emulation.setDeviceMetricsOverride',
            { width, height, deviceScaleFactor: 1, mobile: width !== 1440 },
            sessionId,
          );
          await chrome.client.call(
            'Emulation.setTouchEmulationEnabled',
            { enabled: width !== 1440 },
            sessionId,
          );
          await chrome.client.call(
            'Runtime.evaluate',
            {
              expression: `new Promise(resolve => requestAnimationFrame(() => {
              document.querySelector('[data-permanent-key="foreign:stack:printed:10"] [data-inspect-card]').click();
              requestAnimationFrame(() => {
                const toggle = document.querySelector('[aria-label="Side panel"]');
                if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
                requestAnimationFrame(() => requestAnimationFrame(resolve));
              });
            }))`,
              awaitPromise: true,
            },
            sessionId,
          );
          const fitted = await chrome.client.call(
            'Runtime.evaluate',
            {
              expression: `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
              const body = document.querySelector('[role="group"][aria-label="Info"]');
              const face = body.querySelector('.mtg-card');
              const r = face.getBoundingClientRect(), b = body.getBoundingClientRect();
              const stack = document.querySelector('.mtg-stack__thumb').getBoundingClientRect();
              const texts = [...document.querySelectorAll('.mtg-rail-info__face .mtg-card__text, .mtg-stack__thumb .mtg-card__text')];
              resolve({fits: r.width > 100 && r.height > 100 && r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1,
                scrolling: body.scrollHeight > body.clientHeight + 1,
                matched: Math.abs(r.height - stack.height) < 2,
                completeRules: texts.length === 2 && texts.every(text => text.scrollHeight <= text.clientHeight + 1),
                onScreen: r.top >= 0 && r.bottom <= innerHeight + 1});
            })))`,
              awaitPromise: true,
              returnByValue: true,
            },
            sessionId,
          );
          expect((fitted['result'] as { readonly value: unknown }).value, `${width}x${height}`).toMatchObject(
            { fits: true, scrolling: false, matched: true, completeRules: true, onScreen: true },
          );
          if (Math.min(width, height) > 400) continue;
          const point = await chrome.client.call(
            'Runtime.evaluate',
            {
              expression: `new Promise(resolve => {
                document.querySelector('[aria-label="Side panel"]').click();
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  const thumb = document.querySelector('.mtg-stack__thumb');
                  thumb.scrollIntoView({ block: 'nearest' });
                  const r = thumb.getBoundingClientRect();
                  const x = r.left + r.width / 2, y = r.top + r.height / 2;
                  resolve(thumb.contains(document.elementFromPoint(x, y)) ? {x, y} : null);
                }));
              })`,
              awaitPromise: true,
              returnByValue: true,
            },
            sessionId,
          );
          const touch = (point['result'] as { value: unknown }).value;
          expect(touch).not.toBeNull();
          await chrome.client.call(
            'Input.dispatchTouchEvent',
            { type: 'touchStart', touchPoints: [touch] },
            sessionId,
          );
          await new Promise((resolve) => setTimeout(resolve, 650));
          await chrome.client.call(
            'Input.dispatchTouchEvent',
            { type: 'touchEnd', touchPoints: [] },
            sessionId,
          );
          const reader = await chrome.client.call(
            'Runtime.evaluate',
            {
              expression: `[
                document.querySelector('.mtg-fullview')?.getAttribute('aria-label'),
                document.querySelector('[aria-label="Side panel"]')?.getAttribute('aria-expanded'),
              ]`,
              returnByValue: true,
            },
            sessionId,
          );
          expect((reader['result'] as { value: unknown }).value).toEqual([
            'Stack Sentinel, full card',
            'false',
          ]);
          await chrome.client.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' }, sessionId);
        }
      } finally {
        if (targetId.length > 0) await cleanupTarget(chrome.client, targetId, sessionId);
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(chromeDirectory, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
