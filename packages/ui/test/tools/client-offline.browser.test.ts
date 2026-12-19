import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect } from 'vitest';
import { buildClient } from '../../tools/client-build';
import { serveFrozenUi } from '../../tools/frozen-server';
import { SYMBOL_TOKENS, symbolAssetName } from '../../src/card/symbols';
import { browserIt, launchChrome, shutdownChrome, type CdpClient } from '../support/chrome';

async function evaluate(client: CdpClient, session: string, expression: string): Promise<unknown> {
  const response = await client.call(
    'Runtime.evaluate',
    {
      expression: `(async () => (${expression}))()`,
      awaitPromise: true,
      returnByValue: true,
    },
    session,
    12_000,
  );
  if (response['exceptionDetails'] !== undefined)
    throw new Error(JSON.stringify(response['exceptionDetails']));
  return (response['result'] as { value?: unknown }).value;
}

function waitFor(expression: string): string {
  return `new Promise((resolve, reject) => {
    const end = Date.now() + 10000;
    const check = () => {
      if (${expression}) resolve(true);
      else if (Date.now() > end) reject(new Error('Client condition failed: ' + ${JSON.stringify(expression)} + '\\n' + document.body.innerText));
      else setTimeout(check, 25);
    };
    check();
  })`;
}

browserIt(
  'reloads the complete client offline and starts a kernel game without caching remote APIs',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-client-offline-'));
    try {
      const outDir = join(root, 'client');
      const publicDir = join(root, 'public');
      await mkdir(join(publicDir, 'symbols'), { recursive: true });
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7"/></svg>';
      const files = [];
      for (const token of SYMBOL_TOKENS) {
        const path = `symbols/${symbolAssetName(token)}.svg`;
        await writeFile(join(publicDir, path), svg);
        files.push({ path, sha256: createHash('sha256').update(svg).digest('hex') });
      }
      const assetsPath = join(root, 'assets.json');
      await writeFile(
        assetsPath,
        JSON.stringify({ formatVersion: 1, symbolSet: 'local', setIcons: '', files }),
      );
      await buildClient({
        outDir,
        setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
        publicDir,
        assetsPath,
      });
      const server = await serveFrozenUi({ root: outDir, host: '127.0.0.1', port: 0 });
      try {
        const chrome = await launchChrome(join(root, 'profile'));
        const recording = chrome.client.record('Network.loadingFailed', 'Runtime.exceptionThrown');
        try {
          const { client } = chrome;
          const target = await client.call('Target.createTarget', { url: 'about:blank' });
          const attached = await client.call('Target.attachToTarget', {
            targetId: target['targetId'],
            flatten: true,
          });
          const session = String(attached['sessionId']);
          await client.call('Page.enable', {}, session);
          await client.call('Network.enable', {}, session);
          await client.call('Runtime.enable', {}, session);
          const origin = `http://127.0.0.1:${server.port}`;
          await client.call('Page.navigate', { url: `${origin}/#/cards` }, session);
          await evaluate(
            client,
            session,
            waitFor('navigator.serviceWorker.controller && document.querySelector(".mtg-shell")'),
          );
          expect(await evaluate(client, session, '(await fetch("/engine-api/health")).status')).toBe(502);
          expect(await evaluate(client, session, '(await fetch("/api/health")).status')).toBe(502);
          await client.call(
            'Network.emulateNetworkConditions',
            {
              offline: true,
              latency: 0,
              downloadThroughput: 0,
              uploadThroughput: 0,
            },
            session,
          );
          await client.call('Page.navigate', { url: `${origin}/#/play/sealed` }, session);
          await evaluate(client, session, waitFor('location.hash === "#/play/sealed"'));
          await evaluate(client, session, 'globalThis.clientReloadMarker = true');
          await client.call('Page.reload', {}, session);
          await evaluate(
            client,
            session,
            waitFor(
              '!globalThis.clientReloadMarker && document.querySelector(".mtg-shell") && Array.from(document.querySelectorAll("button")).some(b => b.textContent === "New sealed")',
            ),
          );
          expect(
            await evaluate(client, session, '(await (await fetch("./set.json")).json()).cards.length'),
          ).toBe(90);
          expect(
            await evaluate(
              client,
              session,
              '(await fetch("./symbols/W.svg?v=2", {cache: "no-store"})).text()',
            ),
          ).toBe(svg);
          expect(
            await evaluate(
              client,
              session,
              'fetch("/engine-api/health").then(() => "cached", () => "offline")',
            ),
          ).toBe('offline');
          expect(
            await evaluate(client, session, 'fetch("/api/health").then(() => "cached", () => "offline")'),
          ).toBe('offline');
          for (const name of [
            'New sealed',
            'Details',
            'Suggest a build',
            'Play this deck',
            'Roll for first',
            'Begin',
            'Keep this hand',
          ]) {
            const match = `Array.from(document.querySelectorAll('button, summary')).find(b => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(name)} && !b.disabled)`;
            await evaluate(client, session, waitFor(match));
            await evaluate(client, session, `${match}.click()`);
          }
          await evaluate(client, session, waitFor('document.querySelector("[data-slot=hand] .mtg-card")'));
          expect(
            await evaluate(client, session, 'document.querySelectorAll("[data-slot=hand] .mtg-card").length'),
          ).toBeGreaterThan(0);
        } catch (error) {
          throw new Error(`${String(error)}\n${JSON.stringify(recording.events)}`);
        } finally {
          recording.stop();
          await shutdownChrome(chrome);
        }
      } finally {
        await server.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  120_000,
);
