import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('reviews every path in a batch larger than the Git buffer and preserves a failing test exit', () => {
  const root = mkdtempSync(join(tmpdir(), 'mtg-ui-review-'));
  try {
    const git = (...args: string[]): string => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout.trim();
    };
    git('init', '--quiet');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'user.name', 'Gate fixture');
    mkdirSync(join(root, 'packages/ui/src'), { recursive: true });
    mkdirSync(join(root, 'packages/ui/test'), { recursive: true });
    writeFileSync(join(root, 'packages/ui/src/selection.ts'), 'export const selection = 0;\n');
    writeFileSync(join(root, 'packages/ui/test/task.test.ts'), "import '../src/selection.ts';\n");
    git('add', 'packages');
    git('commit', '--quiet', '-m', 'fixture baseline');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(root, 'packages/ui/src/selection.ts'), 'export const selection = 1;\n');
    git('add', 'packages');
    const blob = git('hash-object', '-w', '--stdin');
    const paths = Array.from(
      { length: 10_000 },
      (_, at) => `packages/ui/src/${'long-path-segment/'.repeat(6)}file-${String(at).padStart(5, '0')}.ts`,
    );
    expect(Buffer.byteLength(`${paths.join('\n')}\n`)).toBeGreaterThan(1024 * 1024);
    const indexed = spawnSync('git', ['update-index', '--index-info'], {
      cwd: root,
      encoding: 'utf8',
      input: paths.map((path) => `100644 ${blob}\t${path}\n`).join(''),
    });
    expect(indexed.status, indexed.stderr).toBe(0);
    git('commit', '--quiet', '-m', 'UI batch');
    mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
    writeFileSync(
      join(root, 'node_modules/.bin/vitest'),
      '#!/usr/bin/env node\n' +
        "require('node:fs').writeFileSync('invocation.json', JSON.stringify({args:process.argv.slice(2), browser:process.env.MTG_REQUIRE_BROWSER}));\n" +
        'process.exit(17);\n',
      { mode: 0o755 },
    );
    const result = spawnSync(
      process.execPath,
      [resolve('node_modules/tsx/dist/cli.mjs'), resolve('packages/slice/tools/gate/ui-review.ts'), base],
      {
        cwd: root,
        env: { ...process.env, MTG_REQUIRE_BROWSER: '0' },
        encoding: 'utf8',
      },
    );
    expect(result.status, result.stderr).toBe(17);
    expect(result.stdout).toContain('10001 changed files');
    expect(JSON.parse(readFileSync(join(root, 'invocation.json'), 'utf8'))).toEqual({
      args: [
        'related',
        '--run',
        '--passWithNoTests',
        '--project',
        'unit',
        '--project',
        'browser',
        ...[...paths, 'packages/ui/src/selection.ts', 'packages/ui/test/task.test.ts'].sort(),
      ],
      browser: '1',
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
