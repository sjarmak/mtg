// @vitest-environment node
/**
 * Real-Chrome latency regression test for crowded boards (#507).
 *
 * Drives a deterministic 24-permanent board (12 permanents a side, defeated
 * piling so every permanent draws its own face) through a removal spell and a
 * combat declaration at desktop (1440x900), iPad (1024x768), and phone
 * landscape (844x390), checking both end-to-end game progression and Chromium
 * `Performance.getMetrics` layout/style/action-to-paint budgets.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./crowded-board-perf-entry.ts', import.meta.url));

interface MetricsMap {
  readonly LayoutCount: number;
  readonly LayoutDuration: number;
  readonly RecalcStyleCount: number;
  readonly RecalcStyleDuration: number;
  readonly ScriptDuration: number;
  readonly TaskDuration: number;
  readonly nodeCount: number;
}

interface ActionTiming {
  readonly label: string;
  readonly actionToPaintMs: number;
  readonly engineMs: number;
  readonly layoutCount: number;
  readonly layoutMs: number;
  readonly recalcStyleCount: number;
  readonly recalcStyleMs: number;
  readonly scriptMs: number;
  readonly taskMs: number;
  readonly nodes: number;
}

async function readMetrics(
  client: Awaited<ReturnType<typeof launchChrome>>['client'],
  session: string,
): Promise<MetricsMap> {
  const res = await client.call('Performance.getMetrics', {}, session, 10_000);
  const metrics = res['metrics'] as readonly { readonly name: string; readonly value: number }[];
  const map: Record<string, number> = {};
  for (const m of metrics) map[m.name.toLowerCase()] = m.value;
  return {
    LayoutCount: map['layoutcount'] ?? 0,
    LayoutDuration: (map['layoutduration'] ?? 0) * 1000,
    RecalcStyleCount: map['recalcstylecount'] ?? 0,
    RecalcStyleDuration: (map['recalcstyleduration'] ?? 0) * 1000,
    ScriptDuration: (map['scriptduration'] ?? 0) * 1000,
    TaskDuration: (map['taskduration'] ?? 0) * 1000,
    nodeCount: map['nodes'] ?? 0,
  };
}

function diffMetrics(
  before: MetricsMap,
  after: MetricsMap,
  label: string,
  actionToPaintMs: number,
  engineMs: number,
): ActionTiming {
  return {
    label,
    actionToPaintMs: Math.round(actionToPaintMs * 100) / 100,
    engineMs: Math.round(engineMs * 100) / 100,
    layoutCount: after.LayoutCount - before.LayoutCount,
    layoutMs: Math.round((after.LayoutDuration - before.LayoutDuration) * 100) / 100,
    recalcStyleCount: after.RecalcStyleCount - before.RecalcStyleCount,
    recalcStyleMs: Math.round((after.RecalcStyleDuration - before.RecalcStyleDuration) * 100) / 100,
    scriptMs: Math.round((after.ScriptDuration - before.ScriptDuration) * 100) / 100,
    taskMs: Math.round((after.TaskDuration - before.TaskDuration) * 100) / 100,
    nodes: after.nodeCount,
  };
}

describe('crowded-board action latency (#507)', () => {
  browserIt(
    'keeps removal and combat actions responsive across desktop, iPad, and phone landscape',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-crowded-perf-'));
      const file = join(directory, 'index.html');
      await writeFile(file, await livePage(ENTRY, 'crowded-board-perf'), 'utf8');
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const runScenario = async (opts: {
          readonly name: string;
          readonly mode: 'removal' | 'combat';
          readonly width: number;
          readonly height: number;
          readonly coarse: boolean;
          readonly reducedMotion: boolean;
          readonly openLog?: boolean;
        }): Promise<readonly ActionTiming[]> => {
          const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
          const targetId = String(target['targetId']);
          const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
          const session = String(attached['sessionId']);
          const evalJs = async <T>(expression: string): Promise<T> => {
            const result = await chrome.client.call(
              'Runtime.evaluate',
              { expression, returnByValue: true, awaitPromise: true },
              session,
              15_000,
            );
            if (result['exceptionDetails'] !== undefined) {
              throw new Error(`Eval failed: ${JSON.stringify(result['exceptionDetails'])}`);
            }
            return (result['result'] as { readonly value: T }).value;
          };

          await chrome.client.call('Page.enable', {}, session);
          await chrome.client.call('Runtime.enable', {}, session);
          const exceptions = chrome.client.record('Runtime.exceptionThrown');
          await chrome.client.call('Performance.enable', { timeDomain: 'timeTicks' }, session);
          await chrome.client.call(
            'Emulation.setDeviceMetricsOverride',
            { width: opts.width, height: opts.height, mobile: opts.coarse, deviceScaleFactor: 1 },
            session,
          );
          await chrome.client.call(
            'Emulation.setEmulatedMedia',
            {
              features: [
                { name: 'pointer', value: opts.coarse ? 'coarse' : 'fine' },
                { name: 'prefers-reduced-motion', value: opts.reducedMotion ? 'reduce' : 'no-preference' },
              ],
            },
            session,
          );
          if (opts.coarse) {
            await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, session);
          }

          const loaded = chrome.client.record('Page.loadEventFired');
          const url = `${pathToFileURL(file).href}?mode=${opts.mode}`;
          const loadedWait = loaded.next(10_000);
          await chrome.client.call('Page.navigate', { url }, session);
          await loadedWait;
          loaded.stop();
          exceptions.stop();
          expect(exceptions.events, `${opts.name}: page exceptions`).toHaveLength(0);

          await evalJs<boolean>(`new Promise((resolve, reject) => {
            const deadline = Date.now() + 5000;
            const check = () => {
              if (document.querySelectorAll('.mtg-board__side').length === 2) {
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
              } else if (Date.now() > deadline) {
                reject(new Error('No board mounted'));
              } else {
                setTimeout(check, 20);
              }
            };
            check();
          })`);

          if (opts.openLog) {
            await evalJs<void>(`(async () => {
              const btn = document.querySelector('button[aria-label^="Game log"]');
              if (btn && btn.getAttribute('aria-expanded') === 'false') btn.click();
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            })()`);
          }

          const measureAction = async (label: string, clickExpr: string): Promise<ActionTiming> => {
            await evalJs<void>(`new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))`);
            const before = await readMetrics(chrome.client, session);
            const result = await evalJs<{
              readonly elapsedMs: number;
              readonly engineMs: number;
            }>(`(async () => {
              window.__mtgPerf.lastEngineMs = 0;
              const t0 = performance.now();
              ${clickExpr}
              await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
              const elapsedMs = performance.now() - t0;
              return { elapsedMs, engineMs: window.__mtgPerf.lastEngineMs };
            })()`);
            const after = await readMetrics(chrome.client, session);
            return diffMetrics(before, after, label, result.elapsedMs, result.engineMs);
          };

          const timings: ActionTiming[] = [];

          if (opts.mode === 'removal') {
            timings.push(
              await measureAction(
                '1. click Lightning Lash in hand',
                `const handCards = [...document.querySelectorAll(".mtg-slot[data-slot='hand'] .mtg-card")];
                 const lash = handCards.find((el) => (el.getAttribute('aria-label') || el.textContent || '').includes('Lightning Lash'));
                 if (!lash) throw new Error('Lightning Lash not found in hand');
                 lash.click();`,
              ),
            );
            const needsCastClick = await evalJs<boolean>(`Boolean(
              [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith('Cast'))
            )`);
            if (needsCastClick) {
              timings.push(
                await measureAction(
                  '1b. click Cast button',
                  `const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith('Cast'));
                   btn.click();`,
                ),
              );
            }
            timings.push(
              await measureAction(
                '2. target opponent creature',
                `const oppCards = [...document.querySelectorAll(".mtg-board__side[data-seat='opponent'] .mtg-board__spells .mtg-card")];
                 const targetCard = oppCards.find((el) => !el.disabled) || oppCards[0];
                 if (!targetCard) throw new Error('Opponent creature not found');
                 targetCard.click();`,
              ),
            );
            const hasConfirm = await evalJs<boolean>(`Boolean(
              [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith('Cast ') || (b.textContent || '').trim() === 'Confirm')
            )`);
            if (hasConfirm) {
              timings.push(
                await measureAction(
                  '2b. confirm cast',
                  `const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith('Cast ') || (b.textContent || '').trim() === 'Confirm');
                   btn.click();`,
                ),
              );
            }
            const hasPass = await evalJs<boolean>(
              `Boolean(document.querySelector('.mtg-pass, button[data-pass]')) || Boolean([...document.querySelectorAll('button')].find((b) => /^Pass/.test((b.textContent || '').trim())))`,
            );
            if (hasPass) {
              timings.push(
                await measureAction(
                  '3. pass priority (resolve removal)',
                  `const btn = document.querySelector('.mtg-pass, button[data-pass]') || [...document.querySelectorAll('button')].find((b) => /^Pass/.test((b.textContent || '').trim()));
                   btn.click();`,
                ),
              );
            }
          } else {
            for (let i = 0; i < 4; i += 1) {
              timings.push(
                await measureAction(
                  `toggle attacker ${String(i + 1)}`,
                  `const cards = [...document.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-board__spells .mtg-card")];
                   cards[0].click();`,
                ),
              );
            }
            timings.push(
              await measureAction(
                'confirm 4 attackers',
                `const btn = [...document.querySelectorAll('button')].find((b) => /Attack with/.test((b.textContent || '').trim()));
                 if (!btn) throw new Error('Attack confirm button not found');
                 btn.click();`,
              ),
            );
            const inCombat = await evalJs<boolean>(
              `document.querySelectorAll('.mtg-combat__entry').length >= 4`,
            );
            expect(inCombat, `${opts.name}: 4 attackers in combat`).toBe(true);
          }

          console.log(
            `\n=== ${opts.name} (${opts.width}x${opts.height}, reduced=${String(opts.reducedMotion)}) ===`,
          );
          for (const t of timings) {
            console.log(
              `  ${t.label}: total=${t.actionToPaintMs}ms engine=${t.engineMs}ms layout=${t.layoutMs}ms (${t.layoutCount}x) style=${t.recalcStyleMs}ms (${t.recalcStyleCount}x) script=${t.scriptMs}ms task=${t.taskMs}ms nodes=${t.nodes}`,
            );
          }

          // Guard against returning to the pre-fix 40ms layout / 120ms+ style regressions.
          for (const t of timings) {
            expect(t.layoutMs, `${opts.name} / ${t.label}: LayoutDuration`).toBeLessThan(20);
            expect(t.recalcStyleMs, `${opts.name} / ${t.label}: RecalcStyleDuration`).toBeLessThan(85);
            expect(t.actionToPaintMs, `${opts.name} / ${t.label}: action-to-paint`).toBeLessThan(120);
          }

          await chrome.client.call('Target.closeTarget', { targetId });
          return timings;
        };

        await runScenario({
          name: 'desktop-removal-shut-log',
          mode: 'removal',
          width: 1440,
          height: 900,
          coarse: false,
          reducedMotion: true,
        });
        await runScenario({
          name: 'desktop-removal-open-log',
          mode: 'removal',
          width: 1440,
          height: 900,
          coarse: false,
          reducedMotion: true,
          openLog: true,
        });
        await runScenario({
          name: 'desktop-removal-normal-motion',
          mode: 'removal',
          width: 1440,
          height: 900,
          coarse: false,
          reducedMotion: false,
          openLog: true,
        });
        await runScenario({
          name: 'desktop-combat',
          mode: 'combat',
          width: 1440,
          height: 900,
          coarse: false,
          reducedMotion: true,
        });
        await runScenario({
          name: 'ipad-removal',
          mode: 'removal',
          width: 1024,
          height: 768,
          coarse: true,
          reducedMotion: true,
        });
        await runScenario({
          name: 'phone-removal',
          mode: 'removal',
          width: 844,
          height: 390,
          coarse: true,
          reducedMotion: true,
        });
        await runScenario({
          name: 'phone-removal-normal-motion',
          mode: 'removal',
          width: 844,
          height: 390,
          coarse: true,
          reducedMotion: false,
        });
        await runScenario({
          name: 'phone-combat',
          mode: 'combat',
          width: 844,
          height: 390,
          coarse: true,
          reducedMotion: true,
        });
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
