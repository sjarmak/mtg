import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { forgeNeedingTests, groupPatterns, memoryWorkerCount } from '../tools/test-load/forge-split';
import type { GateOutcomeFile } from '../tools/gate/outcome-reporter';
import { mergeOutcomes, runTestGroups } from '../tools/gate/split-run';

const dirs: string[] = [];
const FLAG = 'MTG_REQUIRE_FORGE_BRIDGE';

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gate-split-'));
  dirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const outcome = (part: Partial<GateOutcomeFile>): GateOutcomeFile => ({
  reporting: 'complete',
  redFiles: [],
  timeoutOnlyFiles: [],
  selectedTestFiles: [],
  passedTestFiles: [],
  load: null,
  ...part,
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('forgeNeedingTests', () => {
  it('finds tests that reach a flag through imports or a spawned probe, and nothing else', () => {
    const root = tree({
      'packages/a/test/direct.test.ts': `process.env['${FLAG}'];`,
      'packages/a/test/viaSupport.test.ts': "import './support/s';",
      'packages/a/test/support/s.ts': "import './deep';",
      'packages/a/test/support/deep.ts': `export const r = process.env.${FLAG};`,
      'packages/a/test/spawns.test.ts': "run('probe-run.ts');",
      'packages/a/tools/probe-run.ts': `process.env.${FLAG};`,
      'packages/a/test/plain.test.ts': "import { x } from '../src/x';",
      'packages/a/src/x.ts': 'export const x = 1;',
      'packages/slice/tools/gate/cli.ts': `const f = '${FLAG}';`,
      'packages/b/test/mentionsPlumbing.test.ts': "import '../../slice/tools/gate/cli';",
    });
    expect(forgeNeedingTests(root)).toEqual([
      'packages/a/test/direct.test.ts',
      'packages/a/test/spawns.test.ts',
      'packages/a/test/viaSupport.test.ts',
    ]);
  });
});

describe('groupPatterns', () => {
  const list = () => ['a.test.ts'];
  it('excludes the Forge files in the parallel group and includes only them in the Forge group', () => {
    const env = { MTG_GATE_FORGE_LIST: 'x' };
    expect(groupPatterns({ ...env, MTG_GATE_GROUP: 'parallel' }, list)).toEqual({ exclude: ['a.test.ts'] });
    expect(groupPatterns({ ...env, MTG_GATE_GROUP: 'forge' }, list)).toEqual({
      include: ['a.test.ts'],
      exclude: [],
    });
    expect(groupPatterns({}, list)).toEqual({ exclude: [] });
  });
  it('refuses an unknown group and a missing list', () => {
    expect(() => groupPatterns({ MTG_GATE_GROUP: 'both', MTG_GATE_FORGE_LIST: 'x' }, list)).toThrow(
      /parallel or forge/,
    );
    expect(() => groupPatterns({ MTG_GATE_GROUP: 'forge' }, list)).toThrow(/MTG_GATE_FORGE_LIST/);
  });
});

describe('memoryWorkerCount', () => {
  const kib = (gib: number) => gib * 1024 * 1024;
  it('is bounded by memory above the reserve, by cores minus one, and by the sharers', () => {
    expect(memoryWorkerCount({ cores: 16, memAvailableKiB: kib(62), sharers: 1 })).toBe(15);
    expect(memoryWorkerCount({ cores: 16, memAvailableKiB: kib(20), sharers: 1 })).toBe(8);
    expect(memoryWorkerCount({ cores: 16, memAvailableKiB: kib(62), sharers: 3 })).toBe(5);
    expect(memoryWorkerCount({ cores: 16, memAvailableKiB: kib(4), sharers: 1 })).toBe(1);
  });
});

describe('mergeOutcomes', () => {
  it('unions files and carries the first incomplete reporting status', () => {
    const merged = mergeOutcomes([
      outcome({ redFiles: ['a'], selectedTestFiles: ['b', 'a'], passedTestFiles: ['b'] }),
      outcome({ reporting: 'interrupted', redFiles: ['a', 'c'], selectedTestFiles: ['c'] }),
    ]);
    expect(merged.reporting).toBe('interrupted');
    expect(merged.redFiles).toEqual(['a', 'c']);
    expect(merged.selectedTestFiles).toEqual(['a', 'b', 'c']);
  });
});

describe('runTestGroups', () => {
  const root = () => tree({});
  const fake =
    (calls: NodeJS.ProcessEnv[], status = 0, skipWrite?: string) =>
    (_: readonly string[], env: NodeJS.ProcessEnv) => {
      calls.push(env);
      if (env.MTG_GATE_GROUP !== skipWrite) {
        writeFileSync(
          env.MTG_GATE_OUTCOME!,
          JSON.stringify(outcome({ selectedTestFiles: [env.MTG_GATE_GROUP ?? 'single'] })),
        );
      }
      return { status: env.MTG_GATE_GROUP === 'forge' ? status : 0, error: undefined };
    };

  it('runs once, unchanged, when no Forge flag is set', () => {
    const scratch = root();
    const calls: NodeJS.ProcessEnv[] = [];
    const outcomePath = join(scratch, 'o.json');
    runTestGroups({
      command: ['x'],
      env: {},
      outcomePath,
      scratch,
      root: scratch,
      run: fake(calls),
      forgeFiles: [],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.MTG_GATE_GROUP).toBeUndefined();
  });

  it('runs the parallel group without the flags, then the Forge group with them, and merges one outcome', () => {
    const scratch = root();
    const calls: NodeJS.ProcessEnv[] = [];
    const outcomePath = join(scratch, 'o.json');
    const result = runTestGroups({
      command: ['x'],
      env: { [FLAG]: '1' },
      outcomePath,
      scratch,
      root: scratch,
      run: fake(calls, 1),
      forgeFiles: ['f.test.ts'],
    });
    expect(calls.map((env) => env.MTG_GATE_GROUP)).toEqual(['parallel', 'forge']);
    expect(calls[0]![FLAG]).toBeUndefined();
    expect(calls[1]![FLAG]).toBe('1');
    expect(JSON.parse(readFileSync(join(scratch, 'forge-files.json'), 'utf8'))).toEqual(['f.test.ts']);
    expect(JSON.parse(readFileSync(outcomePath, 'utf8')).selectedTestFiles).toEqual(['forge', 'parallel']);
    expect(result.status).toBe(1);
  });

  it('writes no merged outcome and fails when a group leaves none', () => {
    const scratch = root();
    const outcomePath = join(scratch, 'o.json');
    const result = runTestGroups({
      command: ['x'],
      env: { [FLAG]: '1' },
      outcomePath,
      scratch,
      root: scratch,
      run: fake([], 0, 'forge'),
      forgeFiles: ['f.test.ts'],
    });
    expect(existsSync(outcomePath)).toBe(false);
    expect(result.status).toBe(1);
  });
});

describe('forge flag guard', () => {
  const guard = join(process.cwd(), 'packages/slice/tools/test-load/forge-flag-guard-setup.ts');
  const probe = (code: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', '-e', `import ${JSON.stringify(guard)};\n${code}`], {
      encoding: 'utf8',
      env: { ...process.env, MTG_REQUIRE_FORGE_BRIDGE: '1' },
    });

  it('fails a read of a Forge flag and names the missed classification', () => {
    const result = probe("console.log(process.env['MTG_REQUIRE_FORGE_BRIDGE']);");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/forgeNeedingTests missed it/);
  });

  it('still lets a test write, read, delete and spread other variables', () => {
    const result = probe(
      "process.env.GUARD_X = 'a'; const ok = process.env.GUARD_X === 'a' && 'GUARD_X' in process.env && Object.keys(process.env).includes('GUARD_X'); delete process.env.GUARD_X; console.log(ok && process.env.GUARD_X === undefined);",
    );
    expect(result.stdout.trim()).toBe('true');
  });
});

describe('the browser project under a group', () => {
  it('takes only the browser files of the Forge list, so no unit file runs twice', () => {
    const config = readFileSync(join(process.cwd(), 'vitest.config.ts'), 'utf8');
    expect(config).toMatch(/GROUP\.include\?\.filter\(\(file\) => file\.endsWith\('\.browser\.test\.ts'\)\)/);
  });
});

describe('group variables and child vitest runs', () => {
  it('drops the group variables once read, so a test that spawns vitest gets an ungrouped child', () => {
    const config = readFileSync(join(process.cwd(), 'vitest.config.ts'), 'utf8');
    expect(config).toMatch(/delete process\.env\.MTG_GATE_GROUP;/);
    expect(config).toMatch(/delete process\.env\.MTG_GATE_FORGE_LIST;/);
  });
});
