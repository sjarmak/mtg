// @vitest-environment node
/**
 * Real headless Chrome verification for:
 *  - #538: Customize > Decks editor pool is scoped to the selected set (M11),
 *    never merging unrelated sets or art-less promotion pools (NPF), with zero
 *    `ART PENDING` faces when the selected set has art.
 *  - #537: Tapping New deck, Tools, Close tools, All decks, and Import deck in
 *    the Customize deck editor stays snappy even when a 6,779-card multi-set
 *    index (including 4,868 NPF cards) is staged.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-pool-scope-entry.ts');

interface Measurement {
  readonly poolCards: number;
  readonly artPending: number;
  readonly artReady: number;
  readonly lazyImages: number;
  readonly npfCards: number;
  readonly rtrCards: number;
  readonly fetchedUrls: readonly string[];
  readonly showing: string;
  readonly openMs: number;
  readonly toolsOpenMs: number;
  readonly toolsCloseMs: number;
  readonly allDecksMs: number;
  readonly importMs: number;
  readonly importTextareaVisible: boolean;
}

async function runScenario(query: string): Promise<Measurement> {
  const directory = await mkdtemp(join(tmpdir(), 'mtg-pool-scope-'));
  const profile = await mkdtemp(join(tmpdir(), 'mtg-pool-scope-chrome-'));
  const chrome = await launchChrome(profile);
  const html = await livePage(ENTRY, 'Customize pool scope');
  const file = join(directory, 'pool-scope.html');
  await writeFile(file, html, 'utf8');
  const targetId = String(
    (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
  );
  const sessionId = String(
    (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
  );
  await chrome.client.call('Page.enable', {}, sessionId);

  const evaluate = async <T>(expression: string): Promise<T> => {
    const result = await chrome.client.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
      30_000,
    );
    if (result['exceptionDetails']) throw new Error(JSON.stringify(result['exceptionDetails']));
    return (result['result'] as { value: T }).value;
  };

  try {
    await chrome.client.call(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 1, mobile: true },
      sessionId,
    );
    await chrome.client.call(
      'Emulation.setEmulatedMedia',
      {
        features: [
          { name: 'pointer', value: 'coarse' },
          { name: 'any-pointer', value: 'coarse' },
        ],
      },
      sessionId,
    );
    await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
    await chrome.client.call(
      'Page.navigate',
      { url: `${pathToFileURL(file).href}${query}#/customize/decks` },
      sessionId,
    );

    await evaluate(`new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const check = () => {
        const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'New deck');
        if (btn) return resolve(true);
        if (Date.now() > deadline) return reject(new Error('New deck button never appeared'));
        setTimeout(check, 25);
      };
      check();
    })`);

    const openMs = await evaluate<number>(`(async () => {
      const t0 = performance.now();
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'New deck');
      btn.click();
      await new Promise((resolve) => {
        const check = () => {
          if (document.querySelector('[data-builder="constructed"]')) {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
            return;
          }
          setTimeout(check, 10);
        };
        check();
      });
      return Math.round((performance.now() - t0) * 10) / 10;
    })()`);

    const stats = await evaluate<{
      readonly poolCards: number;
      readonly artPending: number;
      readonly artReady: number;
      readonly lazyImages: number;
      readonly npfCards: number;
      readonly rtrCards: number;
      readonly fetchedUrls: readonly string[];
      readonly showing: string;
    }>(`(() => {
      const pool = document.querySelector('[data-pane="pool"]');
      const cards = pool ? [...pool.querySelectorAll('.mtg-card')] : [];
      const pending = pool ? pool.querySelectorAll('[data-art-state="pending"]') : [];
      const ready = pool ? pool.querySelectorAll('[data-art-state="ready"]') : [];
      const lazyImages = pool ? pool.querySelectorAll('img[loading="lazy"]').length : 0;
      const npfCards = cards.filter((c) => c.querySelector('[data-set="NPF"]') !== null).length;
      const rtrCards = cards.filter((c) => c.querySelector('[data-set="RTR"]') !== null).length;
      const showing = [...document.querySelectorAll('.mtg-fact')]
        .find((el) => el.textContent?.includes('showing'))?.textContent ?? '';
      return {
        poolCards: cards.length,
        artPending: pending.length,
        artReady: ready.length,
        lazyImages,
        npfCards,
        rtrCards,
        fetchedUrls: [...(globalThis.__fetchedUrls ?? [])],
        showing,
      };
    })()`);

    const toolsOpenMs = await evaluate<number>(`(async () => {
      const t0 = performance.now();
      document.querySelector('.mtg-builder-tools-toggle').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.round((performance.now() - t0) * 10) / 10;
    })()`);

    const toolsCloseMs = await evaluate<number>(`(async () => {
      const t0 = performance.now();
      document.querySelector('.mtg-builder-tools-toggle').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.round((performance.now() - t0) * 10) / 10;
    })()`);

    const allDecksMs = await evaluate<number>(`(async () => {
      const t0 = performance.now();
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'All decks');
      btn.click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.round((performance.now() - t0) * 10) / 10;
    })()`);

    const importResult = await evaluate<{ readonly ms: number; readonly visible: boolean }>(`(async () => {
      const t0 = performance.now();
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Import deck');
      btn.click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = document.querySelector('#mtg-deck-text');
      const visible = box !== null && box.getBoundingClientRect().height > 0;
      return { ms: Math.round((performance.now() - t0) * 10) / 10, visible };
    })()`);

    return {
      ...stats,
      openMs,
      toolsOpenMs,
      toolsCloseMs,
      allDecksMs,
      importMs: importResult.ms,
      importTextareaVisible: importResult.visible,
    };
  } finally {
    await cleanupTarget(chrome.client, targetId, sessionId);
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
}

describe('Customize > Decks pool scope and tap latency (#538, #537)', () => {
  browserIt(
    'scopes the deck editor to the selected set with zero NPF/ART PENDING leakage and fast taps',
    async () => {
      const multi = await runScenario('');
      const single = await runScenario('?single=1');

      // #538: only M11's 249 cards appear, zero NPF or RTR leakage, zero ART PENDING.
      expect(multi.poolCards).toBe(249);
      expect(multi.npfCards).toBe(0);
      expect(multi.rtrCards).toBe(0);
      expect(multi.artPending).toBe(0);
      expect(multi.artReady).toBe(249);
      expect(multi.lazyImages).toBe(249);
      expect(multi.showing).toContain('249/249');
      expect(multi.fetchedUrls).not.toContain('sets/npf/set.json');
      expect(multi.fetchedUrls).not.toContain('sets/rtr/set.json');
      expect(multi.importTextareaVisible).toBe(true);

      // #537: taps stay well under budget (before fix: ~2822ms open, ~400ms Tools, ~1978ms Import).
      expect(multi.openMs).toBeLessThan(1500);
      expect(multi.toolsOpenMs).toBeLessThan(250);
      expect(multi.toolsCloseMs).toBeLessThan(250);
      expect(multi.allDecksMs).toBeLessThan(250);
      expect(multi.importMs).toBeLessThan(1500);

      // Single-set parity: multi-set index adds no pool overhead compared to a single staged set.
      expect(single.poolCards).toBe(249);
      expect(single.artPending).toBe(0);
      expect(single.toolsOpenMs).toBeLessThan(250);
      expect(single.toolsCloseMs).toBeLessThan(250);
    },
    120_000,
  );
});
