// @vitest-environment node
/**
 * Real-Chrome multi-viewport UX parity rig for DSL mechanics:
 * - Split / Fuse / Aftermath / Room cards (dual halves + door & cast labels)
 * - Double-Faced Cards + Adventures (`FaceFlip` on `FullCardView` and `ZoneBrowser`)
 * - Alternative/additional costs + Phyrexian mana pips (`{W/P}`, `{B/P}`, `{C}`)
 * - Saga chapter pills, active/done states, and Lore counter badge
 * - Responsive overflow, clipping, typography, and coarse touch-target parity
 *   across Desktop, iPad (landscape & portrait), Phone (portrait & landscape),
 *   and Retroid Pocket 6 / Android handheld landscape (`960x540`, `1080x600`).
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import type { CdpClient } from '../support/chrome-driver';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./dsl-mechanic-ux-live-entry.ts', import.meta.url));

interface ViewportSpec {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
  readonly pointer: 'fine' | 'coarse';
  readonly phoneInspect: boolean;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { label: 'desktop', width: 1280, height: 800, mobile: false, pointer: 'fine', phoneInspect: false },
  {
    label: 'ipad-landscape',
    width: 1024,
    height: 768,
    mobile: false,
    pointer: 'coarse',
    phoneInspect: false,
  },
  { label: 'ipad-portrait', width: 820, height: 1180, mobile: false, pointer: 'coarse', phoneInspect: false },
  { label: 'mobile-portrait', width: 393, height: 852, mobile: true, pointer: 'coarse', phoneInspect: true },
  { label: 'mobile-landscape', width: 852, height: 393, mobile: true, pointer: 'coarse', phoneInspect: true },
  { label: 'retroid-960x540', width: 960, height: 540, mobile: false, pointer: 'coarse', phoneInspect: true },
  {
    label: 'handheld-1080x600',
    width: 1080,
    height: 600,
    mobile: false,
    pointer: 'coarse',
    phoneInspect: false,
  },
];

async function openLiveTab(
  client: CdpClient,
  url: string,
  viewport: ViewportSpec,
  waitSelector: string,
): Promise<{
  readonly targetId: string;
  readonly sessionId: string;
  readonly evaluate: <T>(expression: string) => Promise<T>;
}> {
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = String(attached['sessionId']);
  await client.call('Page.enable', {}, sessionId);
  await client.call('Runtime.enable', {}, sessionId);
  await client.call(
    'Emulation.setDeviceMetricsOverride',
    { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile },
    sessionId,
  );
  await client.call(
    'Emulation.setEmulatedMedia',
    {
      features: [
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'pointer', value: viewport.pointer },
        { name: 'any-pointer', value: viewport.pointer },
      ],
    },
    sessionId,
  );
  if (viewport.pointer === 'coarse') {
    await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
  }
  const evaluate = async <T>(expression: string): Promise<T> => {
    const answer = await client.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
    );
    if (answer['exceptionDetails'] !== undefined) {
      throw new Error(`${viewport.label} evaluation threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: T } | undefined)?.value as T;
  };
  await client.call(
    'Page.addScriptToEvaluateOnNewDocument',
    {
      source:
        'window.__uxErr = []; window.addEventListener("error", (e) => window.__uxErr.push(String(e.message || e.error)));',
    },
    sessionId,
  );
  await client.call('Page.navigate', { url }, sessionId);
  await evaluate(
    `new Promise((resolve, reject) => {
      const deadline = Date.now() + 2500;
      const tick = () => {
        if (document.querySelector(${JSON.stringify(waitSelector)})) {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
          return;
        }
        if (Date.now() > deadline) {
          reject(new Error('timeout waiting for ' + ${JSON.stringify(waitSelector)} + '; err=' + JSON.stringify(window.__uxErr || []) + '; root=' + (document.getElementById('root')?.innerHTML.slice(0, 300) ?? 'missing')));
          return;
        }
        setTimeout(tick, 20);
      };
      tick();
    })`,
  );
  return { targetId, sessionId, evaluate };
}

interface TableReport {
  readonly docOverflowX: number;
  readonly sagaLoreText: string | null;
  readonly sagaActiveStep: string | null;
  readonly sagaDoneStep: string | null;
  readonly compactPips: readonly (string | null)[];
  readonly splitHalvesCount: number;
  readonly buttonViolations: readonly string[];
  readonly graveyardDialogRect: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly open: boolean;
  } | null;
  readonly graveyardDialogOutside: boolean;
  readonly graveyardFlipBefore: string | null;
  readonly graveyardFlipAfter: string | null;
}

interface FullViewReport {
  readonly cards: readonly {
    readonly name: string | null;
    readonly width: number;
    readonly font: number;
    readonly textOverflow: number;
    readonly insetOverflow: number;
    readonly nameOverflow: number;
    readonly faceOverflow: number;
    readonly outside: boolean;
  }[];
  readonly flipControlsCount: number;
  readonly minFlipHeight: number;
  readonly minCloseHeight: number;
  readonly flipAfterLabel: string | null;
  readonly flippedCardGroupName: string | null;
}

describe('DSL Mechanic UI Parity in Chromium across viewports', () => {
  browserIt(
    'keeps table mechanics, FaceFlip, ZoneBrowser, Saga tracks, Phyrexian pips, and touch targets clean across all device viewports',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-dsl-ux-browser-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const htmlFile = join(directory, 'dsl-mechanic-ux.html');
        await writeFile(htmlFile, await livePage(ENTRY, 'DSL Mechanic UI Parity'));
        const baseUrl = pathToFileURL(htmlFile).href;

        for (const viewport of VIEWPORTS) {
          // 1. Live PlayView table + interactive ZoneBrowser FaceFlip
          const tableTab = await openLiveTab(chrome.client, `${baseUrl}?view=table`, viewport, '.mtg-board');
          try {
            const report = await tableTab.evaluate<TableReport>(`(async () => {
              const sagaCard = [...document.querySelectorAll('.mtg-card')].find(
                (el) => (el.getAttribute('aria-label') || '').includes('Ballad of the Tide')
              );
              const sagaTrack = sagaCard?.querySelector('.mtg-card__saga-track');
              const activeStep = sagaTrack?.querySelector('.mtg-card__saga-step[data-chapter-state="active"]')?.textContent ?? null;
              const doneStep = sagaTrack?.querySelector('.mtg-card__saga-step[data-chapter-state="done"]')?.textContent ?? null;
              const sagaLoreMark = [...document.querySelectorAll('.mtg-mark')].find(
                (el) => (el.textContent || '').includes('Lore II/III')
              )?.textContent ?? null;
              const compactPips = [...document.querySelectorAll('.mtg-pip[data-pip-compact="true"]')].map(
                (el) => el.textContent
              );
              const splitHalvesCount = document.querySelectorAll('.mtg-card__halves').length;

              const buttonViolations = [];
              const coarse = ${JSON.stringify(viewport.pointer)} === 'coarse';
              for (const btn of document.querySelectorAll('button')) {
                const r = btn.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                const label = (btn.getAttribute('aria-label') || btn.textContent || '').trim();
                if (btn.scrollWidth - btn.clientWidth > 2) {
                  buttonViolations.push('text clipped on ' + label + ' (' + btn.scrollWidth + '>' + btn.clientWidth + ')');
                }
                if (coarse && btn.classList.contains('mtg-choice') && r.height < 36) {
                  buttonViolations.push('coarse choice too short (' + r.height.toFixed(1) + 'px): ' + label);
                }
                if (coarse && btn.classList.contains('mtg-browser__head') && (r.height < 24 || r.width < 44)) {
                  buttonViolations.push('coarse browser head below WCAG (' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + '): ' + label);
                }
              }

              // Open graveyard ZoneBrowser and test FaceFlip on Aftermath card
              const gyBtn = [...document.querySelectorAll('button.mtg-browser__head')].find(
                (el) => /graveyard/i.test(el.getAttribute('aria-label') || '')
              );
              gyBtn?.click();
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const dialog = document.querySelector('.mtg-zone-dialog');
              // On narrow screens (<44rem) preview pane is hidden until a card is clicked to inspect
              if (dialog && getComputedStyle(dialog.querySelector('.mtg-zone-dialog__preview')).display === 'none') {
                dialog.querySelector('.mtg-browser__card')?.click();
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              }
              const dRect = dialog?.getBoundingClientRect();
              const graveyardDialogRect = dRect ? { left: dRect.left, top: dRect.top, right: dRect.right, bottom: dRect.bottom, open: Boolean(dialog?.hasAttribute('open')) } : null;
              const graveyardDialogOutside = !dRect || dRect.width === 0 || dRect.left < -1 || dRect.top < -1 || dRect.right > innerWidth + 1 || dRect.bottom > innerHeight + 1;
              const flipBtn = dialog?.querySelector('.mtg-faceflip');
              const graveyardFlipBefore = flipBtn?.getAttribute('aria-label') ?? null;
              flipBtn?.click();
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const graveyardFlipAfter = dialog?.querySelector('.mtg-faceflip')?.getAttribute('aria-label') ?? null;

              return {
                docOverflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                sagaLoreText: sagaLoreMark,
                sagaActiveStep: activeStep,
                sagaDoneStep: doneStep,
                compactPips,
                splitHalvesCount,
                buttonViolations,
                graveyardDialogRect,
                graveyardDialogOutside,
                graveyardFlipBefore,
                graveyardFlipAfter,
              };
            })()`);

            const where = `${viewport.label} (${String(viewport.width)}x${String(viewport.height)}) [table]`;
            expect(report.docOverflowX, `${where}: horizontal page overflow`).toBeLessThanOrEqual(1);
            expect(report.sagaLoreText, `${where}: missing Saga Lore mark`).toContain('Lore II/III');
            expect(report.sagaActiveStep, `${where}: missing Saga active chapter`).toBe('II');
            expect(report.sagaDoneStep, `${where}: missing Saga done chapter`).toBe('I');
            expect(report.compactPips, `${where}: missing compact Phyrexian pips`).toContain('W/P');
            expect(report.compactPips, `${where}: missing compact Phyrexian pips`).toContain('B/P');
            expect(report.splitHalvesCount, `${where}: missing split halves bar`).toBeGreaterThanOrEqual(2);
            expect(report.buttonViolations, `${where}: button violations`).toEqual([]);
            expect(
              report.graveyardDialogOutside,
              `${where}: ZoneBrowser dialog leaves viewport: ${JSON.stringify(report.graveyardDialogRect)}`,
            ).toBe(false);
            expect(report.graveyardFlipBefore, `${where}: ZoneBrowser missing FaceFlip`).toBe(
              'Show Cinder face of Cinder // Ash',
            );
            expect(report.graveyardFlipAfter, `${where}: ZoneBrowser FaceFlip did not cycle`).toBe(
              'Show Ash face of Cinder // Ash',
            );
          } finally {
            await cleanupTarget(chrome.client, tableTab.targetId, tableTab.sessionId).catch(() => undefined);
          }

          // 2. FullCardView inspect + interactive FaceFlip across all card types
          const fvUrl = `${baseUrl}?view=fullview&phone=${viewport.phoneInspect ? '1' : '0'}`;
          const fvTab = await openLiveTab(chrome.client, fvUrl, viewport, '.mtg-fullview .mtg-card');
          try {
            const fv = await fvTab.evaluate<FullViewReport>(`(async () => {
              const dialogs = [...document.querySelectorAll('.mtg-fullview')];
              const cards = dialogs.map((dialog) => {
                const card = dialog.querySelector('.mtg-card');
                const text = card.querySelector('.mtg-card__text');
                const inset = text.querySelector('.mtg-card__rules-inset') ?? text;
                const name = card.querySelector('.mtg-card__name');
                const r = card.getBoundingClientRect();
                const flips = [...dialog.querySelectorAll('.mtg-faceflip')].map((f) => f.getBoundingClientRect());
                const maxBottom = Math.max(r.bottom, ...flips.map((f) => f.bottom));
                const minTop = Math.min(r.top, ...flips.map((f) => f.top));
                return {
                  name: dialog.getAttribute('aria-label'),
                  width: r.width,
                  font: parseFloat(getComputedStyle(inset).fontSize),
                  textOverflow: Math.max(0, text.scrollHeight - text.clientHeight),
                  insetOverflow: Math.max(0, inset.scrollHeight - inset.clientHeight),
                  nameOverflow: Math.max(0, name.scrollWidth - name.clientWidth, name.scrollHeight - name.clientHeight),
                  faceOverflow: Math.max(0, card.scrollHeight - card.clientHeight),
                  outside: r.left < -1 || minTop < -1 || r.right > innerWidth + 1 || maxBottom > innerHeight + 1,
                };
              });

              const flipEls = [...document.querySelectorAll('.mtg-faceflip')];
              const closeEls = [...document.querySelectorAll('.mtg-fullview__close')];
              const minFlipHeight = flipEls.length === 0 ? 0 : Math.min(...flipEls.map((e) => e.getBoundingClientRect().height));
              const minCloseHeight = closeEls.length === 0 ? 0 : Math.min(...closeEls.map((e) => e.getBoundingClientRect().height));

              // Flip the DFC (first FullCardView: Lantern Oath -> Lantern Avatar)
              const dfcFlip = dialogs[0]?.querySelector('.mtg-faceflip');
              dfcFlip?.click();
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const flipAfterLabel = dialogs[0]?.querySelector('.mtg-faceflip')?.getAttribute('aria-label') ?? null;
              const flippedCardGroupName = dialogs[0]?.querySelector('.mtg-card')?.getAttribute('aria-label') ?? null;

              return {
                cards,
                flipControlsCount: flipEls.length,
                minFlipHeight,
                minCloseHeight,
                flipAfterLabel,
                flippedCardGroupName,
              };
            })()`);

            const where = `${viewport.label} (${String(viewport.width)}x${String(viewport.height)}) [fullview]`;
            expect(fv.cards, `${where}: unexpected card count`).toHaveLength(6);
            expect(fv.flipControlsCount, `${where}: expected DFC/Split/Room/Adventure flip controls`).toBe(4);
            if (viewport.pointer === 'coarse') {
              expect(fv.minFlipHeight, `${where}: FaceFlip touch target too small`).toBeGreaterThanOrEqual(
                40,
              );
              if (viewport.phoneInspect) {
                expect(fv.minCloseHeight, `${where}: Close touch target too small`).toBeGreaterThanOrEqual(
                  40,
                );
              }
            }
            for (const c of fv.cards) {
              const cardWhere = `${where} -> ${String(c.name)}`;
              expect(c.font, `${cardWhere}: rules font too small`).toBeGreaterThanOrEqual(c.width * 0.032);
              expect(c.textOverflow, `${cardWhere}: text clipped`).toBeLessThanOrEqual(1);
              expect(c.insetOverflow, `${cardWhere}: inset text clipped`).toBeLessThanOrEqual(1);
              expect(c.nameOverflow, `${cardWhere}: title clipped`).toBeLessThanOrEqual(1);
              expect(c.faceOverflow, `${cardWhere}: card face clipped`).toBeLessThanOrEqual(1);
              expect(c.outside, `${cardWhere}: card or flip control leaves viewport`).toBe(false);
            }
            expect(fv.flipAfterLabel, `${where}: DFC FaceFlip did not update aria-label`).toBe(
              'Show Lantern Oath face of Lantern Oath',
            );
            expect(fv.flippedCardGroupName, `${where}: flipped face should be Lantern Avatar`).toContain(
              'Lantern Avatar',
            );
          } finally {
            await cleanupTarget(chrome.client, fvTab.targetId, fvTab.sessionId).catch(() => undefined);
          }
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
