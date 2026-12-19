// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import type { CdpClient } from '../support/chrome';
import { livePage } from '../support/live-page';

const entry = fileURLToPath(new URL('./backend-blocks-live-entry.ts', import.meta.url));

async function evaluate(client: CdpClient, sid: string, expression: string): Promise<unknown> {
  const result = await client.call(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sid,
  );
  if (result['exceptionDetails'] !== undefined) throw new Error(JSON.stringify(result['exceptionDetails']));
  return (result['result'] as { value?: unknown }).value;
}

async function tap(client: CdpClient, sid: string, selector: string): Promise<void> {
  const point = await evaluate(
    client,
    sid,
    `(async () => {
    const selector = ${JSON.stringify(selector)};
    for (let until = performance.now() + 3000; performance.now() < until;) {
      await new Promise(requestAnimationFrame);
      const button = document.querySelector(selector);
      if (!button || button.disabled) continue;
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = button.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (button.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    throw new Error('Control not reachable: ' + selector);
  })()`,
  );
  await client.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] }, sid);
  await client.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sid);
}

browserIt(
  'blocks by tapping creatures in both phone orientations and on iPad',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-backend-blocks-'));
    let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
    try {
      const file = join(dir, 'blocks.html');
      await writeFile(file, await livePage(entry, 'Observed blocks'));
      chrome = await launchChrome(join(dir, 'chrome'));
      const { client } = chrome;
      for (const [width, height] of [
        [390, 844],
        [844, 390],
        [1180, 820],
      ] as const) {
        const target = await client.call('Target.createTarget', { url: 'about:blank' });
        const targetId = String(target['targetId']);
        const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
        const sid = String(attached['sessionId']);
        try {
          await client.call(
            'Emulation.setDeviceMetricsOverride',
            { width, height, deviceScaleFactor: 1, mobile: true },
            sid,
          );
          await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sid);
          await client.call('Page.navigate', { url: pathToFileURL(file).href }, sid);
          const guard = '[data-permanent-key="guard"] button.mtg-card';
          await tap(client, sid, guard);
          expect(await evaluate(client, sid, 'window.mtgBlocks')).toEqual([]);
          expect(
            await evaluate(
              client,
              sid,
              `document.querySelector('.mtg-ask-flyout, .mtg-picker, .mtg-phone-card') === null`,
            ),
          ).toBe(true);
          await tap(client, sid, '[data-permanent-key="scout"] button.mtg-card');
          await tap(client, sid, `.mtg-combat__entry[data-blocks="scout"] ${guard}`);
          await tap(client, sid, '.mtg-combat__button[data-kind="confirm"]');
          expect(await evaluate(client, sid, 'window.mtgBlocks')).toEqual(['scout', 'remove', 'done']);
        } finally {
          await cleanupTarget(client, targetId, sid);
        }
      }
    } finally {
      if (chrome !== undefined) await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
