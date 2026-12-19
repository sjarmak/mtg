// @vitest-environment node
/**
 * Sealed Pool and Deck Expand/Restore hit-testing and interaction (#486).
 *
 * At 1024x768 with touch emulation, an unforced tap on Pool Expand previously
 * landed on the "Your deck" heading because the Expand button sat below the
 * scrollable pool filters in `.mtg-deck__pane-head`.
 *
 * Verifies at both 1024x768 (touch / pointer: coarse) and 1440x900 (mouse /
 * pointer: fine) that:
 * - Pool header and Pool Expand stay clear of Your deck;
 * - Both Pool Expand and Deck Expand own their hit surface (unforced hit-test);
 * - Both controls satisfy the 44px touch target floor on coarse pointers;
 * - Unforced taps/clicks expand AND restore BOTH Pool and Deck cleanly.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-sealed-expand-entry.ts');
const EPS = 0.5;

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelector('[data-pane="pool"] .mtg-deck__expand') !== null &&
        document.querySelector('[data-pane="deck"] .mtg-deck__expand') !== null) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('sealed builder never mounted')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface HitProbe {
  readonly label: string;
  readonly box: Box;
  readonly headBox: Box;
  readonly paneBox: Box;
  readonly inHead: boolean;
  readonly inViewport: boolean;
  readonly centerHitTag: string | null;
  readonly centerHitClass: string | null;
  readonly centerHitText: string | null;
  readonly ownsHitSurface: boolean;
}

interface Snapshot {
  readonly expanded: string | null;
  readonly poolVisible: boolean;
  readonly deckVisible: boolean;
  readonly poolHead: Box | null;
  readonly deckTitle: Box | null;
  readonly poolExpand: HitProbe | null;
  readonly deckExpand: HitProbe | null;
}

const READ_SNAPSHOT = `(() => {
  const round = (v) => Math.round(v * 100) / 100;
  const toBox = (el) => {
    if (!el || el.getClientRects().length === 0) return null;
    const r = el.getBoundingClientRect();
    return {
      left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom),
      width: round(r.width), height: round(r.height),
    };
  };
  const probeExpand = (paneKind) => {
    const pane = document.querySelector('[data-pane="' + paneKind + '"]');
    if (!pane || pane.getClientRects().length === 0) return null;
    const head = pane.querySelector('.mtg-deck__pane-head');
    const btn = pane.querySelector('.mtg-deck__expand');
    if (!head || !btn || btn.getClientRects().length === 0) return null;
    const r = btn.getBoundingClientRect();
    const hr = head.getBoundingClientRect();
    const pr = pane.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const centerHit = document.elementFromPoint(cx, cy);
    const owns = [0.25, 0.5, 0.75].every((fx) =>
      [0.25, 0.5, 0.75].every((fy) => {
        const top = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        return top === btn || btn.contains(top);
      }),
    );
    return {
      label: btn.textContent ?? '',
      box: toBox(btn),
      headBox: toBox(head),
      paneBox: toBox(pane),
      inHead: r.top >= hr.top - 0.5 && r.bottom <= hr.bottom + 0.5 && r.left >= hr.left - 0.5 && r.right <= hr.right + 0.5,
      inViewport: r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth,
      centerHitTag: centerHit?.tagName ?? null,
      centerHitClass: centerHit?.className ?? null,
      centerHitText: centerHit?.textContent?.trim().slice(0, 40) ?? null,
      ownsHitSurface: owns,
    };
  };
  const panes = document.querySelector('.mtg-builder__panes');
  const poolPane = document.querySelector('[data-pane="pool"]');
  const deckPane = document.querySelector('[data-pane="deck"]');
  return {
    expanded: panes?.getAttribute('data-expanded') ?? null,
    poolVisible: poolPane !== null && poolPane.getClientRects().length > 0,
    deckVisible: deckPane !== null && deckPane.getClientRects().length > 0,
    poolHead: toBox(poolPane?.querySelector('.mtg-deck__pane-head') ?? null),
    deckTitle: toBox(deckPane?.querySelector('.mtg-deck__pane-title') ?? null),
    poolExpand: probeExpand('pool'),
    deckExpand: probeExpand('deck'),
  };
})()`;

async function runScenario(
  width: number,
  height: number,
  touch: boolean,
): Promise<void> {
  const label = `${String(width)}x${String(height)} ${touch ? 'touch' : 'mouse'}`;
  const page = await livePage(ENTRY, 'Sealed expand');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-sealed-expand-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-sealed-expand-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'sealed-expand.html');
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
      throw new Error(`page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  const frame = (): Promise<unknown> =>
    evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const read = async (): Promise<Snapshot> => {
    await frame();
    return (await evaluate(READ_SNAPSHOT)) as Snapshot;
  };
  const press = async (box: Box): Promise<void> => {
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (touch) {
      await chrome.client.call(
        'Input.dispatchTouchEvent',
        { type: 'touchStart', touchPoints: [{ x, y }] },
        sessionId,
      );
      await chrome.client.call(
        'Input.dispatchTouchEvent',
        { type: 'touchEnd', touchPoints: [] },
        sessionId,
      );
    } else {
      await chrome.client.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
      await chrome.client.call(
        'Input.dispatchMouseEvent',
        { type: 'mousePressed', x, y, button: 'left', clickCount: 1 },
        sessionId,
      );
      await chrome.client.call(
        'Input.dispatchMouseEvent',
        { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 },
        sessionId,
      );
    }
    await frame();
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
      { width, height, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    if (touch) {
      await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
      await chrome.client.call(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'pointer', value: 'coarse' }] },
        sessionId,
      );
    } else {
      await chrome.client.call(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'pointer', value: 'fine' }] },
        sessionId,
      );
    }
    await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
    await evaluate(SETTLED);

    const initial = await read();

    expect(initial.expanded, `${label}: starts in split view`).toBe('split');
    expect(initial.poolVisible, `${label}: pool visible`).toBe(true);
    expect(initial.deckVisible, `${label}: deck visible`).toBe(true);
    if (!initial.poolHead || !initial.deckTitle || !initial.poolExpand || !initial.deckExpand) {
      throw new Error(`${label}: missing initial boxes`);
    }

    // Pool header and Pool Expand stay strictly above Your deck heading.
    expect(
      initial.poolHead.bottom,
      `${label}: pool header runs into Your deck (${String(initial.poolHead.bottom)} > ${String(initial.deckTitle.top)})`,
    ).toBeLessThanOrEqual(initial.deckTitle.top + EPS);
    expect(
      initial.poolExpand.box.bottom,
      `${label}: Pool Expand runs into Your deck (${String(initial.poolExpand.box.bottom)} > ${String(initial.deckTitle.top)})`,
    ).toBeLessThanOrEqual(initial.deckTitle.top + EPS);

    for (const [name, probe] of [
      ['pool expand', initial.poolExpand],
      ['deck expand', initial.deckExpand],
    ] as const) {
      expect(probe.inHead, `${label}: ${name} is outside its pane header scrollport`).toBe(true);
      expect(probe.inViewport, `${label}: ${name} is outside viewport`).toBe(true);
      expect(
        probe.ownsHitSurface,
        `${label}: ${name} hit-test missed (center hit <${String(probe.centerHitTag)} class="${String(probe.centerHitClass)}">"${String(probe.centerHitText)}")`,
      ).toBe(true);
      if (touch) {
        expect(probe.box.height, `${label}: ${name} touch height >= 44px`).toBeGreaterThanOrEqual(
          TOUCH_TARGET_PX,
        );
        expect(probe.box.width, `${label}: ${name} touch width >= 44px`).toBeGreaterThanOrEqual(
          TOUCH_TARGET_PX,
        );
      }
    }

    // 1. Expand Pool via unforced tap/click, then restore split view.
    await press(initial.poolExpand.box);
    const poolExpanded = await read();
    expect(poolExpanded.expanded, `${label}: Pool Expand did not expand pool`).toBe('pool');
    expect(poolExpanded.poolVisible, `${label}: pool stays visible when expanded`).toBe(true);
    expect(poolExpanded.deckVisible, `${label}: deck hidden when pool expanded`).toBe(false);
    expect(poolExpanded.poolExpand?.label, `${label}: expanded pool button restores split`).toBe(
      'Restore split view',
    );
    expect(poolExpanded.poolExpand?.ownsHitSurface, `${label}: Restore split view owns hit surface`).toBe(
      true,
    );
    if (!poolExpanded.poolExpand) throw new Error(`${label}: missing Restore button on expanded pool`);

    await press(poolExpanded.poolExpand.box);
    const restoredAfterPool = await read();
    expect(restoredAfterPool.expanded, `${label}: Restore split view from pool`).toBe('split');
    expect(restoredAfterPool.poolVisible && restoredAfterPool.deckVisible, `${label}: both panes back`).toBe(
      true,
    );

    // 2. Expand Deck via unforced tap/click, then restore split view.
    if (!restoredAfterPool.deckExpand) throw new Error(`${label}: missing Deck Expand after restore`);
    expect(
      restoredAfterPool.deckExpand.ownsHitSurface,
      `${label}: Deck Expand owns hit surface after pool restore`,
    ).toBe(true);
    await press(restoredAfterPool.deckExpand.box);
    const deckExpanded = await read();
    expect(deckExpanded.expanded, `${label}: Deck Expand did not expand deck`).toBe('deck');
    expect(deckExpanded.deckVisible, `${label}: deck stays visible when expanded`).toBe(true);
    expect(deckExpanded.poolVisible, `${label}: pool hidden when deck expanded`).toBe(false);
    expect(deckExpanded.deckExpand?.label, `${label}: expanded deck button restores split`).toBe(
      'Restore split view',
    );
    expect(deckExpanded.deckExpand?.ownsHitSurface, `${label}: Restore split view on deck owns hit surface`).toBe(
      true,
    );
    if (!deckExpanded.deckExpand) throw new Error(`${label}: missing Restore button on expanded deck`);

    await press(deckExpanded.deckExpand.box);
    const restoredAfterDeck = await read();
    expect(restoredAfterDeck.expanded, `${label}: Restore split view from deck`).toBe('split');
    expect(restoredAfterDeck.poolVisible && restoredAfterDeck.deckVisible, `${label}: both panes back`).toBe(
      true,
    );
  } finally {
    if (targetId !== '' && sessionId !== '') {
      await cleanupTarget(chrome.client, targetId, sessionId).catch(() => undefined);
    }
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });
  }
}

describe('Sealed Pool and Deck Expand/Restore (#486)', () => {
  browserIt(
    'keeps Pool and Deck Expand clear and working via unforced taps at 1024x768 touch',
    async () => {
      await runScenario(1024, 768, true);
    },
    120_000,
  );

  browserIt(
    'keeps Pool and Deck Expand clear and working via unforced clicks at 1440x900 mouse',
    async () => {
      await runScenario(1440, 900, false);
    },
    120_000,
  );
});
