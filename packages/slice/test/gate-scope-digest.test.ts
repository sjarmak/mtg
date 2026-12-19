import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { git } from '../tools/gate/git';
import { reviewScopeDigest } from '../tools/gate/scope-digest';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'scope-digest-'));
  roots.push(root);
  git(['init', '--template='], root);
  write(root, files);
  return root;
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(['add', '-A'], root);
  git(['-c', 'user.name=T', '-c', 'user.email=t@example.org', 'commit', '--no-gpg-sign', '-qm', 'c'], root);
}

const LAYOUT = {
  'package.json': '{}',
  'packages/kernel/src/index.ts': 'export const k = 1;',
  'packages/kernel/src/unused.ts': 'export const u = 1;',
  'packages/cube/src/index.ts': "import { k } from '@mtg/kernel';\nexport const c = k;",
  'packages/cube/test/cube.test.ts': "import { c } from '../src/index';\nvoid c;",
  'packages/ui/src/index.ts': 'export const ui = 1;',
  'packages/sim/src/greedy-bot.ts': 'export const bot = 1;',
  'packages/sim/src/profile.json': '{}',
  'packages/draft/src/index.ts': "import profile from './p.json';\nvoid profile;",
  'packages/draft/src/p.json': '{}',
  'packages/compiler/src/index.ts': 'export const d = 1;',
};

const digest = (root: string): string | undefined =>
  reviewScopeDigest(['packages/cube/src/index.ts'], ['packages/cube/test/cube.test.ts'], root);

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('review scope digest', () => {
  it('ignores commits in packages the selected tests cannot reach', () => {
    const root = repo(LAYOUT);
    const before = digest(root);
    write(root, { 'packages/ui/src/index.ts': 'export const ui = 2;' });
    write(root, { 'packages/compiler/src/index.ts': 'export const d = 2;' });
    expect(digest(root)).toBe(before);
  });

  it('changes when a package the tests import changes', () => {
    const root = repo(LAYOUT);
    const before = digest(root);
    write(root, { 'packages/kernel/src/index.ts': 'export const k = 2;' });
    expect(digest(root)).not.toBe(before);
  });

  it('follows an aliased subpath import into the package it names', () => {
    const root = repo({
      ...LAYOUT,
      'packages/cube/src/index.ts': "import { bot } from '@mtg/sim/bot';\nexport const c = bot;",
      'packages/sim/src/deep.ts': "export { b } from './greedy-bot';",
    });
    const before = digest(root);
    write(root, { 'packages/sim/src/greedy-bot.ts': 'export const bot = 2;' });
    expect(digest(root)).not.toBe(before);
  });

  it('follows a JSON import and a package named only in test text', () => {
    const root = repo({
      ...LAYOUT,
      'packages/cube/src/index.ts': "import '../../draft/src/index';\nexport const c = 1;",
      'packages/cube/test/cube.test.ts': "readFileSync('packages/ui/src/index.ts');",
    });
    const before = digest(root);
    write(root, { 'packages/draft/src/p.json': '{"a":1}' });
    const afterJson = digest(root);
    expect(afterJson).not.toBe(before);
    write(root, { 'packages/ui/src/index.ts': 'export const ui = 3;' });
    expect(digest(root)).not.toBe(afterJson);
  });

  it('skips a mentioned package that does not exist at the revision', () => {
    const root = repo({
      ...LAYOUT,
      'packages/cube/test/cube.test.ts': "readFileSync('packages/ghost/x');",
    });
    mkdirSync(join(root, 'packages/ghost'), { recursive: true });
    expect(digest(root)).toMatch(/^[0-9a-f]{40}$/);
  });

  it('treats a built packages path as reading every package', () => {
    const root = repo({
      ...LAYOUT,
      'packages/cube/test/cube.test.ts': "readFileSync(join('packages', name));",
    });
    const before = digest(root);
    write(root, { 'packages/ui/src/index.ts': 'export const ui = 9;' });
    expect(digest(root)).not.toBe(before);
  });

  it('counts a sibling package read through a relative URL', () => {
    const root = repo({
      ...LAYOUT,
      'packages/cube/test/cube.test.ts': "new URL('../../ui/src/index.ts', import.meta.url);",
    });
    const before = digest(root);
    write(root, { 'packages/ui/src/index.ts': 'export const ui = 7;' });
    expect(digest(root)).not.toBe(before);
  });

  it('changes when a root file outside packages changes', () => {
    const root = repo(LAYOUT);
    const before = digest(root);
    write(root, { 'package.json': '{"a":1}' });
    expect(digest(root)).not.toBe(before);
  });

  it('refuses to bound a change outside packages and docs', () => {
    const root = repo(LAYOUT);
    expect(reviewScopeDigest(['tools/x.ts'], [], root)).toBeUndefined();
  });
});
