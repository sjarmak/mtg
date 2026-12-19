// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const SIZES = [
  [844, 390, true, 44, 44, 21],
  [852, 393, true, 59, 59, 21],
  [390, 844, true, 0, 0, 34],
  [1180, 820, true, 0, 0, 20],
  [1440, 900, false, 0, 0, 0],
] as const;

const HELPERS = `
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const named = (name, scope = document) => [...scope.querySelectorAll('button')].find(b =>
    (b.getAttribute('aria-label') ?? b.textContent.trim()) === name);
  const count = () => Number(/^(\\d+) of /.exec(document.querySelector('[data-pane="deck"] .mtg-deck__pane-note').textContent)[1]);
  const stored = () => {
    const key = Object.keys(localStorage).find(k => k.startsWith('mtg.printed.sealed:')) ?? 'mtg.play.sealed';
    const value = JSON.parse(localStorage.getItem(key));
    return value.deck ?? { selectedPhysicalIds: value.chosen, basics: value.basics };
  };
  const pane = kind => document.querySelector('[data-pane="' + kind + '"]');
`;

for (const printed of [false, true]) {
  for (const [width, height, coarse, left, right, bottom] of SIZES) {
    browserIt(
      `${printed ? 'printed' : 'kernel'} Sealed direct flow at ${String(width)}x${String(height)}`,
      async () => {
        const entry = printed ? '../lab/live-printed-sealed-entry.ts' : './live-sealed-flow-entry.ts';
        const html = await livePage(fileURLToPath(new URL(entry, import.meta.url)), 'Sealed flow');
        const directory = await mkdtemp(join(tmpdir(), 'mtg-sealed-flow-'));
        const profile = await mkdtemp(join(tmpdir(), 'mtg-sealed-flow-chrome-'));
        const chrome = await launchChrome(profile);
        let targetId = '';
        let sessionId = '';
        const evaluate = async (expression: string): Promise<unknown> => {
          const response = await chrome.client.call(
            'Runtime.evaluate',
            { expression, awaitPromise: true, returnByValue: true },
            sessionId,
            30_000,
          );
          if (response['exceptionDetails'] !== undefined)
            throw new Error(JSON.stringify(response['exceptionDetails']));
          return (response['result'] as { readonly value?: unknown }).value;
        };
        const frame = () =>
          evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
        const wait = (condition: string) =>
          evaluate(`new Promise((resolve,reject) => {
            const until = Date.now() + 20000;
            const check = () => {
              if (${condition}) return resolve(true);
              if (Date.now() > until) return reject(new Error(document.body.innerText));
              setTimeout(check, 25);
            }; check();
          })`);
        const press = async (name: string, scope = 'document', selector?: string): Promise<void> => {
          if (name === 'Suggest a build') {
            await press('Builder details', 'document', '.mtg-builder__bar > details > summary');
          }
          const target = (await evaluate(`(async () => {
            ${HELPERS}
            const button = ${selector === undefined ? `named(${JSON.stringify(name)}, ${scope})` : `document.querySelector(${JSON.stringify(selector)})`};
            if (!button || button.disabled) throw new Error('missing enabled ' + ${JSON.stringify(name)});
            button.scrollIntoView({block:'nearest', inline:'nearest'}); await frame();
            const r = button.getBoundingClientRect();
            return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,
              safe:r.left>=${String(Math.max(0, left - 7))} && r.right<=innerWidth-${String(Math.max(0, right - 7))} && r.top>=0 && r.bottom<=innerHeight-${String(bottom)},
              blockers:[.2,.5,.8].flatMap(x => [.2,.5,.8].map(y => {const e=document.elementFromPoint(r.left+r.width*x,r.top+r.height*y);return button.contains(e)?null:e?.outerHTML.slice(0,300)})).filter(Boolean),
              hit:[.2,.5,.8].every(x => [.2,.5,.8].every(y => button.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y))))};
          })()`)) as {
            x: number;
            y: number;
            w: number;
            h: number;
            safe: boolean;
            hit: boolean;
            blockers: readonly string[];
          };
          expect(target.safe, `${name} inside viewport`).toBe(true);
          expect(target.hit, `${name} uncovered: ${JSON.stringify(target.blockers)}`).toBe(true);
          if (coarse) {
            expect(target.w, `${name} width`).toBeGreaterThanOrEqual(44);
            expect(target.h, `${name} height`).toBeGreaterThanOrEqual(44);
          }
          if (coarse) {
            await chrome.client.call(
              'Input.dispatchTouchEvent',
              {
                type: 'touchStart',
                touchPoints: [{ x: target.x, y: target.y }],
              },
              sessionId,
            );
            await chrome.client.call(
              'Input.dispatchTouchEvent',
              { type: 'touchEnd', touchPoints: [] },
              sessionId,
            );
          } else {
            await chrome.client.call(
              'Input.dispatchMouseEvent',
              {
                type: 'mousePressed',
                x: target.x,
                y: target.y,
                button: 'left',
                clickCount: 1,
              },
              sessionId,
            );
            await chrome.client.call(
              'Input.dispatchMouseEvent',
              {
                type: 'mouseReleased',
                x: target.x,
                y: target.y,
                button: 'left',
                clickCount: 1,
              },
              sessionId,
            );
          }
          await frame();
        };
        const readCount = () => evaluate(`(() => {${HELPERS} return count();})()`);
        const showPane = async (kind: 'deck' | 'pool'): Promise<void> => {
          if (
            await evaluate(
              `document.querySelector('[data-pane="${kind}"]').getBoundingClientRect().width > 0`,
            )
          )
            return;
          await press(kind === 'pool' ? 'Sealed pool' : 'Your deck');
        };
        try {
          const file = join(directory, 'sealed.html');
          await writeFile(file, html);
          targetId = String(
            (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
          );
          sessionId = String(
            (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
          );
          await chrome.client.call('Page.enable', {}, sessionId);
          await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: coarse }, sessionId);
          await chrome.client.call(
            'Emulation.setDeviceMetricsOverride',
            { width, height, deviceScaleFactor: 1, mobile: coarse },
            sessionId,
          );
          await chrome.client.call(
            'Emulation.setSafeAreaInsetsOverride',
            {
              insets: {
                top: 0,
                right,
                bottom,
                left,
                topMax: 0,
                rightMax: right,
                bottomMax: bottom,
                leftMax: left,
              },
            },
            sessionId,
          );
          await chrome.client.call(
            'Emulation.setEmulatedMedia',
            { features: [{ name: 'pointer', value: coarse ? 'coarse' : 'fine' }] },
            sessionId,
          );
          const hash = printed ? '#/play/sealed?seed=browser-sealed-direct&source=printed%3Aakh-hou' : '';
          await chrome.client.call('Page.navigate', { url: pathToFileURL(file).href + hash }, sessionId);
          await wait(
            printed
              ? 'document.querySelector("[data-pane=pool]")'
              : '[...document.querySelectorAll("button")].some(b => b.textContent === "New sealed")',
          );
          if (!printed) await press('New sealed');
          await wait('document.querySelector("[data-pane=pool]")');
          expect(await readCount(), 'fresh Sealed has no selected cards or basics').toBe(0);
          expect(
            await evaluate(
              `(() => {${HELPERS} return named(${JSON.stringify(printed ? 'Play Forge match' : 'Play this deck')}).disabled;})()`,
            ),
          ).toBe(true);
          await showPane('pool');
          for (const label of ['Color', 'Mana value', 'Card type']) {
            await press(label, 'document.querySelector("[data-pane=pool]")');
            expect(
              await evaluate(
                `(() => {${HELPERS} return named(${JSON.stringify(label)}, pane('pool')).getAttribute('aria-pressed');})()`,
              ),
            ).toBe('true');
            expect(await readCount()).toBe(0);
          }
          for (const color of ['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless']) {
            await press(color, 'document.querySelector("[data-pane=pool]")');
            expect(
              await evaluate(
                `(() => {${HELPERS} return named(${JSON.stringify(color)}, pane('pool')).getAttribute('aria-pressed');})()`,
              ),
            ).toBe('true');
            await press('Show every card', 'document.querySelector("[data-pane=pool]")');
          }
          for (const layout of ['Stacked columns', 'Separate cards']) {
            await press(layout, 'document.querySelector("[data-pane=pool]")');
            expect(
              await evaluate('document.querySelectorAll("[data-pane=pool] .mtg-card").length'),
            ).toBeGreaterThan(0);
            expect(await readCount()).toBe(0);
          }
          await press('First pool card', 'document', '[data-pane="pool"] .mtg-card');
          expect(await readCount()).toBe(0);
          expect(
            await evaluate(
              'document.querySelector("[data-pane=pool] .mtg-card[data-selected=true]") !== null',
            ),
          ).toBe(true);
          await press('Add selected');
          expect(await readCount()).toBe(1);
          await showPane('deck');
          await press('First deck card', 'document', '[data-pane="deck"] .mtg-card');
          const selectedDeck = await evaluate(`(() => {${HELPERS} return stored();})()`);
          await press('Clear selection');
          expect(await evaluate(`(() => {${HELPERS} return stored();})()`)).toEqual(selectedDeck);
          expect(await evaluate('document.querySelector(".mtg-deck__selection")')).toBe(null);
          for (const layout of ['Stacked columns', 'Separate cards']) {
            await press(layout, 'document.querySelector("[data-pane=deck]")');
            expect(await evaluate(`(() => {${HELPERS} return stored();})()`)).toEqual(selectedDeck);
          }
          for (const label of ['Color', 'Mana value', 'Card type']) {
            await press(label, 'document.querySelector("[data-pane=deck]")');
            expect(await evaluate(`(() => {${HELPERS} return stored();})()`)).toEqual(selectedDeck);
          }
          await press('First deck card', 'document', '[data-pane="deck"] .mtg-card');
          const returnName = await evaluate(
            '[...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") ?? b.textContent).startsWith("Return "))?.getAttribute("aria-label")',
          );
          expect(typeof returnName).toBe('string');
          await press(String(returnName));
          expect(await readCount()).toBe(0);
          await press('Suggest a build');
          expect(await readCount()).toBe(40);
          await showPane('deck');
          expect(
            await evaluate(
              `Math.min(...[...document.querySelectorAll('[data-pane="deck"] .mtg-card')].map(card => card.getBoundingClientRect().width))`,
            ),
            'deck faces retain readable width after the groups expand',
          ).toBeGreaterThanOrEqual(120);
          await press('Clear');
          expect(await readCount()).toBe(0);
          await showPane('deck');
          await press('Basic lands', 'document', '[data-pane="deck"] .mtg-basics-disclosure > summary');
          await press('Add a Forest');
          expect(await readCount()).toBe(1);
          await press('Clear');
          expect(await readCount(), 'Clear removes manually added basics').toBe(0);
          await press('Add a Forest');
          const undo = await evaluate(
            'document.querySelector("button[data-history=undo]").getAttribute("aria-label")',
          );
          await press(String(undo));
          expect(await readCount()).toBe(0);
          const redo = await evaluate(
            'document.querySelector("button[data-history=redo]").getAttribute("aria-label")',
          );
          await press(String(redo));
          expect(await readCount()).toBe(1);
          await showPane('pool');
          await press('Card saved with basics', 'document', '[data-pane="pool"] .mtg-card');
          expect(await readCount()).toBe(1);
          await press('Add selected');
          expect(await readCount()).toBe(2);
          const beforeReload = await evaluate(`(() => {${HELPERS} return stored();})()`);
          const savedPools = 'document.querySelector(\'select[aria-label="Saved sealed pools"]\')';
          await chrome.client.call('Page.reload', {}, sessionId);
          if (!printed) {
            await wait(savedPools);
            await evaluate(`(() => {
              const select = ${savedPools};
              select.selectedIndex = 1;
              select.dispatchEvent(new Event('change', { bubbles: true }));
            })()`);
          }
          await wait('document.querySelector("[data-pane=pool]")');
          expect(await readCount()).toBe(2);
          expect(await evaluate(`(() => {${HELPERS} return stored();})()`)).toEqual(beforeReload);
          await press('Clear');
          await showPane('pool');
          await press('Blue', 'document.querySelector("[data-pane=pool]")');
          const groupSize = Number(
            await evaluate(
              `document.querySelector('[aria-label="Narrow the pool"] [role=status]').textContent.split('/')[0]`,
            ),
          );
          expect(groupSize).toBeGreaterThan(1);
          await press('Select shown');
          expect(await readCount()).toBe(0);
          await press('Add selected');
          expect(await readCount()).toBe(groupSize);
          const groupUndo = await evaluate(
            'document.querySelector("button[data-history=undo]").getAttribute("aria-label")',
          );
          await press(String(groupUndo));
          expect(await readCount()).toBe(0);
          await press('Show every card', 'document.querySelector("[data-pane=pool]")');
          for (let index = 0; index < 23; index += 1) {
            await press('Next pool card', 'document', '[data-pane="pool"] .mtg-card');
            expect(await readCount()).toBe(index);
            await press('Add selected');
            expect(await readCount()).toBe(index + 1);
          }
          await showPane('deck');
          await press('Basic lands', 'document', '[data-pane="deck"] .mtg-basics-disclosure > summary');
          for (let index = 0; index < 17; index += 1) await press('Add a Forest');
          expect(await readCount()).toBe(40);
          await press('Add a Forest');
          expect(await readCount()).toBe(41);
          await press(printed ? 'Play Forge match' : 'Play this deck');
          await wait(
            printed
              ? 'document.body.innerText.includes("Browser layout fixture does not start Forge.")'
              : 'document.querySelector(".mtg-play__table") || document.body.innerText.includes("Roll for first")',
          );
        } finally {
          if (targetId && sessionId) await cleanupTarget(chrome.client, targetId, sessionId);
          await shutdownChrome(chrome);
          await rm(directory, { recursive: true, force: true });
          await rm(profile, { recursive: true, force: true });
        }
      },
      120_000,
    );
  }
}
