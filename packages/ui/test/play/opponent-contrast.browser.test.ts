// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect } from 'vitest';
import { OpponentChoice } from '../../src/routes/play/OpponentChoice';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';

const CAPTURE_CONTRAST = `((selector) => {
  const button = document.querySelector(selector);
  const style = getComputedStyle(button);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const read = () => {
    const channels = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255);
    return channels.reduce(
      (sum, n, i) => sum + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4),
      0,
    );
  };
  const ground = [];
  for (let node = button; node; node = node.parentElement) ground.unshift(getComputedStyle(node).backgroundColor);
  for (const fill of ['white', ...ground]) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 1, 1);
  }
  const background = read();
  ctx.fillStyle = style.color;
  ctx.fillRect(0, 0, 1, 1);
  const text = read();
  return {
    ratio: (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05),
    colors: [style.color, style.backgroundColor],
    focusRing: style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2,
  };
})`;

function page(): string {
  const opponents = (['bot', 'lan'] as const).map((opponent) =>
    h(OpponentChoice, {
      key: opponent,
      setKind: 'kernel',
      format: 'constructed',
      opponent,
      facts: { lan: { status: 'ready' } },
      onOpponent: () => undefined,
      bot: null,
      lan: null,
    }),
  );
  const primaryToggles = h(
    'div',
    {
      className: 'mtg-toolbar',
      'data-test': 'primary-toggles',
      role: 'group',
      'aria-label': 'Setup choices',
    },
    h(
      'button',
      { type: 'button', className: 'mtg-btn', 'data-variant': 'primary', 'aria-pressed': true },
      'Selected primary toggle',
    ),
    h(
      'button',
      { type: 'button', className: 'mtg-btn', 'data-variant': 'primary', 'aria-pressed': false },
      'Unselected primary toggle',
    ),
  );
  const markup = renderToStaticMarkup(
    h('main', { className: 'mtg-shell', 'data-mtg-mode': 'play' }, ...opponents, primaryToggles),
  );
  return `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${uiStyleSheet()}*{transition:none!important}</style>${markup}</html>`;
}

browserIt(
  'keeps selected setup and opponent buttons readable when selected, hovered, focused or held down',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-opponent-contrast-'));
    const file = join(dir, 'opponents.html');
    try {
      await writeFile(file, page());
      const chrome = await launchChrome(dir);
      try {
        const { targetId } = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
        const call = (method: string, params = {}) => chrome.client.call(method, params, String(sessionId));
        await call('DOM.enable');
        await call('CSS.enable');
        for (const [width, height, mobile] of [
          [1440, 900, false],
          [1024, 768, true],
          [390, 844, true],
          [844, 390, true],
        ] as const) {
          await call('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
          await call('Emulation.setTouchEmulationEnabled', { enabled: mobile });
          await call('Page.navigate', { url: pathToFileURL(file).href });
          await call('Runtime.evaluate', {
            expression: `new Promise((resolve) => {
              const ready = () => document.querySelector('.mtg-opponents') ? resolve(true) : requestAnimationFrame(ready);
              ready();
            })`,
            awaitPromise: true,
          });
          const { root } = (await call('DOM.getDocument')) as { root: { nodeId: number } };
          const targets = [
            ['Against a bot', true, '.mtg-opponents:nth-child(1) button[aria-pressed="true"]'],
            ['Against a bot', false, '.mtg-opponents:nth-child(1) button[aria-pressed="false"]'],
            ['Over this network', true, '.mtg-opponents:nth-child(2) button[aria-pressed="true"]'],
            ['Over this network', false, '.mtg-opponents:nth-child(2) button[aria-pressed="false"]'],
            ['Primary setup toggle', true, '[data-test="primary-toggles"] button[aria-pressed="true"]'],
            ['Primary setup toggle', false, '[data-test="primary-toggles"] button[aria-pressed="false"]'],
          ] as const;
          for (const [label, pressed, selector] of targets) {
            const { nodeId } = (await call('DOM.querySelector', { nodeId: root.nodeId, selector })) as {
              nodeId: number;
            };
            expect(nodeId, selector).toBeGreaterThan(0);
            for (const states of [
              [],
              ['hover'],
              ['focus', 'focus-visible'],
              ['active'],
              ['hover', 'active'],
            ]) {
              await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states });
              const { result } = (await call('Runtime.evaluate', {
                expression: `${CAPTURE_CONTRAST}(${JSON.stringify(selector)})`,
                returnByValue: true,
              })) as {
                result: { value: { ratio: number; colors: readonly string[]; focusRing: boolean } };
              };
              const name = `${String(width)}x${String(height)}, ${label} selected=${String(pressed)}, ${states.join('+') || 'rest'}`;
              expect(
                result.value.ratio,
                `${name}: ${result.value.colors.join(' on ')} (${result.value.ratio.toFixed(2)}:1)`,
              ).toBeGreaterThanOrEqual(4.5);
              if (states.includes('focus-visible')) expect(result.value.focusRing, name).toBe(true);
            }
            await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
          }
        }
      } finally {
        await shutdownChrome(chrome);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  30_000,
);
