import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { routeFailures } from '../tools/gate/route-failures';

it('routes each failing file to the thread named in its newest commit and skips passes', () => {
  const root = mkdtempSync(join(tmpdir(), 'route-'));
  try {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e.org', ...args], { cwd: root });
    git('init', '-q', '--template=');
    for (const [file, message] of [
      ['a.ts', 'one\n\nAmp-Thread-ID: https://ampcode.com/threads/T-aaaa-1'],
      ['b.ts', 'two'],
      ['c.ts', 'three\n\nAmp-Thread-ID: https://ampcode.com/threads/T-cccc-3'],
    ] as const) {
      writeFileSync(join(root, file), file);
      git('add', file);
      git('commit', '-q', '--no-gpg-sign', '-m', message);
    }
    const report = {
      testResults: ['a.ts', 'b.ts', 'c.ts'].map((name) => ({
        name: join(root, name),
        status: name === 'c.ts' ? 'passed' : 'failed',
      })),
    };
    expect([...routeFailures(root, report)]).toEqual([
      ['T-aaaa-1', ['a.ts']],
      ['unowned', ['b.ts']],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
