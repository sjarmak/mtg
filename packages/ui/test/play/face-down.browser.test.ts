// @vitest-environment node
/**
 * A face-down permanent on a Forge table draws, and a view that cannot draw
 * leaves a message rather than a white page (mtg-lab issue 349).
 *
 * Whisperwood Elemental manifests at its controller's end step, and Forge
 * projects the manifested card with an empty name, a bare `Creature` type line
 * and 2/2, the face-down characteristics every player may see (CR 708.2). The
 * board's carrier for an uncatalogued object handed that empty name to
 * `CardSchema.parse`, which requires a name, so the render threw. Nothing
 * caught it, React unmounted the whole tree, and a Legacy Cube game went white
 * at the end step. Both halves fail without their fix: the first route throws
 * on the empty name, and the second leaves `#root` empty with no boundary.
 *
 * Live rather than static markup, because a render boundary only exists in a
 * client render; `renderToStaticMarkup` throws straight through it.
 *
 * | viewport           | before                        | after                                 |
 * | ------------------ | ----------------------------- | ------------------------------------- |
 * | 1280x800           | `#root` empty, white page     | 3 permanents, face-down one is 2/2    |
 * | 390x844 phone      | `#root` empty, white page     | 3 permanents, no sideways scroll      |
 * | either, bad view   | `#root` empty, white page     | alert with the error, shell bar kept  |
 *
 * Its controller also reads the manifested card in the rail (issue 354): the
 * reader says it is face down and shows Stratus Dancer, while the board keeps
 * the 2/2.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { RENDER_FAILED_HEADING } from '../../src/app/RenderBoundary';
import { FACE_DOWN_NOTE } from '../../src/routes/play/PlayRail';
import type { CdpClient, EmulatedDevice } from '../support/chrome';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'face-down-live-entry.ts');

interface Viewport extends EmulatedDevice {
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 1280, height: 800 },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' },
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

async function open(client: CdpClient, url: string, viewport: Viewport): Promise<Tab> {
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
  const navigation = await client.call('Page.navigate', { url }, tab.sessionId);
  if (navigation['errorText'] !== undefined) throw new Error(String(navigation['errorText']));
  return tab;
}

/** Waits for the app to settle, then reads what a player would see. */
const READ = `(async () => {
  const deadline = Date.now() + 20000;
  const root = () => document.getElementById('root');
  while (root() === null || root().querySelector('.mtg-board, [role="alert"]') === null) {
    if (Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
  const faceDown = [...document.querySelectorAll('.mtg-card')].find((card) =>
    (card.getAttribute('aria-label') ?? '').startsWith('Face-down creature'));
  const box = faceDown?.getBoundingClientRect();
  const alert = document.querySelector('[role="alert"]');
  const note = document.querySelector('.mtg-rail-info__note');
  const read = note?.nextElementSibling?.querySelector('.mtg-card') ?? note?.nextElementSibling ?? null;
  const readBox = read?.getBoundingClientRect();
  return {
    rootChildren: root()?.childElementCount ?? 0,
    shellBar: document.querySelector('.mtg-shell__bar') !== null,
    board: document.querySelector('.mtg-board') !== null,
    cards: document.querySelectorAll('.mtg-board .mtg-card').length,
    faceDown: faceDown === undefined ? null : {
      label: faceDown.getAttribute('aria-label'),
      text: faceDown.textContent,
      width: box.width,
      right: box.right,
    },
    alert: alert === null ? null : { name: alert.getAttribute('aria-label'), text: alert.textContent },
    reader: note === null ? null : {
      note: note.textContent,
      label: read?.getAttribute('aria-label') ?? null,
      width: readBox?.width ?? 0,
    },
    pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

interface Reading {
  readonly rootChildren: number;
  readonly shellBar: boolean;
  readonly board: boolean;
  readonly cards: number;
  readonly faceDown: {
    readonly label: string;
    readonly text: string;
    readonly width: number;
    readonly right: number;
  } | null;
  readonly alert: { readonly name: string | null; readonly text: string } | null;
  readonly reader: { readonly note: string; readonly label: string | null; readonly width: number } | null;
  readonly pageOverflowX: number;
}

describe('a face-down permanent on a Forge table', () => {
  browserIt(
    'draws the manifested 2/2, and a view that throws leaves a message under the shell',
    async () => {
      const page = await livePage(ENTRY, 'Face-down permanent');
      const directory = await mkdtemp(join(tmpdir(), 'mtg-face-down-'));
      const file = join(directory, 'face-down.html');
      await writeFile(file, page, 'utf8');
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const viewport of VIEWPORTS) {
          const at = `${String(viewport.width)}x${String(viewport.height)}`;
          const table = await open(chrome.client, `${pathToFileURL(file).href}#/play`, viewport);
          const seen = (await evaluate(table, READ)) as Reading;
          await cleanupTarget(table.client, table.targetId, table.sessionId).catch(() => undefined);

          expect(seen.rootChildren, `${at}: the page is white`).toBeGreaterThan(0);
          expect(seen.alert, `${at}: the table did not draw`).toBeNull();
          expect(seen.board, `${at}: no board`).toBe(true);
          expect(seen.faceDown, `${at}: the manifested permanent is not on the board`).not.toBeNull();
          expect(seen.faceDown?.label, at).toBe('Face-down creature. Creature.');
          expect(seen.faceDown?.text, `${at}: the face-down card lost its 2/2`).toContain('2/2');
          expect(seen.faceDown?.width ?? 0, `${at}: the face-down card has no width`).toBeGreaterThan(40);
          expect(
            seen.faceDown?.right ?? Infinity,
            `${at}: the face-down card is off screen`,
          ).toBeLessThanOrEqual(viewport.width);
          expect(seen.pageOverflowX, `${at}: the page scrolls sideways`).toBeLessThanOrEqual(0.5);
          // Its controller reads the card it is in the rail (issue 354).
          expect(seen.reader?.note, `${at}: the reader does not say face down`).toBe(FACE_DOWN_NOTE);
          expect(seen.reader?.label, `${at}: the reader does not show the card`).toMatch(
            /^Stratus Dancer\b/u,
          );
          expect(seen.reader?.width ?? 0, `${at}: the read card has no width`).toBeGreaterThan(40);

          const broken = await open(chrome.client, `${pathToFileURL(file).href}#/analysis`, viewport);
          const failed = (await evaluate(broken, READ)) as Reading;
          await cleanupTarget(broken.client, broken.targetId, broken.sessionId).catch(() => undefined);

          expect(failed.rootChildren, `${at}: a throwing view left a white page`).toBeGreaterThan(0);
          expect(failed.shellBar, `${at}: the shell went with the view`).toBe(true);
          expect(failed.alert?.name, at).toBe(RENDER_FAILED_HEADING);
          expect(failed.alert?.text, `${at}: the error is not said`).toContain('this object cannot be drawn');
          expect(failed.pageOverflowX, `${at}: the message scrolls sideways`).toBeLessThanOrEqual(0.5);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
