// @vitest-environment node
/**
 * Browser verification for "Compare a swap" in the live RTR Sealed builder
 * (`./swap-compare-live-entry.ts`) across desktop, phone portrait, and phone
 * landscape viewports.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import type { CdpClient, EmulatedDevice } from '../support/chrome';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'swap-compare-live-entry.ts');

interface Viewport extends EmulatedDevice {
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 1280, height: 800 },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' },
  { width: 844, height: 390, mobile: true, pointer: 'coarse' },
];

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

async function open(client: CdpClient, page: string, directory: string, viewport: Viewport): Promise<Tab> {
  const file = join(directory, `swap-compare-${String(viewport.width)}x${String(viewport.height)}.html`);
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
  if (viewport.pointer !== undefined) {
    await client.call(
      'Emulation.setEmulatedMedia',
      {
        features: [
          { name: 'pointer', value: viewport.pointer },
          { name: 'any-pointer', value: viewport.pointer },
        ],
      },
      tab.sessionId,
    );
  }
  const navigation = await client.call('Page.navigate', { url: pathToFileURL(file).href }, tab.sessionId);
  if (navigation['errorText'] !== undefined) throw new Error(String(navigation['errorText']));
  return tab;
}

const DRIVE = `(async () => {
  const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
  const setSelect = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const deadline = Date.now() + 25000;
  while (document.querySelector('.mtg-swap__summary') === null) {
    if (Date.now() > deadline) throw new Error('swap compare button never mounted');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const switchBtn = document.querySelector('.mtg-builder__switch-btn');
  if (switchBtn !== null && getComputedStyle(switchBtn).display !== 'none') {
    switchBtn.click();
    await frames();
  }
  const round = (v) => Math.round(v * 100) / 100;
  const toggle = document.querySelector('.mtg-swap__summary');
  const closed = {
    expanded: toggle.getAttribute('aria-expanded'),
    height: round(document.querySelector('.mtg-swap').getBoundingClientRect().height),
    overflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    cardsInSwap: document.querySelectorAll('.mtg-swap__card-chip').length,
  };
  toggle.click();
  await frames();
  const outSelect = document.querySelector('select[aria-label="Swap out"]');
  const inSelect = document.querySelector('select[aria-label="Swap in"]');
  const basicOpt = [...outSelect.options].find((o) => o.value.startsWith('basic:'));
  const gateOpt = [...inSelect.options].find((o) => o.textContent.includes('(land, tapped)'));
  if (!basicOpt || !gateOpt) throw new Error('missing basic or tapped gate option');
  setSelect(outSelect, basicOpt.value);
  setSelect(inSelect, gateOpt.value);
  await frames();
  const opened = {
    summary: document.querySelector('.mtg-swap__summary-line')?.textContent ?? null,
    metrics: document.querySelectorAll('.mtg-swap__table tbody tr').length,
    overflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    seedButtons: document.querySelectorAll('.mtg-swap__seed-btn').length,
  };
  let inspected = null;
  if (opened.seedButtons > 0) {
    document.querySelector('.mtg-swap__seed-btn').click();
    await frames();
    inspected = {
      sides: document.querySelectorAll('.mtg-swap__side').length,
      chips: document.querySelectorAll('.mtg-swap__card-chip').length,
      turns: document.querySelectorAll('.mtg-swap__turn').length,
      overflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    };
    const sampleBtn = [...document.querySelectorAll('.mtg-swap button')].find((b) => b.textContent === 'Open in Sample hand');
    if (sampleBtn) {
      sampleBtn.click();
      await frames();
      inspected.sampleOpened = document.querySelector('.mtg-sample')?.getAttribute('data-open') === 'true';
      inspected.sampleSeed = document.querySelector('.mtg-sample__seed input')?.value ?? null;
      const closeSample = document.querySelector('.mtg-sample__close');
      if (closeSample) closeSample.click();
      await frames();
    }
  }
  const deckNoteBefore = document.querySelector('[data-pane="deck"] .mtg-deck__pane-note')?.textContent ?? '';
  const discardBtn = [...document.querySelectorAll('.mtg-swap button')].find((b) => b.textContent === 'Discard');
  discardBtn.click();
  await frames();
  const discarded = {
    outValue: outSelect.value,
    inValue: inSelect.value,
    deckNoteSame: (document.querySelector('[data-pane="deck"] .mtg-deck__pane-note')?.textContent ?? '') === deckNoteBefore,
  };
  setSelect(outSelect, basicOpt.value);
  setSelect(inSelect, gateOpt.value);
  await frames();
  const applyBtn = [...document.querySelectorAll('.mtg-swap button')].find((b) => b.textContent === 'Apply swap');
  applyBtn.click();
  await frames();
  const afterApplyClosed = toggle.getAttribute('aria-expanded');
  toggle.click();
  await frames();
  const outSelectAfter = document.querySelector('select[aria-label="Swap out"]');
  const applied = {
    closedAfterApply: afterApplyClosed,
    gateInOutOptions: [...outSelectAfter.options].some((o) => o.value === gateOpt.value),
    deckNoteAfter: document.querySelector('[data-pane="deck"] .mtg-deck__pane-note')?.textContent ?? '',
    overflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
  };
  return { closed, opened, inspected, discarded, applied };
})()`;

interface Drive {
  readonly closed: {
    readonly expanded: string | null;
    readonly height: number;
    readonly overflowX: number;
    readonly cardsInSwap: number;
  };
  readonly opened: {
    readonly summary: string | null;
    readonly metrics: number;
    readonly overflowX: number;
    readonly seedButtons: number;
  };
  readonly inspected: {
    readonly sides: number;
    readonly chips: number;
    readonly turns: number;
    readonly overflowX: number;
    readonly sampleOpened?: boolean;
    readonly sampleSeed?: string | null;
  } | null;
  readonly discarded: {
    readonly outValue: string;
    readonly inValue: string;
    readonly deckNoteSame: boolean;
  };
  readonly applied: {
    readonly closedAfterApply: string | null;
    readonly gateInOutOptions: boolean;
    readonly deckNoteAfter: string;
    readonly overflowX: number;
  };
}

describe('Compare a swap in the live RTR Sealed builder', () => {
  browserIt(
    'runs compare -> inspect seed -> sample hand -> discard -> apply without overflow on desktop and phones',
    async () => {
      const page = await livePage(ENTRY, 'Compare a swap');
      const directory = await mkdtemp(join(tmpdir(), 'mtg-swap-compare-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const viewport of VIEWPORTS) {
          const at = `${String(viewport.width)}x${String(viewport.height)}`;
          const tab = await open(chrome.client, page, directory, viewport);
          const seen = (await evaluate(tab, DRIVE)) as Drive;
          await cleanupTarget(tab.client, tab.targetId, tab.sessionId).catch(() => undefined);

          expect(seen.closed.expanded, at).toBe('false');
          expect(seen.closed.cardsInSwap, at).toBe(0);
          expect(seen.closed.height, `${at}: closed row too tall`).toBeLessThan(48);
          expect(seen.closed.overflowX, `${at}: closed overflow`).toBeLessThanOrEqual(0.5);

          expect(seen.opened.summary, at).toContain('N = 200 paired hands');
          expect(seen.opened.metrics, at).toBe(7);
          expect(seen.opened.overflowX, `${at}: opened overflow`).toBeLessThanOrEqual(0.5);

          if (seen.inspected !== null) {
            expect(seen.inspected.sides, at).toBe(2);
            expect(seen.inspected.chips, at).toBeGreaterThanOrEqual(14);
            expect(seen.inspected.turns, at).toBe(6);
            expect(seen.inspected.overflowX, `${at}: inspector overflow`).toBeLessThanOrEqual(0.5);
            expect(seen.inspected.sampleOpened, at).toBe(true);
            expect(seen.inspected.sampleSeed, at).toContain('/swap/');
          }

          expect(seen.discarded.outValue, at).toBe('');
          expect(seen.discarded.inValue, at).toBe('');
          expect(seen.discarded.deckNoteSame, at).toBe(true);

          expect(seen.applied.closedAfterApply, at).toBe('false');
          expect(seen.applied.gateInOutOptions, at).toBe(true);
          expect(seen.applied.deckNoteAfter, at).toContain('40 of 40 cards');
          expect(seen.applied.overflowX, `${at}: applied overflow`).toBeLessThanOrEqual(0.5);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
