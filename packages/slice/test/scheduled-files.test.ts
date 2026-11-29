import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createVitest } from 'vitest/node';
import type { TestSpecification, Vitest } from 'vitest/node';
import ScheduledFilesReporter from '../tools/test-load/scheduled-files';
import config from '../../../vitest.config';

const originalExitCode = process.exitCode;
afterEach(() => {
  process.exitCode = originalExitCode;
  vi.restoreAllMocks();
});

let unit: Vitest;
let calibration: Vitest;
let first: TestSpecification;
let later: TestSpecification;
beforeAll(async () => {
  unit = await createVitest('test', { config: false, watch: false, name: 'unit', reporters: [] });
  calibration = await createVitest('test', {
    config: false,
    watch: false,
    name: 'calibration',
    reporters: [],
  });
  first = unit.getRootProject().createSpecification('/a.test.ts');
  later = calibration.getRootProject().createSpecification('/a.test.ts');
});
afterAll(async () => {
  await unit?.close();
  await calibration?.close();
});

it('rejects an entire scheduled group missing after a reporting timeout', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reporter = new ScheduledFilesReporter();
  await reporter.onTestRunStart([first, later]);
  process.exitCode = 0;
  reporter.onTestRunEnd([{ id: first.taskId }]);
  expect(process.exitCode).toBe(1);
  expect(log).toHaveBeenCalledWith(expect.stringContaining(later.taskId));
});

it('accepts every planned identity, including the same path in separate projects', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reporter = new ScheduledFilesReporter();
  await reporter.onTestRunStart([first, later]);
  process.exitCode = 0;
  reporter.onTestRunEnd([{ id: first.taskId }, { id: later.taskId }]);
  expect(process.exitCode).toBe(0);
  expect(log).not.toHaveBeenCalled();
});

it('resets the plan between watch runs and preserves an existing failure code', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reporter = new ScheduledFilesReporter();
  await reporter.onTestRunStart([first, later]);
  await reporter.onTestRunStart([first]);
  process.exitCode = 7;
  reporter.onTestRunEnd([{ id: first.taskId }]);
  expect(process.exitCode).toBe(7);
  reporter.onTestRunEnd([]);
  expect(process.exitCode).toBe(7);
});

it('leaves empty plans alone and runs after any exit-code-clearing reporter', async () => {
  const reporter = new ScheduledFilesReporter();
  process.exitCode = 0;
  await reporter.onTestRunStart([]);
  reporter.onTestRunEnd([]);
  expect(process.exitCode).toBe(0);
  const reporters = (config as { test: { reporters: string[] } }).test.reporters;
  expect(reporters.at(-1)).toBe('./packages/slice/tools/test-load/scheduled-files.ts');
});

it('accounts only for the selected shard, but still rejects a lost file inside it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scheduled-shard-'));
  const reporter = new ScheduledFilesReporter();
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const ctx = await createVitest('test', {
    root,
    config: false,
    watch: false,
    shard: '2/3',
    reporters: [reporter],
  });
  try {
    for (let index = 0; index < 7; index++) {
      await writeFile(join(root, `${index}.test.ts`), '');
    }
    const specs = await ctx.globTestSpecifications();
    const selected = await new ctx.config.sequence.sequencer(ctx).shard(specs);
    expect(selected).toHaveLength(3);
    reporter.onInit(ctx);
    await reporter.onTestRunStart(specs);
    process.exitCode = 0;
    reporter.onTestRunEnd(selected.map((spec) => ({ id: spec.taskId })));
    expect(process.exitCode).toBe(0);
    expect(log).not.toHaveBeenCalled();
    reporter.onTestRunEnd(selected.slice(1).map((spec) => ({ id: spec.taskId })));
    expect(process.exitCode).toBe(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('never reported (1)'));
  } finally {
    await ctx.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
