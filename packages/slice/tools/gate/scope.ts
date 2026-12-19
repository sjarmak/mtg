import { existsSync, globSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { legacyForgeArchiveTests } from '../test-load/legacy-forge-archive';
import { unusedProofModules } from '../../../../tools/native-proof-inputs';

const COVERAGE_PACKAGE = 'packages/coverage-private/';
const PROOF_DIR = 'proof-private/';

const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const COVERAGE_ROOT = escapeRegExp(COVERAGE_PACKAGE);
const COVERAGE_COMPILER_OWNERS = new RegExp(
  `^${COVERAGE_ROOT}(?:(tools|test)/native-(catalog|compiler)|tools/reviewed-regression|data/compiler-reviewed-exceptions)`,
);
const COVERAGE_COMPILER_BATCH = new RegExp(`^${COVERAGE_ROOT}test/native-compiler-[^/]*\\.test\\.ts$`);
const PROOF_DATA = new RegExp(`^(?:${COVERAGE_ROOT}data/)?${escapeRegExp(PROOF_DIR)}(.*\\.json)$`);

export type GateBar = 'full' | 'scoped';

export interface GatePlan {
  readonly bar: GateBar;
  readonly changedFiles: readonly string[];
  readonly reviewTestFiles: readonly string[];
  readonly mergeTestFiles: readonly string[];
}

const VITEST_BINARY = 'node_modules/.bin/vitest';

const FULL_BAR_FILES: readonly RegExp[] = [
  /^package(?:-lock)?\.json$/,
  /^tsconfig(?:\.[^/]+)?\.json$/,
  /^vitest\.config\.[^/]+$/,
  /^(?:eslint|prettier)\.config\.[^/]+$/,
  /^\.(?:eslint|prettier)rc(?:\.[^/]+)?$/,
  /^\.agents\/(?:setup|card-store\.json)$/,
  /^\.agents\/fixtures\/mtgjson-vocabulary-20260809\.json$/,
  /^packages\/data\/tools\/orb-store\.ts$/,
  /^packages\/[^/]+\/package\.json$/,
  /^tools\/native-proof-inputs\.ts$/,
  /^packages\/slice\/tools\/gate(?:\/|$)/,
  /^packages\/slice\/tools\/test-load(?:\/|$)/,
  /^packages\/[^/]+\/test\/(?:helpers|setup)(?:\.[^/]+|\/)/,
];

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

export function isFullBarFile(path: string): boolean {
  return FULL_BAR_FILES.some((pattern) => pattern.test(path));
}

export function barForChangedFiles(changedFiles: readonly string[]): GateBar {
  return changedFiles.some(isFullBarFile) ? 'full' : 'scoped';
}

export const SEEDED_SWEEP = `${COVERAGE_PACKAGE}tools/seeded-sweep.ts`;
export const PRODUCT_VERIFIER = `${COVERAGE_PACKAGE}tools/verify-native-products.ts`;

export function needsProductVerification(paths: readonly string[]): boolean {
  return (
    paths.includes(PRODUCT_VERIFIER) ||
    paths.includes(`${COVERAGE_PACKAGE}data/native-product-sources-v1.json`)
  );
}

export const PINNED_PRODUCT_TESTS: string[] = [];

export function requiredReviewTests(paths: readonly string[]): string[] {
  const shared = paths.some((path) => /^packages\/(engine|dsl)\/src\//.test(path));
  const products = needsProductVerification(paths);
  const native =
    products ||
    shared ||
    paths.some(
      (path) =>
        path.startsWith('packages/kernel/src/') ||
        path.startsWith(`${COVERAGE_PACKAGE}src/native-`) ||
        COVERAGE_COMPILER_OWNERS.test(path) ||
        /^packages\/data\/data\/.*(catalog|printed-formats|constructed-format|limited-format|token-printings).*\.json$/.test(
          path,
        ) ||
        path === 'packages/dsl/data/vocabulary-snapshot.json',
    );
  const wide =
    products ||
    shared ||
    paths.some(
      (path) =>
        path.startsWith('packages/kernel/src/') || path === 'packages/dsl/data/vocabulary-snapshot.json',
    );
  const required: string[] = [];
  if (products) required.push(`${COVERAGE_PACKAGE}test/native-compiler-products.test.ts`);
  if (native)
    required.push(
      `${COVERAGE_PACKAGE}test/native-compiler.test.ts`,
      ...globSync(`${COVERAGE_PACKAGE}test/native-compiler-*.test.ts`),
      ...paths.filter((path) => COVERAGE_COMPILER_BATCH.test(path)),
      ...PINNED_PRODUCT_TESTS,
    );
  if (wide)
    required.push(
      'packages/kernel/test/layers-cr613-independent.test.ts',
      'packages/kernel/test/replacement.test.ts',
      'packages/kernel/test/backend.test.ts',
    );
  return sortedUnique(required);
}

export function gatePlan(
  changedFiles: readonly string[],
  reviewTestFiles: readonly string[],
  mergeTestFiles: readonly string[],
): GatePlan {
  return {
    bar: barForChangedFiles(changedFiles),
    changedFiles: sortedUnique(changedFiles),
    reviewTestFiles: sortedUnique(reviewTestFiles),
    mergeTestFiles: sortedUnique(mergeTestFiles),
  };
}

function nativeScope(root: string, paths: readonly string[]): 'all' | 'release' | 'none' {
  if (
    paths.some(
      (p) => p.startsWith('packages/engine/src/') || p === 'packages/dsl/data/vocabulary-snapshot.json',
    )
  )
    return 'all';
  let scope: 'release' | 'none' = 'none';
  for (const prefix of ['packages/kernel/src/', 'packages/dsl/src/']) {
    const changed = paths.filter((path) => path.startsWith(prefix));
    if (!changed.length) continue;
    const unused = unusedProofModules(join(root, prefix));
    if (changed.some((path) => !unused.has(path.slice(prefix.length)))) return 'all';
    scope = 'release';
  }
  return scope;
}

const COVERAGE_TESTS = `${COVERAGE_PACKAGE}test/`;

function proofReaders(paths: readonly string[], tests: ReadonlySet<string>): Set<string> | undefined {
  const readers = new Set<string>();
  for (const path of paths) {
    const data = PROOF_DATA.exec(path);
    if (!data) continue;
    const family = /^([\w-]+)\/(?:checkpoints|evidence)\.json$/.exec(data[1]!)?.[1];
    if (!family) return;
    const matches = [`${PROOF_DIR}supported-families/`, PROOF_DIR, '', 'native-promotion-']
      .map((prefix) => `${COVERAGE_TESTS}${prefix}${family}.test.ts`)
      .filter((file) => tests.has(file));
    if (!matches.length) return;
    for (const file of matches) readers.add(file);
    readers.add(`${COVERAGE_TESTS}reference-reduced.test.ts`);
  }
  return readers;
}

export function directReaderTestFiles(root: string, changedFiles: readonly string[]): string[] {
  const needles = sortedUnique(changedFiles.flatMap((path) => [path, basename(path)])).filter(
    (needle) => needle !== '',
  );
  if (needles.length === 0) return [];
  const tests = globSync('packages/*/test/**/*.test.{ts,tsx}', { cwd: root });
  const scope = nativeScope(root, changedFiles);
  const readers = proofReaders(changedFiles, new Set(tests));
  return tests
    .filter((path) => {
      if (path.startsWith(COVERAGE_TESTS)) {
        if (scope === 'all' || !readers || readers.has(path)) return true;
        if (
          scope === 'release' &&
          (path.startsWith(`${COVERAGE_TESTS}native-limited-`) ||
            path === `${COVERAGE_TESTS}reference-nonbasic-lands.test.ts`)
        )
          return true;
      }
      const source = readFileSync(`${root}/${path}`, 'utf8');
      if (scope !== 'none' && /\b(nativeLimitedCapabilitySha256|stageNativeLimited)\b/.test(source))
        return true;
      return needles.some((needle) => source.includes(needle));
    })
    .sort();
}

export function relatedTestCommand(
  changedFiles: readonly string[],
  directReaders: readonly string[],
  projects: readonly string[],
): string[] {
  const poolInputs = changedFiles.some((file) => PROOF_DATA.test(file))
    ? [`${COVERAGE_PACKAGE}tools/${PROOF_DIR}supplemental.ts`]
    : [];
  return [
    VITEST_BINARY,
    'related',
    '--run',
    '--passWithNoTests',
    ...projects.flatMap((project) => ['--project', project]),
    ...sortedUnique([...changedFiles, ...directReaders, ...poolInputs]),
  ];
}

function projectFlags(projects: readonly string[]): string[] {
  return projects.flatMap((project) => ['--project', project]);
}

export function changedTestListCommand(baseSha: string, projects: readonly string[]): string[] {
  return [
    VITEST_BINARY,
    'list',
    '--changed',
    baseSha,
    '--filesOnly',
    '--passWithNoTests',
    ...projectFlags(projects),
  ];
}

export function directTestListCommand(testFiles: readonly string[], projects: readonly string[]): string[] {
  return [
    VITEST_BINARY,
    'list',
    '--filesOnly',
    '--passWithNoTests',
    ...projectFlags(projects),
    ...sortedUnique(testFiles),
  ];
}

export function parseListedTestFiles(output: string): string[] {
  return sortedUnique(
    output
      .split('\n')
      .map((line) => line.trim().replace(/^\[[^\]]+\]\s+/, ''))
      .filter((line) => line !== ''),
  );
}

const LINTABLE = /^packages\/.*\.(?:ts|tsx|js|mjs|cjs)$/;
const LINT_CONFIG =
  /^(?:package(?:-lock)?\.json|tsconfig(?:\.[^/]+)?\.json|(?:eslint|prettier)\.config\.[^/]+|\.(?:eslint|prettier)rc(?:\.[^/]+)?|packages\/[^/]+\/package\.json)$/;

/** Lint the changed files; a config change lints the whole tree. `null` means nothing to lint. */
export function lintCommand(changedFiles: readonly string[], root = '.'): string[] | null {
  const eslint = ['node', '--max-old-space-size=8192', './node_modules/eslint/bin/eslint.js'];
  if (changedFiles.some((path) => LINT_CONFIG.test(path))) return [...eslint, 'packages', '--max-warnings=0'];
  const files = sortedUnique(
    changedFiles.filter((path) => LINTABLE.test(path) && existsSync(join(root, path))),
  );
  return files.length === 0 ? null : [...eslint, '--max-warnings=0', ...files];
}

/** Browser tests run only when UI paths change. */
export function reviewProjects(changedFiles: readonly string[]): string[] {
  return changedFiles.some((path) => path.startsWith('packages/ui/') || /\.tsx$/.test(path))
    ? ['unit', 'browser']
    : ['unit'];
}

const HUBS = /^packages\/(?:dsl|kernel|engine)\/src\/|^packages\/dsl\/data\/vocabulary-snapshot\.json$/;

/**
 * The review stage's test command. `vitest related` follows imports, and every
 * suite imports dsl, kernel or engine, so a head touching them selects the whole
 * repo; those heads run the named suites and direct readers instead, and the
 * scheduled full run covers the transitive rest.
 */
export function reviewTestCommand(
  changedFiles: readonly string[],
  directReaders: readonly string[],
  projects: readonly string[],
  legacy: readonly string[] = legacyForgeArchiveTests(process.cwd()),
): string[] {
  const skip = new Set(legacy);
  const readers = directReaders.filter((path) => !skip.has(path));
  if (!changedFiles.some((path) => HUBS.test(path))) {
    return [
      ...relatedTestCommand(
        changedFiles.filter((path) => !skip.has(path)),
        readers,
        projects,
      ),
      ...legacy.flatMap((path) => ['--exclude', path]),
    ];
  }
  const tests = sortedUnique([...changedFiles, ...readers]).filter(
    (path) => /\.test\.tsx?$/.test(path) && !skip.has(path),
  );
  return [
    VITEST_BINARY,
    'run',
    '--passWithNoTests',
    ...projects.flatMap((project) => ['--project', project]),
    ...tests,
  ];
}
