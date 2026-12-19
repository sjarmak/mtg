type LabReply =
  | {
      readonly kind: 'response';
      readonly status: number;
      readonly body: string;
      readonly content_type: string;
    }
  | { readonly kind: 'error'; readonly message: string };

interface NativeCore {
  readonly Channel: new () => { onmessage: (reply: LabReply) => void };
  readonly invoke: <T>(command: string, args: Record<string, unknown>) => Promise<T>;
}

/** Only the API wire crosses native IPC; set data and art stay bundled. */
export const labFetch: typeof globalThis.fetch = (input, init) => {
  const native = (globalThis as { __TAURI__?: { core: NativeCore } }).__TAURI__?.core;
  if (native === undefined || typeof input !== 'string' || !/^\/(?:engine-api|api)\//u.test(input))
    return globalThis.fetch(input, init);
  const signal = init?.signal;
  if (signal?.aborted) return Promise.reject(new DOMException('Lab request aborted', 'AbortError'));
  if (init?.body !== undefined && init.body !== null && typeof init.body !== 'string')
    return Promise.reject(new Error('The native lab transport accepts JSON text only'));

  return new Promise((resolve, reject) => {
    let id: number | undefined;
    let finished = false;
    const complete = (reply: LabReply): void => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener('abort', abort);
      if (reply.kind === 'error') reject(new Error(reply.message));
      else {
        try {
          resolve(
            new Response([204, 205, 304].includes(reply.status) ? null : reply.body, {
              status: reply.status,
              headers: { 'content-type': reply.content_type },
            }),
          );
        } catch (cause) {
          reject(cause);
        }
      }
    };
    const cancel = (): void => {
      if (id !== undefined)
        void native
          .invoke('lab_cancel', { id })
          .catch(() => console.warn('The native lab request could not be canceled'));
    };
    const abort = (): void => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener('abort', abort);
      cancel();
      reject(new DOMException('Lab request aborted', 'AbortError'));
    };
    const reply = new native.Channel();
    reply.onmessage = complete;
    signal?.addEventListener('abort', abort, { once: true });
    void native
      .invoke<number>('lab_request', {
        method: init?.method ?? 'GET',
        path: input,
        body: init?.body ?? null,
        reply,
      })
      .then(
        (registered) => {
          id = registered;
          if (signal?.aborted) cancel();
        },
        (cause: unknown) =>
          complete({ kind: 'error', message: cause instanceof Error ? cause.message : String(cause) }),
      );
  });
};
