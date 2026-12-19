const OPENED = '__mtgProbeOpenedSessions';

export const SESSION_TRACKER_SOURCE = `(() => {
  const opened = [];
  Object.defineProperty(window, ${JSON.stringify(OPENED)}, { value: opened });
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await send(input, init);
    const request = typeof input === 'string' || input instanceof URL ? null : input;
    const path = new URL(request === null ? String(input) : request.url, location.href).pathname;
    const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (method === 'POST' && path === '/engine-api/sessions' && response.ok) {
      const body = await response.clone().json().catch(() => null);
      if (body !== null && typeof body.token === 'string') opened.push(body.token);
    }
    const closed = method === 'DELETE' ? /^\\/engine-api\\/sessions\\/([^/]+)$/u.exec(path) : null;
    if (closed !== null && response.ok) {
      const at = opened.indexOf(decodeURIComponent(closed[1]));
      if (at >= 0) opened.splice(at, 1);
    }
    return response;
  };
})()`;

export const CLOSE_OPENED_SESSIONS = `(async () => {
  const statuses = [];
  for (const token of [...(window[${JSON.stringify(OPENED)}] ?? [])]) {
    const response = await fetch('/engine-api/sessions/' + encodeURIComponent(token), { method: 'DELETE' });
    statuses.push(response.status);
  }
  return statuses;
})()`;

const ALREADY_GONE = 404;

export function closedSessionCount(statuses: readonly number[]): number {
  const answered = statuses.filter((status) => status !== ALREADY_GONE);
  const refused = answered.find((status) => status < 200 || status >= 300);
  if (refused !== undefined) {
    throw new Error(
      `the gateway answered HTTP ${String(refused)} when the probe closed a game session it opened`,
    );
  }
  return answered.length;
}
