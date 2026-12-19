// @vitest-environment node
/**
 * Landscape camera clearance, in CSS px (top/right/bottom/left padding):
 *
 * | viewport and insets | before | symmetric camera frame |
 * | --- | --- | --- |
 * | 844x340, left 59, bottom 21 | 4/0/21/59 | 4/59/21/59 |
 *
 * Check four and twelve permanents per side, both camera rotations, and the
 * portrait-shaped insets native WebKit reports after rotating to 844x390.
 * Home-bar clearance stays reserved; only its black paint is removed.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./stack-thumbnails-entry.ts', import.meta.url));
const REGIONS = '.mtg-board__side, .mtg-board__side[data-seat="you"] > .mtg-zone[data-tone="rail"]';
const DISABLE_PAINT = `${REGIONS.split(', ')
  .flatMap((s) => [`${s}::before`, `${s}::after`])
  .join(',')} { content: none !important; }`;
const SETTLE = `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`;
const MEASURE = `(() => {
  const rect = e => { const r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; };
  const identify = e => e?.getAttribute('aria-label') ?? e?.textContent ?? null;
  const boxes = selector => [...document.querySelectorAll(selector)].map(e => {
    const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return {name:identify(e),rect:rect(e),hit:hit===e||e.contains(hit)};
  });
  const probe=document.createElement('div');
  probe.style.cssText='position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const p=getComputedStyle(probe), insets=[p.paddingTop,p.paddingRight,p.paddingBottom,p.paddingLeft];
  probe.remove();
  const board=document.querySelector('.mtg-board'), style=getComputedStyle(board);
  return {
    insets,padding:[style.paddingTop,style.paddingRight,style.paddingBottom,style.paddingLeft],
    layout:boxes('.mtg-board,.mtg-board__lanes,.mtg-board__side,.mtg-zone,.mtg-zone__body'),
    cards:boxes('.mtg-slot > .mtg-card'),buttons:boxes('button'),
    controls:boxes('.mtg-play__pass,.mtg-stack__resolve,.mtg-rail__toggle'),
    shadow:[...document.querySelectorAll('.mtg-board__side')].map(e=>getComputedStyle(e).boxShadow),
    scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],
  };
})()`;

interface Reading {
  readonly controls: readonly { readonly rect: readonly number[]; readonly hit: boolean }[];
  readonly cards: readonly unknown[];
  readonly insets: readonly string[];
  readonly padding: readonly string[];
}

browserIt(
  'reserves equal black camera gutters without top or bottom bars',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-safe-paint-'));
    const file = join(directory, 'index.html');
    await writeFile(
      file,
      (await livePage(ENTRY, 'Safe-area paint')).replace(
        'initial-scale=1',
        'initial-scale=1, viewport-fit=cover',
      ),
    );
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const [width, height, touch, left, right, top, bottom] of [
        [844, 340, true, 59, 0, 0, 21],
        [844, 340, true, 0, 59, 0, 21],
        [852, 333, true, 47, 47, 0, 21],
        [844, 390, true, 0, 0, 47, 34],
        [390, 844, true, 0, 0, 47, 34],
        [1024, 768, false, 0, 0, 0, 0],
        [1280, 800, false, 0, 0, 0, 0],
        [1440, 900, false, 0, 0, 0, 0],
      ] as const) {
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
          { width, height, mobile: touch, deviceScaleFactor: 1 },
          session,
        );
        await chrome.client.call(
          'Emulation.setEmulatedMedia',
          {
            features: [
              { name: 'pointer', value: touch ? 'coarse' : 'fine' },
              { name: 'prefers-reduced-motion', value: 'reduce' },
            ],
          },
          session,
        );
        await chrome.client.call(
          'Emulation.setSafeAreaInsetsOverride',
          {
            insets: {
              left,
              right,
              top,
              bottom,
              leftMax: left,
              rightMax: right,
              topMax: top,
              bottomMax: bottom,
            },
          },
          session,
        );
        if (touch) await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, session);
        for (const count of [4, 12]) {
          await chrome.client.call(
            'Page.navigate',
            { url: `${pathToFileURL(file).href}?depth=5&emblem=top&crowding=${String(count)}` },
            session,
          );
          await evaluate(
            `new Promise((resolve,reject)=>{const end=Date.now()+10000;function check(){if(document.querySelectorAll('.mtg-stack__entry').length===5)return requestAnimationFrame(()=>requestAnimationFrame(resolve));if(Date.now()>end)return reject(Error('board did not mount'));requestAnimationFrame(check)}check()})`,
          );
          await evaluate(
            `const noPaint=document.createElement('style');noPaint.id='no-paint';noPaint.textContent=${JSON.stringify(DISABLE_PAINT)};document.head.append(noPaint)`,
          );
          await evaluate(SETTLE);
          const before = (await evaluate(MEASURE)) as Reading;
          await evaluate("document.querySelector('#no-paint').remove()");
          await evaluate(SETTLE);
          const after = (await evaluate(MEASURE)) as Reading;
          const context = `${String(width)}x${String(height)}, ${String(left)}/${String(right)} insets, ${String(count)} per side`;
          expect(after, context).toEqual(before);
          expect(after.insets, context).toEqual(
            [top, right, bottom, left].map((value) => `${String(value)}px`),
          );
          expect(after.cards.length, context).toBeGreaterThan(4);
          if (touch && width > height) {
            const gutter = Math.max(left, right, top);
            expect(after.padding, `${context}: reserve the camera width on both sides only`).toEqual([
              '4px',
              `${String(gutter)}px`,
              `${String(Math.max(4, bottom))}px`,
              `${String(gutter)}px`,
            ]);
            expect(after.controls.length).toBeGreaterThan(1);
            for (const control of after.controls) {
              expect(control.rect[3], context).toBeGreaterThanOrEqual(44);
              expect(control.hit, context).toBe(true);
            }
            const shot = await chrome.client.call(
              'Page.captureScreenshot',
              { format: 'png', captureBeyondViewport: false },
              session,
            );
            const pixels = (await evaluate(`(async()=>{
              const image=new Image();image.src='data:image/png;base64,${String(shot['data'])}';await image.decode();
              const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
              const c=canvas.getContext('2d');c.drawImage(image,0,0);
              return [...document.querySelectorAll(${JSON.stringify(REGIONS)})].flatMap(e=>{
                const region=e.matches('.mtg-board__side')?e.querySelector(':scope > .mtg-zone:not([data-tone="rail"])'):e;
                const r=region.getBoundingClientRect(), y=Math.floor((r.top+r.bottom)/2);
                const expected=[0,0,0];
                return ${JSON.stringify([1, gutter - 1, width - gutter, width - 2])}.map(x=>({
                  region:e.dataset.seat??'hand',x,y,
                  color:[...c.getImageData(x,y,1,1).data].slice(0,3),expected,
                  hit:!!document.elementFromPoint(x,y)?.closest('button,[role="button"]'),
                }));
              });
            })()`)) as readonly {
              readonly color: readonly number[];
              readonly expected: readonly number[];
              readonly hit: boolean;
            }[];
            expect(pixels.length, context).toBeGreaterThanOrEqual(3);
            for (const pixel of pixels) {
              expect(
                pixel.color.every((channel, i) => Math.abs(channel - pixel.expected[i]!) <= 1),
                context + JSON.stringify(pixel),
              ).toBe(true);
              expect(pixel.hit, context).toBe(false);
            }
            const verticalEdges = (await evaluate(`(async()=>{
              const image=new Image();image.src='data:image/png;base64,${String(shot['data'])}';await image.decode();
              const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
              const c=canvas.getContext('2d');c.drawImage(image,0,0);
              return [1,${String(height - 2)}].map(y=>[...c.getImageData(${String(Math.floor(width / 2))},y,1,1).data].slice(0,3));
            })()`)) as readonly (readonly number[])[];
            for (const color of verticalEdges) {
              expect(
                color.some((channel) => channel > 1),
                `${context}: unexpected horizontal black bar`,
              ).toBe(true);
            }
          }
          const button = (await evaluate(
            `(()=>{const r=document.querySelector('.mtg-stack__resolve').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
          )) as { readonly x: number; readonly y: number };
          if (touch) {
            await chrome.client.call(
              'Input.dispatchTouchEvent',
              { type: 'touchStart', touchPoints: [button] },
              session,
            );
            await chrome.client.call(
              'Input.dispatchTouchEvent',
              { type: 'touchEnd', touchPoints: [] },
              session,
            );
          } else {
            await chrome.client.call(
              'Input.dispatchMouseEvent',
              { type: 'mousePressed', button: 'left', clickCount: 1, ...button },
              session,
            );
            await chrome.client.call(
              'Input.dispatchMouseEvent',
              { type: 'mouseReleased', button: 'left', clickCount: 1, ...button },
              session,
            );
          }
          await evaluate(SETTLE);
          expect(await evaluate("document.querySelectorAll('.mtg-stack__entry').length"), context).toBe(4);
        }
        await chrome.client.call('Target.closeTarget', { targetId });
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);
