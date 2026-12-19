// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./card-popover-entry.ts', import.meta.url));
const SETTLE = `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`;

interface PopoverReading {
  readonly viewport: readonly [number, number];
  readonly popover: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  };
  readonly buttons: readonly {
    readonly text: string;
    readonly left: number;
    readonly right: number;
    readonly width: number;
    readonly height: number;
    readonly scrollWidth: number;
    readonly clientWidth: number;
    readonly hit: boolean;
  }[];
}

const MEASURE_POPOVER = `(() => {
  const pop = document.querySelector('.mtg-card-popover');
  if (!pop) return null;
  const r = pop.getBoundingClientRect();
  const buttons = [...pop.querySelectorAll('button')].map((btn) => {
    const b = btn.getBoundingClientRect();
    const hitNode = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return {
      text: (btn.textContent ?? '').trim(),
      left: b.left,
      right: b.right,
      width: b.width,
      height: b.height,
      scrollWidth: btn.scrollWidth,
      clientWidth: btn.clientWidth,
      hit: hitNode === btn || btn.contains(hitNode),
    };
  });
  return {
    viewport: [window.innerWidth, window.innerHeight],
    popover: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    buttons,
  };
})()`;

describe('landscape phone card popovers fit labels cleanly and clear safe-area insets', () => {
  browserIt(
    'keeps Mulligan and card-action popovers unclipped and outside the Dynamic Island at 852x393',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-card-popover-'));
      const file = join(directory, 'index.html');
      await writeFile(
        file,
        (await livePage(ENTRY, 'Card popover')).replace(
          'initial-scale=1',
          'initial-scale=1, viewport-fit=cover',
        ),
      );
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
        const targetId = String(target['targetId']);
        const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
        const session = String(attached['sessionId']);
        const evaluate = async (expression: string): Promise<unknown> => {
          const result = await chrome.client.call(
            'Runtime.evaluate',
            { expression, returnByValue: true, awaitPromise: true },
            session,
            15_000,
          );
          expect(result['exceptionDetails']).toBeUndefined();
          return (result['result'] as { readonly value: unknown }).value;
        };

        await chrome.client.call('Page.enable', {}, session);
        await chrome.client.call(
          'Page.addScriptToEvaluateOnNewDocument',
          {
            source:
              "localStorage.setItem('mtg.play.ask-column','shut');localStorage.setItem('mtg.play.side-panel','shut');localStorage.setItem('mtg.play.hand','open');",
          },
          session,
        );
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width: 852, height: 393, mobile: true, deviceScaleFactor: 1 },
          session,
        );
        await chrome.client.call(
          'Emulation.setEmulatedMedia',
          {
            features: [
              { name: 'pointer', value: 'coarse' },
              { name: 'prefers-reduced-motion', value: 'reduce' },
            ],
          },
          session,
        );
        await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, session);

        const setInsets = async (insets: {
          readonly top: number;
          readonly right: number;
          readonly bottom: number;
          readonly left: number;
        }): Promise<void> => {
          await chrome.client.call(
            'Emulation.setSafeAreaInsetsOverride',
            {
              insets: {
                ...insets,
                topMax: insets.top,
                rightMax: insets.right,
                bottomMax: insets.bottom,
                leftMax: insets.left,
              },
            },
            session,
          );
        };

        // 1. Mulligan bottom-card popover: Confirm, Inspect, Cancel, Mulligan all unclipped and >=44px tall.
        await setInsets({ top: 0, right: 59, bottom: 21, left: 59 });
        await chrome.client.call(
          'Page.navigate',
          { url: `${pathToFileURL(file).href}?mode=mulligan` },
          session,
        );
        await evaluate(
          `new Promise((resolve, reject) => {
            const end = Date.now() + 10000;
            function check() {
              const card = document.querySelector('[data-slot="hand"] button.mtg-card');
              if (card) { card.click(); return requestAnimationFrame(() => requestAnimationFrame(resolve)); }
              if (Date.now() > end) return reject(Error('hand card did not mount'));
              requestAnimationFrame(check);
            }
            check();
          })`,
        );
        await evaluate(SETTLE);
        const mulligan = (await evaluate(MEASURE_POPOVER)) as PopoverReading;
        expect(mulligan).not.toBeNull();
        expect(mulligan.buttons.map((b) => b.text)).toEqual(['Confirm', 'Inspect', 'Cancel', 'Mulligan']);
        for (const btn of mulligan.buttons) {
          expect(btn.scrollWidth, `${btn.text} clipped`).toBeLessThanOrEqual(btn.clientWidth + 0.5);
          expect(btn.left, `${btn.text} left inside popover`).toBeGreaterThanOrEqual(mulligan.popover.left);
          expect(btn.right, `${btn.text} right inside popover`).toBeLessThanOrEqual(
            mulligan.popover.right + 0.5,
          );
          expect(btn.height, `${btn.text} touch height`).toBeGreaterThanOrEqual(44);
          expect(btn.width, `${btn.text} touch width`).toBeGreaterThanOrEqual(44);
          expect(btn.hit, `${btn.text} hit-testable`).toBe(true);
        }
        expect(mulligan.popover.left).toBeGreaterThanOrEqual(59);
        expect(mulligan.popover.right).toBeLessThanOrEqual(852 - 59);
        expect(mulligan.popover.bottom).toBeLessThanOrEqual(393 - 21);

        // 2. Right-edge card action popover (Evolving Wilds) under symmetric, asymmetric, and stale-rotation insets.
        for (const scenarioInsets of [
          { label: 'symmetric 59/59', top: 0, right: 59, bottom: 21, left: 59, cameraEdge: null },
          { label: 'right-only 59', top: 0, right: 59, bottom: 21, left: 0, cameraEdge: 'right' },
          {
            label: 'stale portrait top=59 rotated right',
            top: 59,
            right: 0,
            bottom: 21,
            left: 0,
            cameraEdge: 'right',
          },
        ] as const) {
          await setInsets(scenarioInsets);
          await chrome.client.call(
            'Page.navigate',
            { url: `${pathToFileURL(file).href}?mode=activate&edge=right` },
            session,
          );
          await evaluate(
            `new Promise((resolve, reject) => {
              const end = Date.now() + 10000;
              function check() {
                if (document.querySelector('.mtg-card-popover')) {
                  ${
                    scenarioInsets.cameraEdge === null
                      ? `document.documentElement.removeAttribute('data-camera-edge');`
                      : `document.documentElement.setAttribute('data-camera-edge', '${scenarioInsets.cameraEdge}');`
                  }
                  window.dispatchEvent(new Event('resize'));
                  return requestAnimationFrame(() => requestAnimationFrame(resolve));
                }
                if (Date.now() > end) return reject(Error('popover did not mount'));
                requestAnimationFrame(check);
              }
              check();
            })`,
          );
          await evaluate(SETTLE);
          const reading = (await evaluate(MEASURE_POPOVER)) as PopoverReading;
          expect(reading, scenarioInsets.label).not.toBeNull();
          expect(
            reading.popover.right,
            `${scenarioInsets.label}: clears right Dynamic Island`,
          ).toBeLessThanOrEqual(852 - 59 - 7.5);
          expect(
            reading.popover.bottom,
            `${scenarioInsets.label}: clears home indicator`,
          ).toBeLessThanOrEqual(393 - 21 - 7.5);
          for (const btn of reading.buttons) {
            expect(btn.scrollWidth, `${scenarioInsets.label} ${btn.text} clipped`).toBeLessThanOrEqual(
              btn.clientWidth + 0.5,
            );
            expect(btn.hit, `${scenarioInsets.label} ${btn.text} hit-testable`).toBe(true);
          }
        }

        // 3. Inline cast popover (Cast, Inspect, Cancel, Back) on left edge clears left safe-area inset and never clips.
        await setInsets({ top: 0, right: 0, bottom: 21, left: 59 });
        await chrome.client.call(
          'Page.navigate',
          { url: `${pathToFileURL(file).href}?mode=cast&edge=left` },
          session,
        );
        await evaluate(
          `new Promise((resolve, reject) => {
            const end = Date.now() + 10000;
            function check() {
              if (document.querySelector('.mtg-card-popover .mtg-inline-cast')) {
                return requestAnimationFrame(() => requestAnimationFrame(resolve));
              }
              if (Date.now() > end) return reject(Error('inline cast popover did not mount'));
              requestAnimationFrame(check);
            }
            check();
          })`,
        );
        await evaluate(SETTLE);
        const castReading = (await evaluate(MEASURE_POPOVER)) as PopoverReading;
        expect(castReading).not.toBeNull();
        expect(castReading.popover.left).toBeGreaterThanOrEqual(59 + 7.5);
        for (const btn of castReading.buttons) {
          expect(btn.scrollWidth, `inline cast ${btn.text} clipped`).toBeLessThanOrEqual(
            btn.clientWidth + 0.5,
          );
          expect(btn.height, `inline cast ${btn.text} touch height`).toBeGreaterThanOrEqual(44);
          expect(btn.width, `inline cast ${btn.text} touch width`).toBeGreaterThanOrEqual(44);
          expect(btn.hit, `inline cast ${btn.text} hit-testable`).toBe(true);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
