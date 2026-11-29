// @vitest-environment node
/**
 * The Cards gallery opens a card at reading size, in a live browser.
 *
 * Until this rig, a press on a gallery face drew a focus ring and nothing else
 * (GitHub issue 190). The gallery stays read-only; a press opens the card in the
 * deckbuilder's floating viewer, and the inspection gestures the other surfaces
 * take (issue 29) open it too: a right click, the context-menu key, and a tap.
 * Pointing at a card opens nothing, and a press anywhere outside the viewer, or
 * Escape, closes it. The printed-card gallery, which the cube and every printed
 * format draw on the same tab, takes the same viewer, and a two-faced card turns
 * over inside it without the press closing it.
 *
 * Two windows, because the viewer is a 24rem face and a phone held upright is
 * narrower than that face plus its gaps:
 *
 * | window          | viewer before | viewer after (fits the window) |
 * | --------------- | ------------- | ------------------------------ |
 * | 1280x800 mouse  | none          | 384px wide, inside the window   |
 * | 390x844 touch   | none          | scaled to 358px, inside it      |
 *
 * jsdom performs no layout and dispatches no real input, so none of this is
 * measurable there.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, 'live-gallery-viewer-entry.ts');
const PRINTED_ENTRY = join(HERE, 'live-printed-gallery-viewer-entry.ts');

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelectorAll('.mtg-gallery button.mtg-card').length > 2) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('the gallery never mounted')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

const FRAME =
  'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))';

/** The viewer's card name and box, or `null` when no viewer is drawn. */
const VIEWER = `(() => {
  const peek = document.querySelector('.mtg-cardpeek');
  if (peek === null) return null;
  const box = peek.getBoundingClientRect();
  const name = peek.querySelector('.mtg-card__name');
  return {
    name: name === null ? null : name.textContent,
    left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width,
    innerWidth, innerHeight,
  };
})()`;

interface Viewer {
  readonly name: string | null;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
}

/** The center of the nth gallery face after scrolling it into view, and its name. */
function faceAt(index: number): string {
  return `(() => {
    const card = document.querySelectorAll('.mtg-gallery button.mtg-card')[${String(index)}];
    card.scrollIntoView({ block: 'center' });
    const box = card.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2),
      name: card.querySelector('.mtg-card__name').textContent };
  })()`;
}

interface Face {
  readonly x: number;
  readonly y: number;
  readonly name: string;
}

function expectInside(viewer: Viewer | null): void {
  expect(viewer).not.toBeNull();
  if (viewer === null) return;
  expect(viewer.left).toBeGreaterThanOrEqual(0);
  expect(viewer.top).toBeGreaterThanOrEqual(0);
  expect(viewer.right).toBeLessThanOrEqual(viewer.innerWidth);
  expect(viewer.bottom).toBeLessThanOrEqual(viewer.innerHeight);
}

type Chrome = Awaited<ReturnType<typeof launchChrome>>;
type Call = (method: string, params: Record<string, unknown>) => Promise<unknown>;

interface Page {
  readonly targetId: string;
  readonly sessionId: string;
  readonly evaluate: (expression: string) => Promise<unknown>;
  readonly call: Call;
}

async function openPage(
  chrome: Chrome,
  file: string,
  width: number,
  height: number,
  touch: boolean,
): Promise<Page> {
  const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = String(attached['sessionId']);
  const call: Call = (method, params) => chrome.client.call(method, params, sessionId);
  const evaluate = async (expression: string): Promise<unknown> => {
    const answer = await chrome.client.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
      30_000,
    );
    if (answer['exceptionDetails'] !== undefined) {
      throw new Error(`the gallery page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  await call('Page.enable', {});
  await call('Runtime.enable', {});
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
  if (touch) await call('Emulation.setTouchEmulationEnabled', { enabled: true });
  await call('Page.navigate', { url: pathToFileURL(file).href });
  await evaluate(SETTLED);
  return { targetId, sessionId, evaluate, call };
}

async function mouse(
  call: Call,
  at: { readonly x: number; readonly y: number },
  button: 'left' | 'right',
): Promise<void> {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await call('Input.dispatchMouseEvent', {
      type,
      x: at.x,
      y: at.y,
      button,
      buttons: type === 'mousePressed' ? (button === 'left' ? 1 : 2) : 0,
      clickCount: 1,
    });
  }
}

/** A built page written to a fresh directory, and a browser to open it in. */
async function rig(
  entry: string,
): Promise<{ readonly chrome: Chrome; readonly file: string; readonly done: () => Promise<void> }> {
  const page = await livePage(entry, 'Cards gallery viewer');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-gallery-viewer-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-gallery-viewer-chrome-'));
  const file = join(directory, 'gallery.html');
  await writeFile(file, page, 'utf8');
  const chrome = await launchChrome(userDataDir);
  return {
    chrome,
    file,
    done: async () => {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
      await rm(userDataDir, { recursive: true, force: true });
    },
  };
}

describe('the Cards gallery viewer in a live browser', () => {
  browserIt(
    'keeps deep compact columns readable on desktop and on a phone',
    async () => {
      const { chrome, file, done } = await rig(ENTRY);
      try {
        for (const [width, height] of [
          [1440, 900],
          [390, 844],
        ] as const) {
          const page = await openPage(chrome, file, width, height, width === 390);
          await page.evaluate(`(() => {
            document.querySelector('.mtg-cardbar__toggle[aria-expanded="false"]')?.click();
            document.querySelector('[aria-label="Size"] button:last-child').click();
          })()`);
          await page.evaluate(FRAME);
          expect(
            await page.evaluate(`(() => {
            const columns = [...document.querySelectorAll('.mtg-strips__col')];
            const rows = columns.map(col => [...col.querySelectorAll('button')].map(row => row.getBoundingClientRect()));
            return {
              deep: rows.some(column => column.length >= 36),
              overlaps: rows.flatMap(column => column.slice(1).filter((row, index) => row.top < column[index].bottom)).length,
              glyphs: document.querySelectorAll('[aria-label="Identity"] button .mtg-pip').length,
            };
          })()`),
            `compact columns at ${String(width)}px`,
          ).toEqual({ deep: true, overlaps: 0, glyphs: 7 });
          await cleanupTarget(chrome.client, page.targetId, page.sessionId);
        }
      } finally {
        await done();
      }
    },
    60_000,
  );

  browserIt(
    'opens a card on click, right click, keyboard and tap, and closes on click-away and Escape',
    async () => {
      const { chrome, file, done } = await rig(ENTRY);
      try {
        // Desktop, with a mouse and a keyboard.
        {
          const { targetId, sessionId, evaluate, call } = await openPage(chrome, file, 1280, 800, false);
          try {
            const first = (await evaluate(faceAt(0))) as Face;
            const second = (await evaluate(faceAt(1))) as Face;
            await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: first.x, y: first.y });
            await evaluate(FRAME);
            expect(await evaluate(VIEWER), 'pointing at a card opens nothing').toBeNull();

            await mouse(call, first, 'left');
            await evaluate(FRAME);
            const clicked = (await evaluate(VIEWER)) as Viewer | null;
            expect(clicked?.name).toBe(first.name);
            expectInside(clicked);

            // A press on another card moves the viewer to it in one press.
            const again = (await evaluate(faceAt(1))) as Face;
            await mouse(call, again, 'right');
            await evaluate(FRAME);
            expect(((await evaluate(VIEWER)) as Viewer | null)?.name).toBe(second.name);

            // A press outside the viewer, on the page head, closes it.
            const head = (await evaluate(
              `(() => { const r = document.querySelector('.mtg-page-title').getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; })()`,
            )) as { x: number; y: number };
            await evaluate(`document.querySelector('.mtg-page-title').scrollIntoView()`);
            await mouse(call, head, 'left');
            await evaluate(FRAME);
            expect(await evaluate(VIEWER), 'a click away closes the viewer').toBeNull();

            // The keyboard: Enter on a focused face opens it, Escape closes it.
            await evaluate(`document.querySelectorAll('.mtg-gallery button.mtg-card')[2].focus()`);
            await call('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: 'Enter',
              code: 'Enter',
              windowsVirtualKeyCode: 13,
              text: '\r',
            });
            await call('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: 'Enter',
              code: 'Enter',
              windowsVirtualKeyCode: 13,
            });
            await evaluate(FRAME);
            expect(await evaluate(VIEWER), 'Enter opens the focused card').not.toBeNull();
            await call('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: 'Escape',
              code: 'Escape',
              windowsVirtualKeyCode: 27,
            });
            await call('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: 'Escape',
              code: 'Escape',
              windowsVirtualKeyCode: 27,
            });
            await evaluate(FRAME);
            expect(await evaluate(VIEWER), 'Escape closes the viewer').toBeNull();
            await call('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: 'ContextMenu',
              code: 'ContextMenu',
              windowsVirtualKeyCode: 93,
            });
            await call('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: 'ContextMenu',
              code: 'ContextMenu',
              windowsVirtualKeyCode: 93,
            });
            await evaluate(FRAME);
            expect(await evaluate(VIEWER), 'the context-menu key opens the focused card').not.toBeNull();
            const shot = await call('Page.captureScreenshot', { format: 'png' });
            await writeFile(
              '/tmp/mtg-gallery-viewer-1280.png',
              Buffer.from(String((shot as Record<string, unknown>)['data']), 'base64'),
            );
          } finally {
            await cleanupTarget(chrome.client, targetId, sessionId);
          }
        }
        // A phone held upright, by touch.
        {
          const { targetId, sessionId, evaluate, call } = await openPage(chrome, file, 390, 844, true);
          const tap = async (at: { readonly x: number; readonly y: number }): Promise<void> => {
            await call('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [{ x: at.x, y: at.y, id: 1 }],
            });
            await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await evaluate('new Promise((resolve) => setTimeout(resolve, 120))');
            await evaluate(FRAME);
          };
          try {
            const first = (await evaluate(faceAt(0))) as Face;
            await tap(first);
            const tapped = (await evaluate(VIEWER)) as Viewer | null;
            expect(tapped?.name).toBe(first.name);
            expectInside(tapped);
            const shot = await call('Page.captureScreenshot', { format: 'png' });
            await writeFile(
              '/tmp/mtg-gallery-viewer-390.png',
              Buffer.from(String((shot as Record<string, unknown>)['data']), 'base64'),
            );
            // A tap outside the viewer: the strip of page above it.
            const above = tapped === null ? 8 : Math.max(2, Math.floor(tapped.top / 2));
            await tap({ x: 195, y: above });
            expect(await evaluate(VIEWER), 'a tap away closes the viewer').toBeNull();
          } finally {
            await cleanupTarget(chrome.client, targetId, sessionId);
          }
        }
      } finally {
        await done();
      }
    },
    120_000,
  );

  browserIt(
    'opens a printed card, turns it over inside the viewer, and closes on click-away',
    async () => {
      const { chrome, file, done } = await rig(PRINTED_ENTRY);
      try {
        const { targetId, sessionId, evaluate, call } = await openPage(chrome, file, 1280, 800, false);
        try {
          const delver = (await evaluate(faceAt(3))) as Face;
          await mouse(call, delver, 'left');
          await evaluate(FRAME);
          const opened = (await evaluate(VIEWER)) as Viewer | null;
          expect(opened?.name).toBe('Delver of Secrets');
          expectInside(opened);

          // The flip control inside the viewer is a press inside it: the viewer
          // stays open and turns the card over.
          const flip = (await evaluate(
            `(() => { const r = document.querySelector('.mtg-cardpeek .mtg-faceflip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
          )) as { x: number; y: number };
          await mouse(call, flip, 'left');
          await evaluate(FRAME);
          expect(((await evaluate(VIEWER)) as Viewer | null)?.name).toBe('Insectile Aberration');

          const other = (await evaluate(faceAt(0))) as Face;
          await mouse(call, other, 'right');
          await evaluate(FRAME);
          expect(((await evaluate(VIEWER)) as Viewer | null)?.name).toBe(other.name);

          await evaluate(`document.querySelector('.mtg-page-head').scrollIntoView()`);
          const head = (await evaluate(
            `(() => { const r = document.querySelector('.mtg-page-head').getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; })()`,
          )) as { x: number; y: number };
          await mouse(call, head, 'left');
          await evaluate(FRAME);
          expect(await evaluate(VIEWER), 'a click away closes the viewer').toBeNull();
        } finally {
          await cleanupTarget(chrome.client, targetId, sessionId);
        }
      } finally {
        await done();
      }
    },
    120_000,
  );
});
