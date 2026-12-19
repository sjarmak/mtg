import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const ARCHIVE_USE =
  /cardsfolder\.zip|forge\/dist\/res|forge\/dist['"`/]|tokenscripts|forge-install|\.\.\/forge\/dist/;
const RELATIVE_IMPORT = /(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g;
const SHARED_KIT = /native-promotion\/(?:kit|shard-\d+)\.ts$/;
const SUFFIXES = ['', '.ts', '.tsx', '/index.ts'];

function resolveRelative(root: string, from: string, specifier: string): string | undefined {
  const base = normalize(join(dirname(from), specifier)).replace(/\.js$/, '');
  return SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (path) => /\.tsx?$/.test(path) && existsSync(join(root, path)),
  );
}

/**
 * Test files whose relative import closure reads the Forge card archive or its
 * scripts. They are legacy: native heads do not run them and the nightly verdict
 * ignores them. The files stay in the tree.
 */
export function legacyForgeArchiveTests(root: string): string[] {
  const memo = new Map<string, boolean>();
  const reaches = (file: string, seen: Set<string>): boolean => {
    const known = memo.get(file);
    if (known !== undefined) return known;
    if (seen.has(file)) return false;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    let hit = !SHARED_KIT.test(file) && ARCHIVE_USE.test(text);
    for (const match of text.matchAll(RELATIVE_IMPORT)) {
      if (hit) break;
      const target = resolveRelative(root, file, match[1]!);
      if (target !== undefined && !SHARED_KIT.test(target) && reaches(target, seen)) hit = true;
    }
    memo.set(file, hit);
    return hit;
  };
  return globSync('packages/*/test/**/*.test.{ts,tsx}', { cwd: root })
    .filter((test) => !test.startsWith('packages/forge-export/') && reaches(test, new Set()))
    .sort();
}

if (process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  process.stdout.write(`${legacyForgeArchiveTests(process.cwd()).join('\n')}\n`);
}
