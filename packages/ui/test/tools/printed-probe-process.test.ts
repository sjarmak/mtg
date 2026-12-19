import { expect, it } from 'vitest';
import { runProbeProcess } from '../../tools/printed-probe-process';

it('collects stdout and stderr from a successful child', async () => {
  expect(
    await runProbeProcess(process.execPath, ['-e', 'console.log("out"); console.error("err");'], {
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 2000,
    }),
  ).toMatchObject({ code: 0, stdout: 'out\n', stderr: 'err\n', error: null });
});
it('kills descendants holding the output pipes when the deadline expires', async () => {
  const result = await runProbeProcess(
    process.execPath,
    [
      '-e',
      `
    require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
    setInterval(() => {}, 1000);
  `,
    ],
    { cwd: process.cwd(), env: process.env, timeoutMs: 500 },
  );
  expect(result.error).toMatch(/exceeded/);
  expect(result.code).not.toBe(0);
});
it('lets a timed-out probe reap the detached groups it registered', async () => {
  const result = await runProbeProcess(
    process.execPath,
    [
      '-e',
      `
    const forge = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
    process.on('SIGTERM', () => { process.kill(-forge.pid, 'SIGKILL'); process.exit(143); });
    console.log(forge.pid);
    setInterval(() => {}, 1000);
  `,
    ],
    { cwd: process.cwd(), env: process.env, timeoutMs: 1000 },
  );
  const forgePid = Number(result.stdout.trim());
  const alive = (): boolean => {
    try {
      process.kill(forgePid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const orphaned = alive();
  if (orphaned) process.kill(-forgePid, 'SIGKILL');
  expect(result.error).toMatch(/exceeded/);
  expect(forgePid).toBeGreaterThan(0);
  expect(orphaned).toBe(false);
});
it('reports nonzero exit and spawn errors without claiming success', async () => {
  expect(
    await runProbeProcess(process.execPath, ['-e', 'process.exit(7)'], {
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 2000,
    }),
  ).toMatchObject({ code: 7 });
  expect(
    (
      await runProbeProcess('/absent/probe-command', [], {
        cwd: process.cwd(),
        env: process.env,
        timeoutMs: 2000,
      })
    ).error,
  ).toMatch(/ENOENT/);
});
/**
 * The output-cap test below is about the cap, so its deadline is only a
 * backstop and has to be long enough that the cap always fires first. At
 * 3000ms it did not: measured 2026-11-26 with 48 busy loops on 16 cores, the
 * child node had not started and written its 17 MB in time on 2 of 5 runs, and
 * the deadline's error replaced the cap's. The test states a budget above that
 * deadline rather than taking vitest's 5s default, and a hang still fails.
 */
const OUTPUT_CAP_DEADLINE_MS = 20_000;
const OUTPUT_CAP_BUDGET_MS = 30_000;

it('bounds output and kills a child that exceeds the limit', { timeout: OUTPUT_CAP_BUDGET_MS }, async () => {
  const result = await runProbeProcess(
    process.execPath,
    ['-e', 'process.stdout.write(Buffer.alloc(17 * 1024 * 1024, 120)); setInterval(() => {}, 1000);'],
    { cwd: process.cwd(), env: process.env, timeoutMs: OUTPUT_CAP_DEADLINE_MS },
  );
  expect(result.error).toMatch(/output exceeded/);
  expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(16 * 1024 * 1024);
});
