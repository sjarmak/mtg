// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import type { CdpClient } from '../support/chrome';
import { livePage } from '../support/live-page';

const entry = fileURLToPath(new URL('./opening-touch-live-entry.ts', import.meta.url));

async function evaluate(client: CdpClient, sid: string, expression: string): Promise<unknown> {
  const out = await client.call(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sid,
  );
  if (out['exceptionDetails'] !== undefined) throw new Error(JSON.stringify(out['exceptionDetails']));
  return (out['result'] as { readonly value?: unknown }).value;
}

async function tap(client: CdpClient, sid: string, label: string, count = 1): Promise<void> {
  const point = (await evaluate(
    client,
    sid,
    `(async () => {
      const label = ${JSON.stringify(label)};
      for (let until = performance.now() + 3000; performance.now() < until;) {
        await new Promise(requestAnimationFrame);
        const button = [...document.querySelectorAll('button')].find(b =>
          (b.getAttribute('aria-label') ?? b.textContent.trim()) === label && !b.disabled);
        if (!button) continue;
        button.scrollIntoView({ block: 'nearest' });
        const r = button.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (button.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      throw new Error('No tappable button: ' + label);
    })()`,
  )) as { readonly x: number; readonly y: number };
  for (let index = 0; index < count; index++) {
    await client.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] }, sid);
    await client.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sid);
  }
}

browserIt(
  'fits the die roll and submits opening choices once without expanding the side panel',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-opening-touch-'));
    let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
    try {
      const file = join(dir, 'opening.html');
      await writeFile(file, await livePage(entry, 'Opening choices'));
      chrome = await launchChrome(join(dir, 'chrome'));
      const { client } = chrome;
      for (const [width, height] of [
        [844, 390],
        [390, 844],
      ] as const) {
        for (const [start, hand, moves] of [
          ['Play first', 'Keep this hand', ['play', 'keep']],
          ['Play second', 'Mulligan', ['draw', 'mulligan']],
        ] as const) {
          const target = await client.call('Target.createTarget', { url: 'about:blank' });
          const targetId = String(target['targetId']);
          const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
          const sid = String(attached['sessionId']);
          try {
            await client.call(
              'Emulation.setDeviceMetricsOverride',
              { width, height, deviceScaleFactor: 1, mobile: true },
              sid,
            );
            await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sid);
            await client.call('Page.navigate', { url: pathToFileURL(file).href }, sid);
            await evaluate(
              client,
              sid,
              `new Promise(resolve => {
              const check = () => document.querySelector('.mtg-play-route > button') ? resolve(true) : requestAnimationFrame(check);
              check();
            })`,
            );
            expect(
              await evaluate(
                client,
                sid,
                `(() => {
              const main = document.querySelector('.mtg-shell__main');
              main.scrollTop = 250;
              const before = main.scrollTop;
              main.querySelector('button').click();
              return before;
            })()`,
              ),
            ).toBe(250);
            expect(
              await evaluate(
                client,
                sid,
                `new Promise(resolve => {
              const check = () => document.querySelector('.mtg-board')
                ? resolve(document.querySelector('.mtg-shell__main').scrollTop)
                : requestAnimationFrame(check);
              check();
            })`,
              ),
              'entering the table clears the retained lobby offset',
            ).toBe(0);
            expect(
              await evaluate(
                client,
                sid,
                `[innerWidth, innerHeight, matchMedia('(pointer: coarse)').matches]`,
              ),
            ).toEqual([width, height, true]);
            expect(
              await evaluate(
                client,
                sid,
                `[...document.querySelectorAll('.mtg-opening-roll h2, .mtg-d20-stage, .mtg-opening-roll__name, .mtg-opening-roll button')].every(el => {
                const bounds = el.getBoundingClientRect();
                return bounds.top >= 0 && bounds.bottom <= innerHeight && bounds.left >= 0 && bounds.right <= innerWidth;
              })`,
              ),
              `${String(width)}×${String(height)}: opening roll content fits without scrolling`,
            ).toBe(true);
            expect(
              await evaluate(
                client,
                sid,
                `Promise.all([...document.querySelectorAll('.mtg-d20-stage img')].map(img => img.decode())).then(images => images.length)`,
              ),
              'both dice are already decoded on the ready screen',
            ).toBe(2);
            const visibleValues = `[...document.querySelectorAll('.mtg-d20__pip')]
              .filter(pip => Number(getComputedStyle(pip).opacity) > 0).map(pip => pip.textContent)`;
            expect(
              await evaluate(client, sid, visibleValues),
              'no result is visible before the roll',
            ).toEqual([]);
            await tap(client, sid, 'Roll for first');
            if (start === 'Play second') {
              await tap(client, sid, 'Skip the roll');
            } else {
              const frames = (await evaluate(
                client,
                sid,
                `new Promise(resolve => {
                  const dialog = document.querySelector('.mtg-opening-roll');
                  const stages = [...dialog.querySelectorAll('.mtg-d20-stage')];
                  const center = stages.map(die => die.getBoundingClientRect().x);
                  const transforms = new Set();
                  let displacement = 0;
                  let landingSamples = 0;
                  let blankSamples = 0;
                  const started = performance.now();
                  function sample() {
                    const elapsed = performance.now() - started;
                    if (dialog.dataset.phase !== 'rolling' || elapsed > 4000) {
                      resolve({ transforms: transforms.size, displacement, elapsed, landingSamples, blankSamples });
                      return;
                    }
                    stages.forEach((die, i) => {
                      const bounds = die.getBoundingClientRect();
                      displacement = Math.max(displacement, Math.abs(bounds.x - center[i]));
                      const strip = die.querySelector('img');
                      const frame = Math.round((bounds.x - strip.getBoundingClientRect().x) / bounds.width);
                      if (frame >= strip.naturalWidth / strip.naturalHeight - 3) {
                        landingSamples++;
                        const pip = die.querySelector('.mtg-d20__pip');
                        if (!pip || Number(getComputedStyle(pip).opacity) < 0.99) blankSamples++;
                      }
                    });
                    transforms.add(getComputedStyle(stages[0].firstElementChild ?? stages[0]).transform);
                    requestAnimationFrame(sample);
                  }
                  sample();
                })`,
              )) as {
                transforms: number;
                displacement: number;
                elapsed: number;
                landingSamples: number;
                blankSamples: number;
              };
              const { transforms, displacement, elapsed, landingSamples, blankSamples } = frames;
              expect(transforms, 'the die plays multiple tumble frames').toBeGreaterThan(10);
              expect(displacement, 'the die stays in its seat while it tumbles').toBeLessThan(1);
              expect(
                landingSamples,
                'the browser painted landing frames before Begin appeared',
              ).toBeGreaterThan(0);
              expect(blankSamples, 'every landing frame shows its result number').toBe(0);
              expect(elapsed, 'the unskipped roll is not cut short').toBeGreaterThan(1500);
              expect(elapsed, 'the result follows the roll').toBeLessThan(2600);
            }
            expect(
              await evaluate(
                client,
                sid,
                `new Promise(resolve => requestAnimationFrame(() => resolve(${visibleValues})))`,
              ),
              'the displayed faces match the result, including when skipped',
            ).toEqual(['9', '11']);
            await tap(client, sid, 'Begin');
            for (const [index, label] of [start, hand].entries()) {
              await tap(client, sid, label, index === 1 ? 2 : 1);
              const seen = await evaluate(
                client,
                sid,
                `new Promise(resolve => requestAnimationFrame(() => {
                resolve({ moves: globalThis.submitted, sidePanel: document.querySelector('button[aria-label="Side panel"]').getAttribute('aria-expanded') });
              }))`,
              );
              expect(seen, `${String(width)}×${String(height)}: ${label}`).toEqual({
                moves: moves.slice(0, index + 1),
                sidePanel: 'false',
              });
            }
          } finally {
            await cleanupTarget(client, targetId, sid);
          }
        }
      }
    } finally {
      if (chrome !== undefined) await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  90_000,
);
