import { afterEach, describe, expect, it, vi } from 'vitest';
import { labFetch } from '../../src/net/lab-fetch';

afterEach(() => vi.unstubAllGlobals());

describe('the native lab transport', () => {
  it('preserves refusal status and body without following redirects or retrying', async () => {
    class Channel {
      onmessage: (reply: unknown) => void = () => {};
    }
    const invoke = vi.fn((command: string, args: Record<string, unknown>) => {
      expect(command).toBe('lab_request');
      (args['reply'] as Channel).onmessage({
        kind: 'response',
        status: 409,
        body: '{"stale":true}',
        content_type: 'application/json',
      });
      return Promise.resolve(7);
    });
    vi.stubGlobal('__TAURI__', { core: { Channel, invoke } });
    const response = await labFetch('/engine-api/sessions/capability', {
      method: 'POST',
      body: '{"move":"pass"}',
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ stale: true });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('cancels even when aborted before native registration acknowledges its id', async () => {
    let registered: (id: number) => void = () => {};
    class Channel {
      onmessage: (reply: unknown) => void = () => {};
    }
    const invoke = vi.fn((command: string) =>
      command === 'lab_request'
        ? new Promise<number>((resolve) => {
            registered = resolve;
          })
        : Promise.resolve(),
    );
    vi.stubGlobal('__TAURI__', { core: { Channel, invoke } });
    const controller = new AbortController();
    const pending = labFetch('/api/observed/capability?revision=12', { signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    registered(19);
    await rejected;
    await Promise.resolve();
    expect(invoke).toHaveBeenLastCalledWith('lab_cancel', { id: 19 });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('leaves bundled resources and ordinary browser requests on browser fetch', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(Response.json({ local: true })));
    vi.stubGlobal('fetch', fetch);
    expect(await (await labFetch('/sets/dcc/set.json')).json()).toEqual({ local: true });
    await labFetch('/engine-api/readiness?format=m11');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
