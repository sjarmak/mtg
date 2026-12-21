// @vitest-environment node
/**
 * Real-browser verification for:
 *  - #536: Customize > Decks -> Import deck opens a visible paste/import UI on
 *    an empty library (desktop + phone/tablet touch) and imports a pasted list.
 *  - #518: NativeConstructedEditor card-count inputs do not clip two-digit
 *    counts (like 60) at desktop 1440x900 or phone/tablet viewports.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect } from 'vitest';
import { BASIC_LANDS, parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import { Shell } from '../../src/app/Shell';
import { selectable } from '../../src/routes/deck/build';
import { NativeConstructedEditor } from '../../src/routes/printed/NativeConstructedEditor';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, cleanupTarget, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-import-deck-entry.ts');

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);

const VIEWPORTS = [
  { width: 1440, height: 900, mobile: false, pointer: 'fine' as const },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' as const },
  { width: 844, height: 390, mobile: true, pointer: 'coarse' as const },
  { width: 834, height: 1194, mobile: true, pointer: 'coarse' as const },
  { width: 1194, height: 834, mobile: true, pointer: 'coarse' as const },
] as const;

function sampleNames(): readonly [string, string] {
  const raw: unknown = JSON.parse(readFileSync(SET_FIXTURE, 'utf8'));
  const cards = (raw as { readonly cards: readonly unknown[] }).cards.map((card) => parseCard(card));
  const picks = selectable(cards);
  const first = picks[0];
  const second = picks[1];
  if (first === undefined || second === undefined) throw new Error('fixture needs two selectable cards');
  return [first.name, second.name];
}

function editorPage(): string {
  const cards: Card[] = [
    { ...BASIC_LANDS[0]!, id: 'm11-230', set: { code: 'M11', collectorNumber: 230 } },
    { ...BASIC_LANDS[1]!, id: 'm11-234', set: { code: 'M11', collectorNumber: 234 } },
    { ...BASIC_LANDS[2]!, id: 'm11-238', set: { code: 'M11', collectorNumber: 238 } },
  ];
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      sub: 'constructed',
      onSelectMode: () => undefined,
      title: 'MTG Lab',
      children: h(NativeConstructedEditor, {
        cards: new Map(cards.map((card) => [card.id, card])),
        formatId: 'm11',
        initial: {
          schemaVersion: 1,
          formatId: 'm11',
          name: 'Alpha',
          slots: [
            { cardId: 'm11-230', count: 60 },
            { cardId: 'm11-234', count: 4 },
            { cardId: 'm11-238', count: 100 },
          ],
        },
        onSave: () => null,
        onCancel: () => undefined,
      }),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Editor</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

const MEASURE_EDITOR = `(() => {
  const inputs = [...document.querySelectorAll('ol[aria-label="Deck list"] input[type="number"]')];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const rows = inputs.map((el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const borderL = parseFloat(style.borderLeftWidth) || 0;
    const borderR = parseFloat(style.borderRightWidth) || 0;
    const innerWidth = rect.width - padL - padR - borderL - borderR;
    let textWidth = 0;
    if (ctx !== null) {
      ctx.font = style.font;
      textWidth = ctx.measureText(el.value).width;
    }
    return {
      value: el.value,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
      innerWidth: Math.round(innerWidth * 100) / 100,
      textWidth: Math.round(textWidth * 100) / 100,
      paddingRight: Math.round(padR * 100) / 100,
      backgroundImage: style.backgroundImage,
      overflowX: el.scrollWidth - el.clientWidth,
      inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 0.5,
    };
  });
  return {
    rows,
    pageOverflowX: Math.round((document.documentElement.scrollWidth - document.documentElement.clientWidth) * 100) / 100,
  };
})()`;

interface EditorReading {
  readonly rows: readonly {
    readonly value: string;
    readonly width: number;
    readonly height: number;
    readonly innerWidth: number;
    readonly textWidth: number;
    readonly paddingRight: number;
    readonly backgroundImage: string;
    readonly overflowX: number;
    readonly inViewport: boolean;
  }[];
  readonly pageOverflowX: number;
}

describe('saved-deck editor card counts (#518)', () => {
  browserIt(
    'keeps two- and three-digit card counts unclipped at 1440x900 and phone/tablet viewports',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-editor-counts-'));
      const profile = await mkdtemp(join(tmpdir(), 'mtg-editor-counts-chrome-'));
      const chrome = await launchChrome(profile);
      const file = join(directory, 'editor.html');
      await writeFile(file, editorPage(), 'utf8');
      try {
        for (const vp of VIEWPORTS) {
          const seen = (await measurePage(
            chrome.client,
            file,
            vp.width,
            vp.height,
            MEASURE_EDITOR,
            `${String(vp.width)}x${String(vp.height)}`,
            'ol[aria-label="Deck list"] input[type="number"]',
            true,
            { mobile: vp.mobile, pointer: vp.pointer },
          )) as unknown as EditorReading;

          expect(seen.rows).toHaveLength(3);
          expect(seen.pageOverflowX).toBeLessThanOrEqual(1);
          for (const row of seen.rows) {
            expect(row.backgroundImage, `${vp.width}x${vp.height} count ${row.value}`).toBe('none');
            expect(row.paddingRight, `${vp.width}x${vp.height} count ${row.value}`).toBeLessThanOrEqual(16);
            expect(row.overflowX, `${vp.width}x${vp.height} count ${row.value}`).toBeLessThanOrEqual(0);
            expect(row.inViewport, `${vp.width}x${vp.height} count ${row.value}`).toBe(true);
            // Leave comfortable room for desktop number spin-buttons (~18px) plus the digits.
            expect(
              row.innerWidth,
              `${vp.width}x${vp.height} count ${row.value} innerWidth=${row.innerWidth} textWidth=${row.textWidth}`,
            ).toBeGreaterThanOrEqual(row.textWidth + 24);
            if (vp.pointer === 'coarse') {
              expect(row.height, `${vp.width}x${vp.height} touch target`).toBeGreaterThanOrEqual(44);
            }
          }
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(profile, { recursive: true, force: true });
      }
    },
    120_000,
  );
});

describe('Customize > Decks Import deck flow (#536)', () => {
  browserIt(
    'opens a visible paste/import UI on an empty library and imports a pasted list across desktop and touch viewports',
    async () => {
      const [first, second] = sampleNames();
      const directory = await mkdtemp(join(tmpdir(), 'mtg-import-deck-'));
      const profile = await mkdtemp(join(tmpdir(), 'mtg-import-deck-chrome-'));
      const chrome = await launchChrome(profile);
      const html = await livePage(ENTRY, 'Import deck live test');
      const file = join(directory, 'import-deck.html');
      await writeFile(file, html, 'utf8');
      const targetId = String(
        (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
      );
      const sessionId = String(
        (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
      );
      await chrome.client.call('Page.enable', {}, sessionId);

      const evaluate = async (expression: string): Promise<unknown> => {
        const result = await chrome.client.call(
          'Runtime.evaluate',
          { expression, returnByValue: true, awaitPromise: true },
          sessionId,
          10_000,
        );
        if (result['exceptionDetails']) throw new Error(JSON.stringify(result['exceptionDetails']));
        return (result['result'] as { value: unknown }).value;
      };

      const decklist = `Deck\nName: Imported Burn\n4 ${first}\n2x ${second}\n20 Mountain\nSideboard\n2 Negate\n`;

      try {
        for (const vp of VIEWPORTS) {
          await chrome.client.call(
            'Emulation.setDeviceMetricsOverride',
            { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile },
            sessionId,
          );
          await chrome.client.call(
            'Emulation.setEmulatedMedia',
            {
              features: [
                { name: 'pointer', value: vp.pointer },
                { name: 'any-pointer', value: vp.pointer },
              ],
            },
            sessionId,
          );
          await chrome.client.call(
            'Emulation.setTouchEmulationEnabled',
            { enabled: vp.pointer === 'coarse' },
            sessionId,
          );
          await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
          await evaluate(`new Promise((resolve, reject) => {
            const deadline = Date.now() + 10000;
            const check = () => {
              const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Import deck');
              if (btn !== undefined) return resolve(true);
              if (Date.now() > deadline) return reject(new Error('Import deck button never appeared'));
              setTimeout(check, 25);
            };
            check();
          })`);

          // Click Import deck on the empty Decks library.
          await evaluate(`(() => {
            const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Import deck');
            btn.click();
          })()`);

          await evaluate(`new Promise((resolve, reject) => {
            const deadline = Date.now() + 5000;
            const check = () => {
              const box = document.querySelector('#mtg-deck-text');
              if (box !== null && box.getBoundingClientRect().height > 0) {
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
                return;
              }
              if (Date.now() > deadline) return reject(new Error('Import textarea never became visible at ${String(vp.width)}x${String(vp.height)}'));
              setTimeout(check, 25);
            };
            check();
          })`);

          const openReading = (await evaluate(`(() => {
            const box = document.querySelector('#mtg-deck-text');
            const rect = box.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 24));
            const load = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Load this list');
            return {
              value: box.value,
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 1 && rect.top >= 0,
              hitTextarea: hit === box || box.contains(hit),
              hasLoadButton: load !== undefined && load.getBoundingClientRect().height > 0,
              pageOverflowX: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
            };
          })()`)) as {
            readonly value: string;
            readonly width: number;
            readonly height: number;
            readonly inViewport: boolean;
            readonly hitTextarea: boolean;
            readonly hasLoadButton: boolean;
            readonly pageOverflowX: number;
          };

          expect(openReading.value, `${vp.width}x${vp.height} initial textarea value`).toBe('');
          expect(openReading.width, `${vp.width}x${vp.height} textarea width`).toBeGreaterThanOrEqual(200);
          expect(openReading.height, `${vp.width}x${vp.height} textarea height`).toBeGreaterThanOrEqual(80);
          expect(openReading.inViewport, `${vp.width}x${vp.height} textarea in viewport`).toBe(true);
          expect(openReading.hitTextarea, `${vp.width}x${vp.height} textarea hit-testable`).toBe(true);
          expect(openReading.hasLoadButton, `${vp.width}x${vp.height} Load button visible`).toBe(true);
          expect(
            openReading.pageOverflowX,
            `${vp.width}x${vp.height} horizontal overflow`,
          ).toBeLessThanOrEqual(1);

          // Paste the decklist and submit Load this list.
          const afterImport = (await evaluate(`(() => {
            const box = document.querySelector('#mtg-deck-text');
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
            setter.call(box, ${JSON.stringify(decklist)});
            box.dispatchEvent(new Event('input', { bubbles: true }));
            const load = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Load this list');
            load.click();
            return new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => {
                const status = document.querySelector('[role="status"]')?.textContent ?? '';
                const countBadge = document.querySelector('.mtg-builder-touch__count')?.textContent ?? '';
                const paneNote = [...document.querySelectorAll('.mtg-deck__pane-note')].map((el) => el.textContent ?? '').join(' | ');
                resolve({ status, countBadge, paneNote });
              }));
            });
          })()`)) as { readonly status: string; readonly countBadge: string; readonly paneNote: string };

          expect(afterImport.status, `${vp.width}x${vp.height} status`).toContain('Built “Imported Burn”');
          expect(afterImport.status, `${vp.width}x${vp.height} sideboard note`).toContain(
            'Skipped 2 cards from the sideboard',
          );
          // 4 + 2 spells + 20 Mountain = 26 cards (distinct from default 24/60 auto-lands).
          if (vp.pointer === 'coarse') {
            expect(afterImport.countBadge, `${vp.width}x${vp.height} touch badge`).toBe('26/60');
          } else {
            expect(afterImport.paneNote, `${vp.width}x${vp.height} desktop count`).toContain(
              '26 of 60 cards',
            );
          }
        }
      } finally {
        await cleanupTarget(chrome.client, targetId, sessionId);
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(profile, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
