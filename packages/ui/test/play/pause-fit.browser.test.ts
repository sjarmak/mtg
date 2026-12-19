// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./stack-hold-entry.ts', import.meta.url));

browserIt(
  'keeps combat Continue visible and usable in the priority rail',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-pause-fit-'));
    const file = join(directory, 'table.html');
    try {
      await writeFile(file, await livePage(ENTRY, 'Priority Continue'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const table of ['kernel', 'forge']) {
          for (const [width, height] of [
            [844, 390],
            [1024, 768],
            [1280, 800],
            [1440, 900],
          ] as const) {
            const mobile = width === 844;
            const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
            const targetId = String(target['targetId']);
            const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
            const id = String(attached['sessionId']);
            try {
              await chrome.client.call(
                'Emulation.setDeviceMetricsOverride',
                { width, height, mobile, deviceScaleFactor: 1 },
                id,
              );
              if (mobile)
                await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, id);
              await chrome.client.call(
                'Page.navigate',
                { url: `${pathToFileURL(file).href}?table=${table}&beat=combat` },
                id,
              );
              const result = await chrome.client.call(
                'Runtime.evaluate',
                {
                  expression: `(async () => {
                const selector = '.mtg-priority button[data-continue]';
                const deadline = Date.now() + 5000;
                while (!document.querySelector(selector) && Date.now() < deadline) {
                  await new Promise(requestAnimationFrame);
                }
                const button = document.querySelector(selector);
                if (!button) return null;
                const bounds = button.getBoundingClientRect();
                const ink = document.createRange();
                ink.selectNodeContents(button);
                const text = ink.getBoundingClientRect();
                const phaseRow = document.querySelector('.mtg-phasebar__nodes');
                const activePhase = phaseRow.querySelector('[aria-current="step"]');
                const endCombat = phaseRow.querySelector('[data-step="endCombat"] .mtg-phasebar__text');
                const combatClip = activePhase?.getAttribute('data-step') === 'combatDamage' && phaseRow.clientWidth > 0
                  ? endCombat.getBoundingClientRect().right > phaseRow.getBoundingClientRect().right + 0.5
                  : false;
                return {
                  enabled: !button.disabled,
                  hit: button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)),
                  labelFits: text.left >= bounds.left && text.right <= bounds.right,
                  combatClip,
                  popup: document.querySelector('.mtg-beat button, .mtg-ask-flyout, .mtg-prompt') !== null,
                };
              })()`,
                  returnByValue: true,
                  awaitPromise: true,
                },
                id,
              );
              expect(result['exceptionDetails']).toBeUndefined();
              expect(result['result'], `${table} at ${String(width)}×${String(height)}`).toMatchObject({
                value: { enabled: true, hit: true, labelFits: true, popup: false, combatClip: false },
              });
            } finally {
              await cleanupTarget(chrome.client, targetId, id);
            }
          }
        }
      } finally {
        await shutdownChrome(chrome);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  90_000,
);
