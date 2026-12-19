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
        [740, 320],
        [390, 844],
        [1024, 768],
        [1440, 900],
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
              { width, height, deviceScaleFactor: width < 1024 ? 3 : 2, mobile: true },
              sid,
            );
            await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sid);
            await client.call('Emulation.setCPUThrottlingRate', { rate: 6 }, sid);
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
            await evaluate(
              client,
              sid,
              `new Promise(resolve => {
                const check = () => document.querySelector('.mtg-opening-roll[data-phase="ready"]')
                  ? resolve(true) : requestAnimationFrame(check);
                check();
              })`,
            );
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
                `[...document.querySelectorAll('.mtg-d20-stage')].every(stage => {
                  const canvas = stage.querySelector('.mtg-d20__canvas');
                  if (!canvas) return false;
                  const rect = canvas.getBoundingClientRect();
                  const stageRect = stage.getBoundingClientRect();
                  const dpr = Math.min(3, Math.max(1, devicePixelRatio));
                  return rect.width <= stageRect.width + 1
                    && canvas.width >= Math.floor(rect.width * dpr) - 1
                    && canvas.height >= Math.floor(rect.height * dpr) - 1;
                })`,
              ),
              'each animated die renders into a DPR-crisp canvas inside its stage bounds',
            ).toBe(true);
            expect(
              await evaluate(
                client,
                sid,
                `document.fonts.load('700 24px "MTG D20 Numerals"', '0123456789')
                  .then(faces => faces.length === 1 && faces[0].status === 'loaded')`,
              ),
              'the die faces use the bundled digit font',
            ).toBe(true);
            const settledValues = `[...document.querySelectorAll('.mtg-d20__pip')]
              .map(pip => pip.textContent).filter(Boolean)`;
            expect(
              await evaluate(client, sid, settledValues),
              'no result is announced before the roll',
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
                  const expected = ['9', '11'];
                  const center = stages.map(die => die.getBoundingClientRect().x);
                  const progresses = new Set();
                  const facesSeen = new Set();
                  let displacement = 0;
                  let landingSamples = 0;
                  let wrongLandingFaceSamples = 0;
                  const started = performance.now();
                  function sample() {
                    const elapsed = performance.now() - started;
                    if (dialog.dataset.phase !== 'rolling' || elapsed > 4000) {
                      resolve({
                        progresses: progresses.size,
                        facesSeen: facesSeen.size,
                        displacement,
                        elapsed,
                        landingSamples,
                        wrongLandingFaceSamples,
                      });
                      return;
                    }
                    stages.forEach((die, i) => {
                      const bounds = die.getBoundingClientRect();
                      displacement = Math.max(displacement, Math.abs(bounds.x - center[i]));
                      const canvas = die.querySelector('.mtg-d20__canvas');
                      if (!canvas) return;
                      const p = Number(canvas.dataset.progress ?? '0');
                      const face = canvas.dataset.frontFace ?? '';
                      if (i === 0) progresses.add(canvas.dataset.progress);
                      facesSeen.add(i + ':' + face);
                      if (p >= 0.9) {
                        landingSamples++;
                        if (face !== expected[i]) wrongLandingFaceSamples++;
                      }
                    });
                    requestAnimationFrame(sample);
                  }
                  sample();
                })`,
              )) as {
                progresses: number;
                facesSeen: number;
                displacement: number;
                elapsed: number;
                landingSamples: number;
                wrongLandingFaceSamples: number;
              };
              const {
                progresses,
                facesSeen,
                displacement,
                elapsed,
                landingSamples,
                wrongLandingFaceSamples,
              } = frames;
              expect(progresses, 'the die plays many smooth continuous frames').toBeGreaterThan(10);
              expect(facesSeen, 'the 3D die tumbles across multiple faces').toBeGreaterThan(4);
              expect(displacement, 'the die stays in its seat while it tumbles').toBeLessThan(1);
              expect(
                landingSamples,
                'the browser painted smooth landing frames before Begin appeared',
              ).toBeGreaterThan(0);
              expect(
                wrongLandingFaceSamples,
                'every landing frame already faces the rolled number with no swap or blink',
              ).toBe(0);
              expect(elapsed, 'the unskipped roll is not cut short').toBeGreaterThan(1500);
              expect(elapsed, 'the result follows the roll').toBeLessThan(2600);
            }
            expect(
              await evaluate(
                client,
                sid,
                `new Promise(resolve => requestAnimationFrame(() => resolve({
                  pips: ${settledValues},
                  faces: [...document.querySelectorAll('.mtg-d20__canvas')].map(c => c.dataset.frontFace),
                })))`,
              ),
              'the rendered 3D faces and accessible values match the result, including when skipped',
            ).toEqual({ pips: ['9', '11'], faces: ['9', '11'] });
            await tap(client, sid, 'Begin');
            expect(
              await evaluate(
                client,
                sid,
                `new Promise(resolve => {
                  const check = () => {
                    const dialog = document.querySelector('.mtg-opening-choice:modal');
                    if (!dialog) return requestAnimationFrame(check);
                    resolve(dialog.contains(document.activeElement)
                      && !dialog.querySelector('.mtg-d20-stage')
                      && [...dialog.querySelectorAll('button')].every(button => {
                        const r = button.getBoundingClientRect();
                        return r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight
                          && r.left >= 0 && r.right <= innerWidth;
                      }));
                  };
                  check();
                })`,
              ),
              'the Forge chooser contains focus and visible touch targets without invented dice',
            ).toBe(true);
            for (const [index, label] of [start, hand].entries()) {
              await tap(client, sid, label, index === 1 ? 2 : 1);
              if (index === 1) {
                expect(
                  await evaluate(
                    client,
                    sid,
                    `new Promise(resolve => {
                      const check = () => document.querySelector('.mtg-opening-choice')
                        ? resolve(document.querySelector('.mtg-opening-choice [role="status"]').textContent)
                        : requestAnimationFrame(check);
                      check();
                    })`,
                  ),
                ).toBe(start === 'Play first' ? 'You play first' : 'Bot plays first');
                await tap(client, sid, 'Begin');
              }
              const seen = await evaluate(
                client,
                sid,
                `new Promise(resolve => requestAnimationFrame(() => {
                resolve({ moves: globalThis.submitted, scrollTop: document.querySelector('.mtg-shell__main').scrollTop, sidePanel: document.querySelector('button[aria-label="Side panel"]').getAttribute('aria-expanded') });
              }))`,
              );
              expect(seen, `${String(width)}×${String(height)}: ${label}`).toEqual({
                moves: moves.slice(0, index + 1),
                scrollTop: 0,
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
