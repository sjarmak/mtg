import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { runUiProbe } from '../../tools/ui-probe';
import type { UiProbeStep } from '../../tools/ui-probe-args';
import { browserIt } from '../support/chrome';

const TOKEN = 'probe token/1';

const PAGE = `<!doctype html>
<html lang="en">
  <body>
    <button aria-label="Open game">Open game</button>
    <button aria-label="Close game">Close game</button>
    <p id="state">no session</p>
    <script>
      let token = null;
      const state = document.getElementById('state');
      document.querySelector('[aria-label="Open game"]').addEventListener('click', async () => {
        const response = await fetch('/engine-api/sessions', { method: 'POST', body: '{}' });
        token = (await response.json()).token;
        state.textContent = 'session open';
      });
      document.querySelector('[aria-label="Close game"]').addEventListener('click', async () => {
        await fetch('/engine-api/sessions/' + encodeURIComponent(token), { method: 'DELETE' });
        state.textContent = 'session closed';
      });
    </script>
  </body>
</html>`;

interface StubGateway {
  readonly origin: string;
  readonly opens: () => number;
  readonly deletes: () => readonly string[];
  readonly close: () => Promise<void>;
}

async function stubGateway(deleteStatus = 200): Promise<StubGateway> {
  let opens = 0;
  const deletes: string[] = [];
  const server: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://stub').pathname;
    if (request.method === 'POST' && path === '/engine-api/sessions') {
      opens += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ token: TOKEN }));
      return;
    }
    const closed = /^\/engine-api\/sessions\/([^/]+)$/u.exec(path);
    if (request.method === 'DELETE' && closed !== null) {
      deletes.push(decodeURIComponent(closed[1]!));
      response.writeHead(deleteStatus, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: deleteStatus === 200 }));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(PAGE);
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const address = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(address.port)}`,
    opens: () => opens,
    deletes: () => deletes,
    close: () =>
      new Promise<void>((closed, failed) => {
        server.close((cause) => (cause === undefined ? closed() : failed(cause)));
        server.closeAllConnections();
      }),
  };
}

async function probe(gateway: StubGateway, steps: readonly UiProbeStep[]) {
  const root = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-sessions-test-'));
  try {
    return await runUiProbe({
      out: join(root, 'artifacts'),
      route: '#/play',
      url: gateway.origin,
      viewport: { name: 'desktop', width: 1440, height: 900, pointer: 'fine' },
      steps,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const OPEN: readonly UiProbeStep[] = [
  { kind: 'click', name: 'Open game' },
  { kind: 'wait-text', text: 'session open' },
];

browserIt(
  'closes the one game session its page opened, once',
  async () => {
    const gateway = await stubGateway();
    try {
      const result = await probe(gateway, OPEN);
      expect(gateway.opens()).toBe(1);
      expect(gateway.deletes()).toEqual([TOKEN]);
      expect(result.sessionsClosed).toBe(1);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);

browserIt(
  'sends no close when its page opened no game session',
  async () => {
    const gateway = await stubGateway();
    try {
      const result = await probe(gateway, [{ kind: 'wait-text', text: 'no session' }]);
      expect(gateway.opens()).toBe(0);
      expect(gateway.deletes()).toEqual([]);
      expect(result.sessionsClosed).toBe(0);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);

browserIt(
  'leaves a game session alone once the page has closed it itself',
  async () => {
    const gateway = await stubGateway();
    try {
      const result = await probe(gateway, [
        ...OPEN,
        { kind: 'click', name: 'Close game' },
        { kind: 'wait-text', text: 'session closed' },
      ]);
      expect(gateway.deletes()).toEqual([TOKEN]);
      expect(result.sessionsClosed).toBe(0);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);

browserIt(
  'closes the game session when a later step fails',
  async () => {
    const gateway = await stubGateway();
    try {
      await expect(probe(gateway, [...OPEN, { kind: 'measure', selector: 'p:::' }])).rejects.toThrow();
      expect(gateway.deletes()).toEqual([TOKEN]);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);

browserIt(
  'counts nothing closed when the gateway had already let the session go',
  async () => {
    const gateway = await stubGateway(404);
    try {
      const result = await probe(gateway, OPEN);
      expect(gateway.deletes()).toEqual([TOKEN]);
      expect(result.sessionsClosed).toBe(0);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);

browserIt(
  'says so when the gateway refuses the close',
  async () => {
    const gateway = await stubGateway(500);
    try {
      await expect(probe(gateway, OPEN)).rejects.toThrow(
        /answered HTTP 500 when the probe closed a game session it opened/u,
      );
      expect(gateway.deletes()).toEqual([TOKEN]);
    } finally {
      await gateway.close();
    }
  },
  60_000,
);
