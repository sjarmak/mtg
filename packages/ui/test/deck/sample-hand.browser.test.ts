// @vitest-environment node
/**
 * The builders' sample hand and role counts (mtg-lab issue 329), on the live
 * printed builder (`./sample-hand-live-entry.ts`), on a desk and on a phone
 * held upright.
 *
 * Closed, the panel is one short row and draws no card at all: a closed panel
 * that kept its seven faces in the document put seven faces into every count
 * and measurement of the deck pane, which `../play/sealed-foil.test.ts` and
 * `./builder-density.browser.test.ts` both caught. Open, the seven sit in one
 * row that scrolls inside itself, so the page never scrolls sideways, and no
 * face spills over its neighbor: the first build fixed each slot at 120px and
 * the compact printed face, wider than that, overlapped the next one while
 * every slot measured exactly right. After a
 * mulligan exactly one card can go to the bottom, and the castability sentence
 * appears only once it has. The role line counts the committed M11 file over
 * the deck: 7 interaction, 0 draw, 0 fixing across the first twenty-three
 * printings, read off the file by eye.
 *
 * Before this change there is no `.mtg-sample`, and the first assertion fails.
 * After it, measured 2026-11-25 with chrome-headless-shell 1254:
 *
 * | viewport | closed panel | open hand                  | face width | page overflow-x |
 * | -------- | ------------ | -------------------------- | ---------- | --------------- |
 * | 1280x800 | 36.84px      | seven on one row, no overlap | 152px      | 0               |
 * | 390x844  | 36.84px      | seven on one row, no overlap | 152px      | 0               |
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import type { CdpClient, EmulatedDevice } from '../support/chrome';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'sample-hand-live-entry.ts');

interface Viewport extends EmulatedDevice {
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly Viewport[] = [
  { width: 1280, height: 800 },
  { width: 390, height: 844, mobile: true, pointer: 'coarse' },
];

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

async function open(client: CdpClient, page: string, directory: string, viewport: Viewport): Promise<Tab> {
  const file = join(directory, `sample-hand-${String(viewport.width)}.html`);
  await writeFile(file, page, 'utf8');
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
  const tab: Tab = { client, sessionId: String(attached['sessionId']), targetId };
  await client.call('Page.enable', {}, tab.sessionId);
  await client.call('Runtime.enable', {}, tab.sessionId);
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
  if (viewport.pointer !== undefined) {
    await client.call(
      'Emulation.setEmulatedMedia',
      {
        features: [
          { name: 'pointer', value: viewport.pointer },
          { name: 'any-pointer', value: viewport.pointer },
        ],
      },
      tab.sessionId,
    );
  }
  const navigation = await client.call('Page.navigate', { url: pathToFileURL(file).href }, tab.sessionId);
  if (navigation['errorText'] !== undefined) throw new Error(String(navigation['errorText']));
  return tab;
}

/** Drives the panel through closed, open, a mulligan and a bottom choice, reading each. */
const DRIVE = `(async () => {
  const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
  const deadline = Date.now() + 20000;
  while (document.querySelector('.mtg-sample__summary') === null) {
    if (Date.now() > deadline) throw new Error('no sample hand mounted');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  document.querySelector('.mtg-builder__switch-btn').click();
  await frames();
  const round = (value) => Math.round(value * 100) / 100;
  const toggle = document.querySelector('.mtg-sample__summary');
  const roles = document.querySelector('[role="group"][aria-label="Card roles"]');
  const closed = {
    height: round(document.querySelector('.mtg-sample').getBoundingClientRect().height),
    cards: document.querySelectorAll('.mtg-sample .mtg-card, .mtg-sample__card').length,
    expanded: toggle.getAttribute('aria-expanded'),
    roles: roles === null ? null : [...roles.querySelectorAll('li')].map((li) => li.getAttribute('data-role') + '=' + li.querySelector('.mtg-roles__value').textContent),
    roleNote: roles?.querySelector('.mtg-roles__note')?.textContent ?? null,
  };
  toggle.click();
  await frames();
  const opened = {
    expanded: toggle.getAttribute('aria-expanded'),
    cards: [...document.querySelectorAll('.mtg-sample__card')].map((card) => {
      const slot = card.getBoundingClientRect();
      const face = card.firstElementChild.getBoundingClientRect();
      return { top: round(slot.top), left: round(face.left), right: round(face.right), slotRight: round(slot.right) };
    }),
    reading: document.querySelector('.mtg-sample__reading')?.textContent ?? null,
    pageOverflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
  };
  [...document.querySelectorAll('.mtg-sample button')].find((button) => button.textContent === 'Mulligan').click();
  await frames();
  const owed = { reading: document.querySelector('.mtg-sample__reading')?.textContent ?? null };
  const choices = [...document.querySelectorAll('.mtg-sample__choose')];
  choices[0].click();
  await frames();
  choices[1].click();
  await frames();
  const chosen = {
    choices: choices.length,
    pressed: [...document.querySelectorAll('.mtg-sample__choose')].filter((b) => b.getAttribute('aria-pressed') === 'true').length,
    reading: document.querySelector('.mtg-sample__reading')?.textContent ?? null,
  };
  return { closed, opened, owed, chosen };
})()`;

interface Drive {
  readonly closed: {
    readonly height: number;
    readonly cards: number;
    readonly expanded: string | null;
    readonly roles: readonly string[] | null;
    readonly roleNote: string | null;
  };
  readonly opened: {
    readonly expanded: string | null;
    readonly cards: readonly {
      readonly top: number;
      readonly left: number;
      readonly right: number;
      readonly slotRight: number;
    }[];
    readonly reading: string | null;
    readonly pageOverflowX: number;
  };
  readonly owed: { readonly reading: string | null };
  readonly chosen: { readonly choices: number; readonly pressed: number; readonly reading: string | null };
}

describe('the sample hand and role counts in the live printed builder', () => {
  browserIt(
    'opens to one row of seven, owes one bottom card per mulligan, and counts the role file',
    async () => {
      const page = await livePage(ENTRY, 'Sample hand');
      const directory = await mkdtemp(join(tmpdir(), 'mtg-sample-hand-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const viewport of VIEWPORTS) {
          const at = `${String(viewport.width)}x${String(viewport.height)}`;
          const tab = await open(chrome.client, page, directory, viewport);
          const seen = (await evaluate(tab, DRIVE)) as Drive;
          await cleanupTarget(tab.client, tab.targetId, tab.sessionId).catch(() => undefined);

          expect(seen.closed.expanded, at).toBe('false');
          expect(seen.closed.cards, `${at}: the closed panel drew cards`).toBe(0);
          expect(seen.closed.height, `${at}: the closed panel is taller than one row`).toBeLessThan(40);
          expect(seen.closed.roles, `${at}: role counts`).toEqual(['interaction=7', 'draw=0', 'fixing=0']);
          expect(
            seen.closed.roleNote,
            `${at}: AI estimates must remain qualified without model branding`,
          ).toBe('AI-estimated roles · 23 deck cards');

          expect(seen.opened.expanded, at).toBe('true');
          expect(seen.opened.cards, `${at}: the open hand is not seven cards`).toHaveLength(7);
          expect(new Set(seen.opened.cards.map((card) => card.top)).size, `${at}: the hand wrapped`).toBe(1);
          for (const [index, card] of seen.opened.cards.entries()) {
            const where = `${at}: card ${String(index + 1)}`;
            expect(card.right - card.left, `${where} drew no face`).toBeGreaterThanOrEqual(100);
            expect(card.right, `${where} spills out of its slot`).toBeLessThanOrEqual(card.slotRight + 0.5);
            const next = seen.opened.cards[index + 1];
            if (next !== undefined) {
              expect(card.right, `${where} overlaps the next card`).toBeLessThanOrEqual(next.left + 0.5);
            }
          }
          expect(seen.opened.reading, `${at}: no reading under a seven-card hand`).toMatch(/^\d+ lands?\. /u);
          expect(seen.opened.pageOverflowX, `${at}: the page scrolls sideways`).toBeLessThanOrEqual(0.5);

          expect(seen.owed.reading, `${at}: the hand was read before its bottom card was chosen`).toBeNull();
          expect(seen.chosen.choices, at).toBe(7);
          expect(seen.chosen.pressed, `${at}: one mulligan let more than one card go to the bottom`).toBe(1);
          expect(seen.chosen.reading, `${at}: no reading once the bottom card was chosen`).toMatch(
            /^\d+ lands?\. /u,
          );
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
