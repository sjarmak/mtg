import { createHash } from 'node:crypto';
import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { git } from './git';

const IMPORT = /(?:from|import|require)\s*\(?\s*['"]([^'"\n]+)['"]/g;
const SOURCE_SUFFIXES = ['', '.ts', '.tsx', '.json', '/index.ts', '/index.tsx'];
const PACKAGE_SPECIFIER = /^@mtg\/([a-z0-9-]+)(\/.*)?$/;
const PACKAGE_MENTION = /(?:@mtg\/|\bpackages\/|(?:\.\.\/)+)([a-z0-9-]+)/g;
const BUILT_PACKAGE_PATH = /['"`]packages['"`]|packages\/\$\{/;
const UNSCOPED_TOP_LEVEL = new Set([
  'packages',
  'src-tauri',
  '.beads',
  '.claude',
  '.codex',
  '.cursor',
  '.impeccable',
  '.gitignore',
]);
const JUNK_ROOT_ENTRY = /DS_Store$|^chrome\.pid$/;

function packageOf(path: string): string | undefined {
  return /^packages\/([^/]+)\//.exec(path)?.[1];
}

function topLevelScoped(line: string): boolean {
  const name = line.split('\t')[1] ?? '';
  return (
    line !== '' && !UNSCOPED_TOP_LEVEL.has(name) && !JUNK_ROOT_ENTRY.test(name) && !/^[^/]+\.md$/.test(name)
  );
}

function resolveImport(root: string, from: string, specifier: string): string[] {
  const named = PACKAGE_SPECIFIER.exec(specifier);
  if (named?.[2] !== undefined) return globSync(`packages/${named[1]}/src/**/*.{ts,tsx}`, { cwd: root });
  const base = named
    ? `packages/${named[1]}/src/index`
    : specifier.startsWith('.')
      ? normalize(join(dirname(from), specifier))
      : undefined;
  if (base === undefined) return [];
  const stripped = base.replace(/\.(?:js|ts)$/, '');
  for (const candidate of [base, stripped]) {
    for (const suffix of SOURCE_SUFFIXES) {
      const path = `${candidate}${suffix}`;
      if (/\.(?:tsx?|json)$/.test(path) && existsSync(join(root, path))) return [path];
    }
  }
  return [];
}

/** Every source file the given files can execute, by static import, and the packages those files belong to. */
export function importClosure(
  root: string,
  entries: readonly string[],
): { files: string[]; packages: string[] } {
  const seen = new Set<string>();
  const mentioned = new Set<string>();
  const queue = entries.filter((path) => existsSync(join(root, path)));
  for (const file of queue) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(IMPORT)) {
      for (const target of resolveImport(root, file, match[1]!)) if (!seen.has(target)) queue.push(target);
    }
    for (const match of text.matchAll(PACKAGE_MENTION)) mentioned.add(match[1]!);
    if (BUILT_PACKAGE_PATH.test(text)) {
      for (const name of readdirSync(join(root, 'packages'))) mentioned.add(name);
    }
  }
  const files = [...seen].sort();
  const owners = [...entries, ...files].flatMap((path) => packageOf(path) ?? []);
  const packages = [...new Set([...owners, ...mentioned])]
    .filter((name) => existsSync(join(root, 'packages', name)))
    .sort();
  return { files, packages };
}

/**
 * A digest of the committed content a scoped review can depend on: every
 * package the import closure of the changed files and selected tests reaches or
 * names in its text, taken whole, and every root path outside `packages/`.
 * `undefined` when a changed path lies outside `packages/` and `docs/`, which
 * no closure bounds.
 */
export function reviewScopeDigest(
  changedFiles: readonly string[],
  selectedTests: readonly string[],
  root: string,
  rev = 'HEAD',
): string | undefined {
  const unbounded = changedFiles.some((path) => packageOf(path) === undefined && !path.startsWith('docs/'));
  if (unbounded) return undefined;
  const { packages } = importClosure(root, [...changedFiles, ...selectedTests]);
  const trees = packages.flatMap((name) => {
    const tree = git(['rev-parse', '-q', '--verify', `${rev}:packages/${name}`], root, true);
    return tree === '' ? [] : [`${name} ${tree}`];
  });
  const loose = git(['ls-tree', rev, 'packages/'], root)
    .split('\n')
    .filter((line) => line.includes(' blob '));
  const topLevel = git(['ls-tree', rev], root).split('\n').filter(topLevelScoped);
  const parts = [...topLevel, ...loose, ...trees];
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 40);
}
