// @vitest-environment node
/**
 * Tracker #227: the real ORI draft must keep a readable, complete first row as
 * its pool grows. Seed draft-227 offers Nissa's Pilgrimage at pick 5 and again
 * at Pack 2 Pick 3, after 16 committed physical copies. This is a new supported
 * session, not the unavailable session from the user's screenshot.
 *
 * | viewport | baseline first-row trim at 16 picks | corrected trim |
 * | --- | --- | --- |
 * | 1024x768 | 43.89px | 0px |
 * | 1280x800 | 11.89px | 0px |
 * | 1440x900 | 0px | 0px |
 *
 * At 1440x900 Nissa's rules grow from 5.98px to 8.41px in the unchanged
 * 220x307.30px pack face; the 254px viewer remains 9.28px. Art and trim must
 * retain their ratios. Dense rules must remain inside their boxes. The same
 * draft also progresses through portrait/landscape touch widths and reload.
 * External art is blocked: this geometry gate measures the pending frame,
 * not whichever native-ratio illustrations a network happens to return.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const READ = `(() => {
  const pane = document.querySelector('.mtg-work__scroll');
  const bounds = pane.getBoundingClientRect();
  const faces = [...document.querySelectorAll('.mtg-thumbs--pack .mtg-card')];
  const firstTop = faces[0].getBoundingClientRect().top;
  const rows = faces.map(face => {
    const box = face.getBoundingClientRect();
    const rules = face.querySelector('.mtg-card__text');
    const artNode = face.querySelector('.mtg-art');
    const art = artNode.getBoundingClientRect();
    const artStyle = getComputedStyle(artNode);
    return {
      name: face.querySelector('.mtg-card__name').textContent,
      width: box.width, height: box.height,
      artRatio: (art.width - parseFloat(artStyle.borderLeftWidth) - parseFloat(artStyle.borderRightWidth)) /
        (art.height - parseFloat(artStyle.borderTopWidth) - parseFloat(artStyle.borderBottomWidth)),
      font: parseFloat(getComputedStyle(rules).fontSize),
      clipped: rules.scrollHeight > rules.clientHeight + 0.5,
      firstRow: Math.abs(box.top - firstTop) < 1,
      trim: Math.max(0, box.bottom + 4 - (bounds.bottom - 1)),
    };
  });
  const viewer = document.querySelector('.mtg-rail__body > .mtg-card');
  return { rows, viewer: viewer === null ? null : {
    width: viewer.getBoundingClientRect().width,
    font: parseFloat(getComputedStyle(viewer.querySelector('.mtg-card__text')).fontSize),
  }};
})()`;

interface Reading {
  readonly rows: readonly {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly artRatio: number;
    readonly font: number;
    readonly clipped: boolean;
    readonly firstRow: boolean;
    readonly trim: number;
  }[];
  readonly viewer: { readonly width: number; readonly font: number } | null;
}

browserIt(
  'keeps printed pack typography and borders through real late picks and pool growth',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-draft-progression-'));
    const userData = await mkdtemp(join(tmpdir(), 'mtg-draft-progression-chrome-'));
    const chrome = await launchChrome(userData);
    let targetId = '';
    let sessionId = '';
    const evaluate = async (expression: string): Promise<unknown> => {
      const response = await chrome.client.call(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
        30_000,
      );
      if (response['exceptionDetails'] !== undefined)
        throw new Error(JSON.stringify(response['exceptionDetails']));
      return (response['result'] as { readonly value?: unknown }).value;
    };
    const frame = () => evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
    const wait = (condition: string) =>
      evaluate(`new Promise((resolve, reject) => {
      const end = Date.now() + 15000;
      const check = () => {
        if (document.body !== null && (${condition})) return resolve(true);
        if (Date.now() > end) return reject(new Error(document.body?.innerText ?? 'No document body'));
        setTimeout(check, 25);
      }; check();
    })`);
    const viewport = async (width: number, height: number) => {
      await chrome.client.call(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 2, mobile: width < 1000 },
        sessionId,
      );
      await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: width < 1000 }, sessionId);
      await frame();
    };
    const storage = "JSON.parse(localStorage.getItem('mtg.printed.draft:ori:draft-227'))";
    try {
      const file = join(directory, 'draft.html');
      await writeFile(
        file,
        await livePage(
          fileURLToPath(new URL('../lab/live-printed-draft-entry.ts', import.meta.url)),
          'ORI draft progression',
        ),
      );
      targetId = String(
        (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
      );
      sessionId = String(
        (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
      );
      await chrome.client.call('Page.enable', {}, sessionId);
      await chrome.client.call('Network.enable', {}, sessionId);
      await chrome.client.call('Network.setBlockedURLs', { urls: ['https://*', 'http://*'] }, sessionId);
      await chrome.client.call('Page.navigate', { url: `${pathToFileURL(file).href}?format=ori` }, sessionId);
      await wait("document.querySelector('.mtg-thumbs--pack button') !== null");
      for (let index = 0; index < 32; index += 1) {
        const label = `Pack ${Math.floor(index / 14) + 1} · Pick ${(index % 14) + 1}`;
        await wait(`document.body.innerText.includes(${JSON.stringify(label)})`);
        if (index === 4 || index === 16 || index === 30) {
          for (const [width, height] of [
            [1024, 768],
            [1280, 800],
            [1426, 800],
            [1428, 800],
            [1440, 900],
          ] as const) {
            await viewport(width, height);
            await evaluate("document.querySelector('.mtg-work__scroll').scrollTop = 0");
            await frame();
            await evaluate(`(() => {
              const cards = [...document.querySelectorAll('.mtg-thumbs--pack button')];
              (cards.find(c => c.textContent.includes("Nissa's Pilgrimage")) ?? cards[0]).click();
            })()`);
            await frame();
            const reading = (await evaluate(READ)) as Reading;
            for (const row of reading.rows) {
              expect(row.height / row.width, `${label}, ${width}, ${row.name}: trim`).toBeCloseTo(88 / 63, 2);
              expect(row.artRatio, `${label}, ${width}, ${row.name}: art`).toBeCloseTo(578 / 380, 2);
              expect(row.clipped, `${label}, ${width}, ${row.name}: rules overflow`).toBe(false);
              if (row.firstRow)
                expect(row.trim, `${label}, ${width}, ${row.name}: first-row border`).toBeLessThanOrEqual(
                  0.5,
                );
            }
            const nissa = reading.rows.find((row) => row.name === "Nissa's Pilgrimage");
            if (index === 4 || index === 16) {
              expect(nissa, `${label}: the regression card is offered`).toBeDefined();
              expect(reading.viewer, `${label}: the chosen card is in the viewer`).not.toBeNull();
            }
            if (nissa !== undefined && reading.viewer !== null) {
              expect(
                nissa.font / nissa.width,
                `${label}, ${width}: pick versus viewer type`,
              ).toBeGreaterThanOrEqual((0.95 * reading.viewer.font) / reading.viewer.width);
            }
          }
        }
        // Commit actual picks at both mobile shapes too, rather than merely
        // resizing static markup with an empty pool.
        if (index === 17 || index === 31) await viewport(390, 844);
        else if (index === 18) await viewport(844, 390);
        else await viewport(1440, 900);
        await evaluate(`(() => {
          const cards = [...document.querySelectorAll('.mtg-thumbs--pack button')];
          (cards.find(c => c.textContent.includes("Nissa's Pilgrimage")) ?? cards[0]).click();
        })()`);
        await frame();
        await evaluate(`(() => {
          const pick = [...document.querySelectorAll('.mtg-rail__foot > button')]
            .find(b => b.textContent.startsWith('Pick ') && !b.disabled);
          if (pick === undefined) throw new Error('No enabled Pick');
          pick.click();
        })()`);
        await frame();
        expect(await evaluate(`${storage}.transcript.picks['seat-1'].length`)).toBe(index + 1);
        if (index === 16) {
          const before = await evaluate(storage);
          await chrome.client.call('Page.reload', {}, sessionId);
          await wait("document.body.innerText.includes('Pack 2 · Pick 4')");
          expect(await evaluate(storage)).toEqual(before);
        }
      }
    } finally {
      if (targetId !== '' && sessionId !== '') await cleanupTarget(chrome.client, targetId, sessionId);
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
      await rm(userData, { recursive: true, force: true });
    }
  },
  180_000,
);
