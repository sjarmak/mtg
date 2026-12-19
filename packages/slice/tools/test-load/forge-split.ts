import { existsSync, globSync, readFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import { freemem } from 'node:os';

export const FORGE_FLAGS = [
  'MTG_REQUIRE_FORGE_BRIDGE',
  'MTG_REQUIRE_FORGE_BOTS',
  'MTG_REQUIRE_PRINTED_NATIVE_SMOKE',
  'MTG_REQUIRE_PRINTED_ADMISSIONS',
] as const;

export type GateGroup = 'parallel' | 'forge';

export interface GroupEnv {
  readonly MTG_GATE_GROUP?: string | undefined;
  readonly MTG_GATE_FORGE_LIST?: string | undefined;
}

const FLAG_PATTERN = new RegExp(FORGE_FLAGS.join('|'));
const RELATIVE_IMPORT = /(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g;
const SUFFIXES = ['', '.ts', '.tsx', '/index.ts'];
const TEST_GLOB = 'packages/*/test/**/*.test.{ts,tsx}';
const FLAG_HOLDER_GLOB = 'packages/*/{test,tools}/**/*.ts';
const PLUMBING = /^packages\/slice\/tools\/(?:gate|test-load)\//;

function resolveRelative(root: string, from: string, specifier: string): string | undefined {
  const base = normalize(join(dirname(from), specifier)).replace(/\.js$/, '');
  return SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (path) => /\.tsx?$/.test(path) && existsSync(join(root, path)),
  );
}

/**
 * The test files that can start the installed Forge bridge: every test whose
 * relative import closure reaches a file naming one of the four opt-in flags,
 * or whose text names such a non-test file (a spawned probe). Over-inclusion
 * only serializes a file; a file left out would run without the flag, which
 * `forgeFlagGuard` turns into a red instead of a silent skip.
 */
export function forgeNeedingTests(root: string): string[] {
  const holders = new Set(
    globSync(FLAG_HOLDER_GLOB, { cwd: root }).filter(
      (path) => !PLUMBING.test(path) && FLAG_PATTERN.test(readFileSync(join(root, path), 'utf8')),
    ),
  );
  const holderBasenames = [...holders]
    .filter((path) => !/\.test\.tsx?$/.test(path))
    .map((path) => basename(path));
  const memo = new Map<string, boolean>();
  const reaches = (file: string, seen: Set<string>): boolean => {
    const known = memo.get(file);
    if (known !== undefined) return known;
    if (holders.has(file)) return true;
    if (seen.has(file)) return false;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(RELATIVE_IMPORT)) {
      const target = resolveRelative(root, file, match[1]!);
      if (target !== undefined && reaches(target, seen)) return true;
    }
    return false;
  };
  return globSync(TEST_GLOB, { cwd: root })
    .filter((test) => {
      const text = readFileSync(join(root, test), 'utf8');
      const needs = reaches(test, new Set()) || holderBasenames.some((name) => text.includes(name));
      memo.set(test, needs);
      return needs;
    })
    .sort();
}

/** Where a vitest project's `include` and `exclude` stand once the gate has split its run. */
export function groupPatterns(
  env: GroupEnv,
  list: (path: string) => string[],
): { include?: string[]; exclude: string[] } {
  const group = env.MTG_GATE_GROUP;
  if (group === undefined || group === '') return { exclude: [] };
  if (group !== 'parallel' && group !== 'forge') {
    throw new Error(`MTG_GATE_GROUP must be parallel or forge, got ${JSON.stringify(group)}`);
  }
  if (env.MTG_GATE_FORGE_LIST === undefined || env.MTG_GATE_FORGE_LIST === '') {
    throw new Error('MTG_GATE_GROUP needs MTG_GATE_FORGE_LIST, the list of Forge-needing test files');
  }
  const files = list(env.MTG_GATE_FORGE_LIST);
  return group === 'parallel' ? { exclude: files } : { include: files, exclude: [] };
}

export const MEMORY_RESERVE_KIB = 8 * 1024 * 1024;
export const MEMORY_PER_WORKER_KIB = 1.5 * 1024 * 1024;

export function memAvailableKiB(): number {
  try {
    const match = /^MemAvailable:\s+(\d+) kB/m.exec(readFileSync('/proc/meminfo', 'utf8'));
    if (match !== null) return Number(match[1]);
  } catch {
    // not Linux: fall through
  }
  return Math.floor(freemem() / 1024);
}

/**
 * Workers for the non-Forge group: what memory can hold above a reserve, never
 * more than vitest's own default, split among the runs sharing the host. The
 * reserve and per-worker figures are assumptions, not measurements.
 */
export function memoryWorkerCount(input: {
  readonly cores: number;
  readonly memAvailableKiB: number;
  readonly sharers: number;
}): number {
  const byMemory = Math.floor((input.memAvailableKiB - MEMORY_RESERVE_KIB) / MEMORY_PER_WORKER_KIB);
  const ceiling = Math.max(1, Math.min(input.cores - 1, byMemory));
  return Math.max(1, Math.floor(ceiling / Math.max(1, input.sharers)));
}
