import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const entry = fileURLToPath(new URL('./combat-damage-assignment.browser-entry.ts', import.meta.url));
const measure = `(async () => {
  const toggle = document.querySelector('.mtg-ask__toggle[aria-expanded="true"]');
  if (matchMedia('(pointer: coarse)').matches && toggle) {
    toggle.click();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }
  const panel = document.querySelector('.mtg-damage-assignment');
  const surface = panel.closest('.mtg-panel');
  const shell = document.querySelector('.mtg-shell');
  const readRgba = (color) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  };
  const surfaceBg = getComputedStyle(surface).backgroundColor;
  const raisedToken = getComputedStyle(shell).getPropertyValue('--mtg-surface-raised').trim();
  const inputs = [...document.querySelectorAll('.mtg-damage-assignment__amount')];
  const confirm = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Confirm damage');
  const box = (node) => {
    const value = node.getBoundingClientRect();
    return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height };
  };
  const surfaceBox = box(surface);
  const hit = document.elementFromPoint(surfaceBox.left + surfaceBox.width / 2, surfaceBox.top + 8);
  return {
    serial: navigator.userAgent,
    viewport: [window.innerWidth, window.innerHeight],
    surfaceBg,
    surfaceRgba: readRgba(surfaceBg),
    raisedRgba: readRgba(raisedToken),
    surfaceOnTop: hit === surface || surface.contains(hit),
    inFlyout: surface.parentElement.classList.contains('mtg-ask-flyout'),
    surfaceBox,
    panel: box(panel),
    inputs: inputs.map(box),
    confirm: box(confirm),
    horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface Reading {
  readonly serial: string;
  readonly viewport: readonly number[];
  readonly surfaceBg: string;
  readonly surfaceRgba: readonly number[];
  readonly raisedRgba: readonly number[];
  readonly surfaceOnTop: boolean;
  readonly inFlyout: boolean;
  readonly surfaceBox: Box;
  readonly panel: Box;
  readonly inputs: readonly Box[];
  readonly confirm: Box;
  readonly horizontalOverflow: number;
}

browserIt(
  'keeps combat damage assignment opaque and usable in the column and flyout',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-combat-damage-'));
    const page = join(directory, 'damage.html');
    await writeFile(page, await livePage(entry, 'Combat damage assignment'), 'utf8');
    let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
    try {
      chrome = await launchChrome(join(directory, 'chrome'));
      for (const [name, width, height, pointer] of [
        ['desktop', 1440, 900, 'fine'],
        ['ipad-landscape', 1024, 768, 'coarse'],
        ['ipad-air', 1180, 820, 'coarse'],
        ['phone-landscape', 844, 390, 'coarse'],
        ['phone-portrait', 390, 844, 'coarse'],
      ] as const) {
        const reading = (await measurePage(
          chrome.client,
          page,
          width,
          height,
          measure,
          name,
          '.mtg-damage-assignment',
          true,
          { pointer, mobile: pointer === 'coarse' },
        )) as unknown as Reading;
        console.log(
          `${name}: ${reading.serial}; surface rgba(${reading.surfaceRgba.join(',')}) raised rgba(${reading.raisedRgba.join(',')}) inFlyout=${String(reading.inFlyout)}; panel ${reading.panel.right - reading.panel.left}x${reading.panel.bottom - reading.panel.top}; controls ${reading.inputs.map((input) => `${input.width}x${input.height}`).join(', ')}; confirm ${reading.confirm.width}x${reading.confirm.height}; overflow ${reading.horizontalOverflow}`,
        );
        expect(reading.viewport).toEqual([width, height]);
        expect(reading.inFlyout, name).toBe(pointer === 'coarse');
        expect(reading.surfaceRgba[3], `${name}: surface alpha`).toBe(255);
        expect(reading.surfaceRgba, `${name}: matches themed surface-raised`).toEqual(reading.raisedRgba);
        expect(reading.surfaceOnTop, `${name}: popup is on top`).toBe(true);
        expect(reading.horizontalOverflow).toBeLessThanOrEqual(0);
        expect(reading.surfaceBox.left).toBeGreaterThanOrEqual(0);
        expect(reading.surfaceBox.right).toBeLessThanOrEqual(width);
        expect(reading.surfaceBox.top).toBeGreaterThanOrEqual(0);
        expect(reading.surfaceBox.bottom).toBeLessThanOrEqual(height);
        expect(reading.panel.left).toBeGreaterThanOrEqual(0);
        expect(reading.panel.right).toBeLessThanOrEqual(width);
        expect(reading.inputs).toHaveLength(3);
        if (pointer === 'coarse') {
          expect(reading.inputs.every((input) => input.height >= 44 && input.width >= 44)).toBe(true);
          expect(reading.confirm.height).toBeGreaterThanOrEqual(44);
          expect(reading.confirm.width).toBeGreaterThanOrEqual(44);
        }
      }
    } finally {
      if (chrome !== null) await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
