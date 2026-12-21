// @vitest-environment node
/**
 * Mobile Draft planeswalker text and loyalty visibility (issue #488).
 *
 * Verifies that a three-ability planeswalker (Liliana Vess in DSL Draft and
 * Liliana of the Veil in printed Draft) displays every loyalty ability and its
 * full starting-loyalty numeral without clipping on mobile portrait (390x844)
 * and landscape (844x390), without changing neighboring card proportions.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CARD_TRIM_MM, LOYALTY_SHIELD_FLAT } from '@mtg/render-spec';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-planeswalker-draft-entry.ts');
const CARD_RATIO = CARD_TRIM_MM.height / CARD_TRIM_MM.width;
const EPS = 0.5;

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    const walker = document.querySelector('.mtg-thumbs--pack .mtg-card:has(.mtg-card__shield)');
    if (walker !== null) {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('planeswalker never mounted in draft pack')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 100) / 100;
  const box = (rect) => ({
    left: round(rect.left),
    top: round(rect.top),
    right: round(rect.right),
    bottom: round(rect.bottom),
    width: round(rect.width),
    height: round(rect.height),
  });
  const cards = [...document.querySelectorAll('.mtg-thumbs--pack .mtg-card')];
  const walker = cards.find((card) => card.querySelector('.mtg-card__shield') !== null);
  const neighbor = cards.find((card) => card !== walker);
  if (!walker || !neighbor) return null;
  const walkerRect = walker.getBoundingClientRect();
  const neighborRect = neighbor.getBoundingClientRect();
  const text = walker.querySelector('.mtg-card__text');
  const shield = walker.querySelector('.mtg-card__shield');
  if (!text || !shield) return null;
  const textRect = text.getBoundingClientRect();
  const shieldRect = shield.getBoundingClientRect();
  const shieldRange = document.createRange();
  shieldRange.selectNodeContents(shield);
  const shieldInk = shieldRange.getBoundingClientRect();
  const shieldStyle = getComputedStyle(shield);
  const textStyle = getComputedStyle(text);
  const lines = [...text.querySelectorAll('.mtg-card__line')].map((line) => {
    const lineRect = line.getBoundingClientRect();
    const textRange = document.createRange();
    const walkerNodes = [...line.childNodes].filter((node) => {
      if (node.nodeType === Node.ELEMENT_NODE && node.classList.contains('mtg-card__loyalty')) return false;
      return true;
    });
    const glyphRects = [];
    for (const node of walkerNodes) {
      textRange.selectNodeContents(node);
      for (const rect of textRange.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) glyphRects.push(box(rect));
      }
    }
    return {
      text: (line.textContent ?? '').trim(),
      rect: box(lineRect),
      glyphRects,
    };
  });
  return {
    name: walker.querySelector('.mtg-card__name')?.textContent ?? '',
    walker: box(walkerRect),
    neighbor: box(neighborRect),
    textBox: box(textRect),
    textClientHeight: text.clientHeight,
    textScrollHeight: text.scrollHeight,
    textOverflowY: text.scrollHeight - text.clientHeight,
    textMarginBottom: round(parseFloat(textStyle.marginBlockEnd)),
    textFontSize: round(parseFloat(textStyle.fontSize)),
    shield: box(shieldRect),
    shieldInk: box(shieldInk),
    shieldText: shield.textContent ?? '',
    shieldFontSize: round(parseFloat(shieldStyle.fontSize)),
    shieldLineHeight: shieldStyle.lineHeight,
    lines,
  };
})()`;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface LineReading {
  readonly text: string;
  readonly rect: Box;
  readonly glyphRects: readonly Box[];
}

interface Reading {
  readonly name: string;
  readonly walker: Box;
  readonly neighbor: Box;
  readonly textBox: Box;
  readonly textClientHeight: number;
  readonly textScrollHeight: number;
  readonly textOverflowY: number;
  readonly textMarginBottom: number;
  readonly textFontSize: number;
  readonly shield: Box;
  readonly shieldInk: Box;
  readonly shieldText: string;
  readonly shieldFontSize: number;
  readonly shieldLineHeight: string;
  readonly lines: readonly LineReading[];
}

function rectsOverlap(a: Box, b: Box): boolean {
  const horizontal = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return horizontal > EPS && vertical > EPS;
}

async function measureViewport(width: number, height: number, printed: boolean): Promise<Reading> {
  const page = await livePage(ENTRY, 'Mobile draft planeswalker');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-draft-pw-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-draft-pw-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'draft-pw.html');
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
  try {
    const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
    targetId = String(target['targetId']);
    const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await chrome.client.call('Page.enable', {}, sessionId);
    await chrome.client.call('Runtime.enable', {}, sessionId);
    await chrome.client.call(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 2, mobile: true },
      sessionId,
    );
    await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
    await chrome.client.call(
      'Emulation.setEmulatedMedia',
      { features: [{ name: 'pointer', value: 'coarse' }] },
      sessionId,
    );
    await chrome.client.call(
      'Page.navigate',
      { url: pathToFileURL(file).href + (printed ? '?printed' : '') },
      sessionId,
    );
    await evaluate(SETTLED);
    // Let ResizeObserver / rules-fit settle after initial layout
    await evaluate(
      'new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => resolve(true)), 120))',
    );
    const seen = (await evaluate(MEASURE)) as Reading | null;
    if (seen === null) throw new Error('no planeswalker reading captured');
    return seen;
  } finally {
    if (targetId !== '' && sessionId !== '') {
      await cleanupTarget(chrome.client, targetId, sessionId).catch(() => undefined);
    }
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });
  }
}

function assertPlaneswalkerClean(label: string, reading: Reading, expectedAbilities: number): void {
  const flatBottom = reading.shield.top + reading.shield.height * LOYALTY_SHIELD_FLAT;

  // Neighbor proportions and card shape stay identical.
  expect(
    Math.abs(reading.walker.width - reading.neighbor.width),
    `${label}: planeswalker width diverged from neighbor`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(reading.walker.height - reading.neighbor.height),
    `${label}: planeswalker height diverged from neighbor`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(reading.neighbor.height / reading.neighbor.width - CARD_RATIO),
    `${label}: neighbor escaped 63:88 trim`,
  ).toBeLessThanOrEqual(0.02);

  // Every ability fits inside the rules box and card trim without clipping.
  expect(reading.lines, `${label}: expected ${String(expectedAbilities)} abilities`).toHaveLength(
    expectedAbilities,
  );
  expect(
    reading.textOverflowY,
    `${label}: rules box overflowed by ${String(reading.textOverflowY)}px`,
  ).toBeLessThanOrEqual(EPS);
  for (const line of reading.lines) {
    expect(
      line.rect.bottom,
      `${label}: "${line.text}" clipped past text box bottom (${String(line.rect.bottom)} > ${String(reading.textBox.bottom)})`,
    ).toBeLessThanOrEqual(reading.textBox.bottom + EPS);
    expect(
      line.rect.bottom,
      `${label}: "${line.text}" clipped past card bottom (${String(line.rect.bottom)} > ${String(reading.walker.bottom)})`,
    ).toBeLessThanOrEqual(reading.walker.bottom + EPS);
    // No ability glyph overlaps the starting-loyalty shield.
    for (const glyph of line.glyphRects) {
      expect(
        rectsOverlap(glyph, reading.shield),
        `${label}: "${line.text}" glyph (${JSON.stringify(glyph)}) overlaps shield (${JSON.stringify(reading.shield)})`,
      ).toBe(false);
    }
  }

  // Starting loyalty shield and its numeral fit inside the shield and card trim.
  expect(
    reading.shield.bottom,
    `${label}: shield clipped past card bottom (${String(reading.shield.bottom)} > ${String(reading.walker.bottom)})`,
  ).toBeLessThanOrEqual(reading.walker.bottom + EPS);
  expect(
    reading.shieldInk.top,
    `${label}: loyalty numeral top clipped above shield (${String(reading.shieldInk.top)} < ${String(reading.shield.top)})`,
  ).toBeGreaterThanOrEqual(reading.shield.top - EPS);
  expect(
    reading.shieldInk.bottom,
    `${label}: loyalty numeral bottom clipped below shield (${String(reading.shieldInk.bottom)} > ${String(reading.shield.bottom)})`,
  ).toBeLessThanOrEqual(reading.shield.bottom + EPS);
  expect(
    reading.shieldInk.bottom,
    `${label}: loyalty numeral bottom encroaches into shield taper (${String(reading.shieldInk.bottom)} > flatBottom ${flatBottom.toFixed(2)})`,
  ).toBeLessThanOrEqual(flatBottom + 2);
  expect(
    reading.shieldInk.right,
    `${label}: loyalty numeral clipped past shield right edge`,
  ).toBeLessThanOrEqual(reading.shield.right + EPS);
}

describe('mobile Draft planeswalker text and loyalty visibility (#488)', () => {
  for (const [label, width, height] of [
    ['portrait 390x844', 390, 844],
    ['landscape 844x390', 844, 390],
  ] as const) {
    browserIt(
      `keeps Liliana Vess abilities and starting loyalty unclipped on ${label}`,
      async () => {
        const reading = await measureViewport(width, height, false);
        assertPlaneswalkerClean(`DSL ${label}`, reading, 3);
      },
      120_000,
    );

    browserIt(
      `keeps printed 3-ability planeswalker abilities and starting loyalty unclipped on ${label}`,
      async () => {
        const reading = await measureViewport(width, height, true);
        assertPlaneswalkerClean(`Printed ${label}`, reading, 3);
      },
      120_000,
    );
  }
});
