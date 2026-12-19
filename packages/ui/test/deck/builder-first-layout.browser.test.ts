// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = fileURLToPath(new URL('./live-builder-first-layout-entry.ts', import.meta.url));
const EARLY_INTERACTION = `
window.firstLayout = new Promise(resolve => {
  const observer = new MutationObserver(() => {
    const button = document.querySelector('[aria-label="Cut a Plains"]');
    const strips = button?.closest('.mtg-strips');
    if (!strips) return;
    observer.disconnect();
    button.scrollIntoView({block:'center', inline:'nearest'});
    const first = button.getBoundingClientRect();
    const point = {x:first.x + first.width/2, y:first.y + first.height/2};
    const firstColumns = Number(strips.style.getPropertyValue('--strip-columns'));
    const firstWidth = strips.clientWidth;
    const count = () => document.querySelector('.mtg-manabar__count').textContent;
    const beforeCount = count();
    const settle = () => {
      if (strips.dataset.narrow !== 'true') return requestAnimationFrame(settle);
      requestAnimationFrame(() => {
      const last = button.getBoundingClientRect();
      const hit = document.elementFromPoint(point.x, point.y);
      resolve({firstColumns, firstWidth, firstY:first.y, lastY:last.y,
        ownsPoint:hit === button || button.contains(hit), point, beforeCount});
      });
    };
    requestAnimationFrame(settle);
  });
  observer.observe(document, {childList:true, subtree:true});
});`;

browserIt(
  'keeps the first land interaction reachable after initial container measurement',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-builder-first-layout-'));
    const profile = await mkdtemp(join(tmpdir(), 'mtg-builder-first-profile-'));
    const chrome = await launchChrome(profile);
    let targetId = '';
    let sessionId = '';
    const evaluate = async <T>(expression: string): Promise<T> => {
      const result = await chrome.client.call(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true },
        sessionId,
      );
      if (result['exceptionDetails']) throw new Error(JSON.stringify(result['exceptionDetails']));
      return (result['result'] as { value: T }).value;
    };
    try {
      const file = join(directory, 'first-layout.html');
      await writeFile(file, await livePage(ENTRY, 'First builder interaction'), 'utf8');
      targetId = String(
        (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
      );
      sessionId = String(
        (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
      );
      await chrome.client.call('Page.enable', {}, sessionId);
      await chrome.client.call('Runtime.enable', {}, sessionId);
      await chrome.client.call(
        'Emulation.setDeviceMetricsOverride',
        { width: 844, height: 390, deviceScaleFactor: 1, mobile: true },
        sessionId,
      );
      await chrome.client.call(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'pointer', value: 'coarse' }] },
        sessionId,
      );
      await chrome.client.call(
        'Page.addScriptToEvaluateOnNewDocument',
        { source: EARLY_INTERACTION },
        sessionId,
      );
      await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
      const seen = await evaluate<{
        firstColumns: number;
        firstWidth: number;
        firstY: number;
        lastY: number;
        ownsPoint: boolean;
        point: { x: number; y: number };
        beforeCount: string;
      }>(
        'new Promise(resolve => { const check = () => window.firstLayout ? window.firstLayout.then(resolve) : setTimeout(check, 10); check(); })',
      );
      expect(seen.firstWidth).toBeLessThan(500);
      expect(seen.firstColumns).toBe(2);
      expect(seen.lastY).toBeCloseTo(seen.firstY, 0);
      expect(seen.ownsPoint).toBe(true);
      await chrome.client.call(
        'Input.dispatchMouseEvent',
        { type: 'mousePressed', button: 'left', clickCount: 1, ...seen.point },
        sessionId,
      );
      await chrome.client.call(
        'Input.dispatchMouseEvent',
        { type: 'mouseReleased', button: 'left', clickCount: 1, ...seen.point },
        sessionId,
      );
      const count = await evaluate<string>(
        'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.querySelector(".mtg-manabar__count").textContent))))',
      );
      expect(Number(count)).toBe(Number(seen.beforeCount) - 1);
    } finally {
      if (targetId && sessionId) await cleanupTarget(chrome.client, targetId, sessionId);
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
      await rm(profile, { recursive: true, force: true });
    }
  },
  120_000,
);
