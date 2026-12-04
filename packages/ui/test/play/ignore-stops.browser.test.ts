// @vitest-environment node
/**
 * Ignoring a card for stops, and the stop help, in a real browser (issues 333
 * and 334).
 *
 *  - **Ignore.** A Lantern with a cheap activation makes Begin combat a stop.
 *    On a keyboard `I` on the focused card ignores it, and on a phone the
 *    rail's `Ignore for stops` switch does. Then the card dims and stays
 *    pressable, the pass reads `Go to Main 2 · skips Begin combat` with the
 *    reason in its name, and pressing it lands in Main 2.
 *  - **The panel.** The auto-pass panel lists the ignored card with a way back,
 *    and its `?` opens the player's own stop set drawn as the bar's rows, plus
 *    the rules, inside the panel and on screen.
 *
 * Every assertion reads something the change adds, so each fails on `main`: no
 * `ignored` mark, no `Ignore for stops` switch, no `How stops work` button.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import type { CdpClient, EmulatedDevice } from '../support/chrome';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'ignore-stops-entry.ts');

interface Viewport extends EmulatedDevice {
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' },
  { width: 844, height: 390, mobile: true, pointer: 'coarse' },
];

let built: Promise<string> | null = null;
function bundle(): Promise<string> {
  built ??= livePage(ENTRY, 'Ignore for stops');
  return built;
}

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

const HELPERS = `
window.mtgFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
window.mtgVisible = (node) => node !== null && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
window.mtgPass = () => [...document.querySelectorAll('button.mtg-play__pass')].find(window.mtgVisible) ?? null;
window.mtgOnScreen = (node) => { const b = node.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1; };
window.mtgSlot = () => document.querySelector('.mtg-slot[data-permanent-key="' + window.mtgLantern + '"]');
window.mtgRead = () => {
  const slot = window.mtgSlot();
  const face = slot.querySelector(':scope > .mtg-card');
  return {
    pass: window.mtgPass().getAttribute('aria-label'),
    ignored: slot.querySelector('.mtg-mark[data-mark="ignored"]') !== null,
    filter: getComputedStyle(face).filter,
    pressable: slot.querySelector('button, [data-interactive="true"]') !== null,
    ring: getComputedStyle(face).boxShadow,
  };
};
window.mtgKey = async () => {
  const slot = window.mtgSlot();
  const face = slot.querySelector('button, [tabindex]') ?? slot;
  face.focus();
  face.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
  await window.mtgFrames();
  return 'key';
};
window.mtgFaceCenter = () => {
  const face = window.mtgSlot().querySelector(':scope > .mtg-card');
  face.scrollIntoView({ block: 'center' });
  const b = face.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height * 0.25 };
};
window.mtgSwitch = async () => {
  await window.mtgFrames();
  const toggle = [...document.querySelectorAll('button[aria-label^="Ignore for stops:"]')].find(window.mtgVisible);
  if (toggle === undefined) return 'no switch in the rail';
  toggle.scrollIntoView({ block: 'nearest' });
  toggle.click();
  await window.mtgFrames();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await window.mtgFrames();
  return 'switch';
};
`;

async function open(client: CdpClient, directory: string, viewport: Viewport): Promise<Tab> {
  const page = (await bundle()).replace(
    '<div id="root"></div>',
    `<div id="root"></div><script>${HELPERS}</script>`,
  );
  const file = join(directory, `ignore-${String(viewport.width)}.html`);
  await writeFile(file, page, 'utf8');
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
  const tab: Tab = { client, sessionId: String(attached['sessionId']), targetId };
  await client.call('Page.enable', {}, tab.sessionId);
  await client.call('Runtime.enable', {}, tab.sessionId);
  if (viewport.mobile === true) {
    await client.call(
      'Emulation.setTouchEmulationEnabled',
      { enabled: true, maxTouchPoints: 1 },
      tab.sessionId,
    );
  }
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
  const pointer =
    viewport.pointer === undefined
      ? []
      : [
          { name: 'pointer', value: viewport.pointer },
          { name: 'any-pointer', value: viewport.pointer },
        ];
  await client.call(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...pointer] },
    tab.sessionId,
  );
  const navigation = await client.call('Page.navigate', { url: pathToFileURL(file).href }, tab.sessionId);
  if (navigation['errorText'] !== undefined) throw new Error(String(navigation['errorText']));
  await evaluate(
    tab,
    `new Promise((resolve, reject) => {
      const deadline = Date.now() + 20000;
      const check = () => {
        if (document.readyState === 'complete' && window.mtgPass() !== null && window.mtgSlot() !== null) { window.mtgFrames().then(resolve); return; }
        if (Date.now() > deadline) { reject(new Error('the table did not mount')); return; }
        setTimeout(check, 25);
      };
      check();
    })`,
  );
  return tab;
}

async function inChrome(body: (client: CdpClient, directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'mtg-ignore-stops-'));
  const chrome = await launchChrome(join(directory, 'chrome'));
  let failure: unknown;
  try {
    await body(chrome.client, directory);
  } catch (error: unknown) {
    failure = error;
  } finally {
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
  }
  if (failure !== undefined) throw failure;
}

async function closeTab(tab: Tab): Promise<void> {
  await cleanupTarget(tab.client, tab.targetId, tab.sessionId).catch(() => undefined);
}

/** `I` on a keyboard; on a phone, inspect without playing the permanent's move. */
async function ignoreLantern(tab: Tab, coarse: boolean): Promise<string> {
  if (!coarse) return String(await evaluate(tab, 'window.mtgKey()'));
  const at = (await evaluate(tab, 'window.mtgFaceCenter()')) as { x: number; y: number };
  for (const type of ['touchStart', 'touchEnd'] as const) {
    await tab.client.call(
      'Input.dispatchTouchEvent',
      { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x, y: at.y }] },
      tab.sessionId,
    );
    if (type === 'touchStart') await evaluate(tab, 'new Promise(resolve => setTimeout(resolve, 550))');
  }
  return String(await evaluate(tab, 'window.mtgSwitch()'));
}

function where(viewport: Viewport): string {
  return `${String(viewport.width)}x${String(viewport.height)}`;
}

interface Reading {
  readonly pass: string | null;
  readonly ignored: boolean;
  readonly filter: string;
  readonly pressable: boolean;
  readonly ring: string;
}

describe('ignoring a card for stops', () => {
  browserIt(
    'dims the card, keeps it playable, and the pass skips its stop',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of VIEWPORTS) {
          const at = where(viewport);
          const coarse = viewport.pointer === 'coarse';
          const tab = await open(client, directory, viewport);
          const before = (await evaluate(tab, 'window.mtgRead()')) as Reading;
          expect(before.pass, at).toBe('Pass, go to Begin combat');
          expect(before.ignored, at).toBe(false);
          expect(before.filter, at).not.toContain('saturate(0.45)');
          const how = await ignoreLantern(tab, coarse);
          expect(how, `${at}: ${how}`).toBe(coarse ? 'switch' : 'key');
          const after = (await evaluate(tab, 'window.mtgRead()')) as Reading;
          expect(after.ignored, `${at}: the card carries no ignored mark`).toBe(true);
          expect(after.filter, `${at}: the card is not dimmed`).toContain('saturate(0.45)');
          expect(after.ring, `${at}: the ignored card lost its playable ring`).toBe(before.ring);
          expect(after.pressable, `${at}: the ignored card is no longer playable`).toBe(true);
          expect(after.pass, at).toBe(
            'Pass, go to Main 2, skips Begin combat: only ignored cards to play there',
          );
          const step = await evaluate(
            tab,
            '(async () => { window.mtgPass().click(); await window.mtgFrames(); return window.mtgStep; })()',
          );
          await closeTab(tab);
          expect(step, `${at}: the press did not land where the label said`).toBe('postcombatMain');
        }
      });
    },
    240_000,
  );

  browserIt(
    'lists the ignored card on the auto-pass panel, and the panel explains the stops',
    async () => {
      await inChrome(async (client, directory) => {
        for (const viewport of VIEWPORTS) {
          const at = where(viewport);
          const coarse = viewport.pointer === 'coarse';
          const tab = await open(client, directory, viewport);
          expect(await ignoreLantern(tab, coarse), at).toBe(coarse ? 'switch' : 'key');
          const read = (await evaluate(
            tab,
            `(async () => {
              const head = [...document.querySelectorAll('.mtg-turnstops__head')].find(window.mtgVisible);
              head.click();
              await window.mtgFrames();
              const panel = document.querySelector('.mtg-turnstops__panel');
              const list = panel.querySelector('[aria-label="Ignored for stops"]');
              const help = panel.querySelector('button[aria-label="How stops work"]');
              const listed = list === null ? null : list.textContent;
              // The panel scrolls (60dvh), and the help sits by the legend at its foot.
              help.scrollIntoView({ block: 'nearest' });
              await window.mtgFrames();
              const helpOnScreen = window.mtgOnScreen(help);
              help.click();
              await window.mtgFrames();
              panel.querySelector('.mtg-stop-help__body').scrollIntoView({ block: 'nearest' });
              await window.mtgFrames();
              const diagram = panel.querySelector('.mtg-stop-help__diagram');
              const rules = [...panel.querySelectorAll('.mtg-stop-help__rules li')].map((li) => li.textContent);
              const filled = [...panel.querySelectorAll('.mtg-stop-help__mark[data-set="true"]')].length;
              const inPanel = diagram !== null && panel.contains(diagram);
              const diagramBox = diagram.getBoundingClientRect();
              const diagramOnScreen = window.mtgOnScreen(diagram);
              const diagramAt = [diagramBox.left, diagramBox.top, diagramBox.right, diagramBox.bottom];
              const panelBox = panel.getBoundingClientRect();
              const clear = list.querySelector('button');
              clear.click();
              await window.mtgFrames();
              return {
                listed,
                expanded: help.getAttribute('aria-expanded'),
                diagramName: diagram.getAttribute('aria-label'),
                filled,
                rules,
                inPanel,
                inside: diagramBox.left >= panelBox.left - 1 && diagramBox.right <= panelBox.right + 1,
                onScreen: helpOnScreen,
                diagramOnScreen,
                diagramAt,
                clearedPass: window.mtgPass().getAttribute('aria-label'),
                listAfter: panel.querySelector('[aria-label="Ignored for stops"]') !== null,
                helpStaysOpen: panel.querySelector('.mtg-stop-help__diagram') !== null,
              };
            })()`,
          )) as Record<string, unknown>;
          await closeTab(tab);
          expect(read['listed'], at).toBe('Ignored: Copperwick LanternStop ignoring');
          expect(read['expanded'], at).toBe('true');
          expect(read['diagramName'], at).toBe(
            "Your stops. opponent's turn: Attack, Block, End; own turn: Main 1, Begin combat, Main 2",
          );
          expect(read['filled'], `${at}: one filled mark per set stop`).toBe(6);
          expect((read['rules'] as string[]).length, at).toBe(3);
          expect(read['inPanel'], at).toBe(true);
          expect(read['inside'], `${at}: the drawing spills out of the panel`).toBe(true);
          expect(read['onScreen'], `${at}: the ? is off screen`).toBe(true);
          expect(
            read['diagramOnScreen'],
            `${at}: the drawing is off screen at ${JSON.stringify(read['diagramAt'])}`,
          ).toBe(true);
          expect(read['clearedPass'], `${at}: clearing the card did not bring its stop back`).toBe(
            'Pass, go to Begin combat',
          );
          expect(read['listAfter'], at).toBe(false);
          expect(read['helpStaysOpen'], `${at}: clearing a card closed the help`).toBe(true);
        }
      });
    },
    240_000,
  );
});
