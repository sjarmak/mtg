import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changedFilesFrom, git } from '../tools/gate/git';

describe('the gate reads git output of any size', () => {
  it('returns a listing larger than the default spawnSync buffer', () => {
    const listing = git(['ls-tree', '-r', '--name-only', 'HEAD']);
    expect(Buffer.byteLength(listing)).toBeGreaterThan(1024 * 1024);
  });

  it('names the failed command when git exits non-zero', () => {
    expect(() => git(['rev-parse', '--verify', 'no-such-ref-for-gate-test'])).toThrow(/git rev-parse/);
  });

  it('retains the original proof input when git detects a rename', () => {
    const root = mkdtempSync(join(tmpdir(), 'gate-rename-'));
    const commit = [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.org',
      'commit',
      '--no-gpg-sign',
      '-m',
    ];
    try {
      git(['init', '--template='], root);
      writeFileSync(join(root, 'evidence.json'), '{}');
      git(['add', 'evidence.json'], root);
      git([...commit, 'original'], root);
      git(['mv', 'evidence.json', 'archive.json'], root);
      git([...commit, 'move'], root);
      expect(changedFilesFrom('HEAD^', root)).toEqual(['archive.json', 'evidence.json']);
      expect(changedFilesFrom('HEAD', root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
