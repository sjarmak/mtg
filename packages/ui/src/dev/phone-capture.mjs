// Scratch-only browser module. Loading this file does not install or collect anything.
function measure() {
  const bounds = () => {
    const v = visualViewport;
    return {
      inner: [innerWidth, innerHeight],
      layout: [document.documentElement.clientWidth, document.documentElement.clientHeight],
      visual: [v.width, v.height, v.offsetLeft, v.offsetTop, v.scale],
      scroll: [scrollX, scrollY],
    };
  };
  const before = bounds();
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;width:0';
  const safe = document.createElement('div');
  safe.style.cssText =
    'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe, safe);
  let units, insets;
  try {
    units = Object.fromEntries(
      ['vh', 'dvh', 'svh', 'lvh'].map((unit) => {
        probe.style.height = '100' + unit;
        return [unit, probe.getBoundingClientRect().height];
      }),
    );
    const css = getComputedStyle(safe);
    insets = [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft].map(parseFloat);
  } finally {
    probe.remove();
    safe.remove();
  }
  if (JSON.stringify(bounds()) !== JSON.stringify(before)) return;
  const rects = Object.fromEntries(
    Object.entries({
      shell: '.mtg-shell',
      main: '.mtg-shell__main',
      board: '.mtg-board',
      lanes: '.mtg-board__lanes',
      rail: '.mtg-board__rail',
      toggle: '.mtg-rail__toggle',
      hand: '.mtg-board__side[data-seat=you] > .mtg-zone[data-tone=rail]',
    }).map(([key, selector]) => {
      const e = document.querySelector(selector);
      if (!e) return [key, null];
      const { x, y, right, bottom, width, height } = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return [
        key,
        {
          x,
          y,
          right,
          bottom,
          width,
          height,
          position: s.position,
          columns: s.gridTemplateColumns,
          padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft],
          state: e.dataset.rail,
        },
      ];
    }),
  );
  const queries = Object.fromEntries(
    [
      '(orientation: landscape)',
      '(pointer: coarse)',
      '(max-height: 36rem)',
      '(min-width: 40.0625rem)',
      '(min-aspect-ratio: 2/1)',
      '(min-aspect-ratio: 5/2)',
    ].map((q) => [q, matchMedia(q).matches]),
  );
  if (
    Object.values(rects).some((r) => !r || r.width <= 0 || r.height <= 0) ||
    !queries['(orientation: landscape)'] ||
    before.visual[4] !== 1 ||
    rects.board.state !== 'shut'
  )
    return;
  return { ...before, units, insets, queries, rects };
}

export function installPhoneCapture({ enabled = false } = {}) {
  const board = document.querySelector('.mtg-board');
  if (enabled !== true || !board || !visualViewport || document.querySelector('[data-phone-capture]')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Capture viewport';
  button.setAttribute('aria-label', button.textContent);
  button.dataset.phoneCapture = '';
  button.style.cssText =
    'position:fixed;inset-block-start:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:1000;min-height:44px;min-width:44px;padding:0 12px;border:1px solid #7bbdbc;border-radius:6px;background:#153d3d;color:white;font:600 14px system-ui;touch-action:manipulation';
  document.body.append(button);
  const clearPlacement = () => {
    const r = button.getBoundingClientRect();
    return ![
      ...document.querySelectorAll(
        'button,a,input,textarea,select,[role=button],[tabindex]:not([tabindex="-1"]),.mtg-slot',
      ),
    ].some((e) => {
      if (e === button || !e.getClientRects().length || getComputedStyle(e).visibility !== 'visible')
        return false;
      const t = e.getBoundingClientRect();
      return (
        t.width > 0 &&
        t.height > 0 &&
        r.left < t.right &&
        r.right > t.left &&
        r.top < t.bottom &&
        r.bottom > t.top
      );
    });
  };
  if (!clearPlacement()) {
    button.remove();
    return;
  }

  let panel,
    output,
    disposed = false;
  function reset() {
    if (output) output.value = '';
    output = undefined;
    panel?.remove();
    panel = undefined;
    button.hidden = false;
  }
  function dispose() {
    disposed = true;
    reset();
    button.remove();
  }
  function show(sample) {
    panel = document.createElement('section');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Viewport capture');
    panel.style.cssText =
      'position:fixed;z-index:1001;inset:max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));max-width:600px;margin-inline:auto;display:flex;flex-direction:column;gap:8px;padding:12px;background:#1c2325;color:white;border:1px solid #7bbdbc;border-radius:8px;font:14px system-ui;overflow:auto';
    const title = document.createElement('strong');
    title.textContent = 'Viewport capture · 1 sample';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.textContent = 'Stored on this page only. Share the JSON and screenshots only if you choose.';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';
    const action = (label, run) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.style.cssText =
        'min-height:44px;padding:0 12px;background:#244c4c;color:white;border:1px solid #7bbdbc;border-radius:4px';
      control.onclick = run;
      actions.append(control);
    };
    output = document.createElement('textarea');
    output.readOnly = true;
    output.setAttribute('aria-label', 'Viewport JSON');
    output.style.cssText =
      'flex:1;min-height:80px;user-select:text;-webkit-user-select:text;background:#101617;color:white;padding:8px;font:13px monospace';
    output.value = JSON.stringify({ version: 1, samples: [sample] }, null, 2);
    action('Copy JSON', async () => {
      try {
        await navigator.clipboard.writeText(output.value);
        status.textContent = 'JSON copied.';
      } catch {
        status.textContent = 'Clipboard unavailable. Select and copy the JSON below.';
      }
    });
    action('Reset capture', reset);
    action('Dismiss and remove', dispose);
    panel.append(title, status, actions, output);
    button.hidden = true;
    document.body.append(panel);
  }

  // Do not let a touch press focus the control before the synchronous read.
  button.onpointerdown = (event) => event.preventDefault();
  button.onclick = () => {
    if (disposed || panel) return;
    if (document.querySelector('.mtg-board') !== board || !clearPlacement()) {
      dispose();
      return;
    }
    const geometry = measure();
    if (!geometry) {
      dispose();
      return;
    }
    const at = new Date().toISOString();
    show({ order: 1, at, geometry });
  };
  return dispose;
}
