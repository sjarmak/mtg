import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it, type TestContext } from 'vitest';
import { git } from '../tools/gate/git';
import { PINNED_PRODUCT_TESTS, requiredReviewTests, SEEDED_SWEEP } from '../tools/gate/scope';

const COVERAGE_PACKAGE = 'packages/coverage-private/';
const PROOF_DIR = 'proof-private/';

const compiler = `${COVERAGE_PACKAGE}src/native-compiler/lower.ts`;
const batch = `${COVERAGE_PACKAGE}test/native-compiler.test.ts`;
const inventory = `${COVERAGE_PACKAGE}data/native-product-sources-v1.json`;
const verifier = `${COVERAGE_PACKAGE}tools/verify-native-products.ts`;
const products = `${COVERAGE_PACKAGE}test/native-compiler-products.test.ts`;
const layers = 'packages/kernel/test/layers-cr613-independent.test.ts';
const replay = 'packages/kernel/test/backend.test.ts';
const bridge = 'packages/forge-export/bridge/ForgeBridge.java';
const http = 'packages/slice/test/forge-http-ui.integration.test.ts';
const conformance = 'packages/forge-export/test/conformance.test.ts';

it.each(['installed-adapter-bundle', 'printed-admission-binding'])(
  'requires no legacy check for %s',
  (name) => {
    expect(requiredReviewTests([`packages/ui/tools/${name}.ts`])).toEqual([]);
  },
);

it.each([
  compiler,
  inventory,
  verifier,
  `${COVERAGE_PACKAGE}tools/native-catalog.ts`,
  'packages/data/data/m11/m11-printed-catalog-v1.json',
])('requires offline batch, independent rules and replay for %s', (file) => {
  const required = requiredReviewTests([file]);
  expect(required).toEqual(expect.arrayContaining([batch, ...PINNED_PRODUCT_TESTS]));
  expect(required.some((path) => new RegExp(`forge|${PROOF_DIR}`).test(path))).toBe(false);
});

it('keeps both contracts for a mixed landing, regardless of order and duplicates', () => {
  expect(requiredReviewTests([bridge])).toEqual([]);
  const mixed = requiredReviewTests([compiler, bridge]);
  expect(mixed).toEqual(expect.arrayContaining([batch]));
  expect(mixed).not.toContain(conformance);
  expect(mixed).not.toContain(http);
  expect(requiredReviewTests([bridge, compiler, bridge])).toEqual(mixed);
  expect(requiredReviewTests(['packages/engine/src/session.ts'])).toEqual(
    expect.arrayContaining([...requiredReviewTests([compiler]), layers, replay]),
  );
  expect(requiredReviewTests([compiler])).not.toContain(layers);
  expect(requiredReviewTests(['packages/dsl/src/oracle.ts']).includes(conformance)).toBe(false);
  expect(requiredReviewTests(['packages/ui/src/styles/table.css'])).toEqual([]);
});

const outcomeReporter = resolve('packages/slice/tools/gate/outcome-reporter.ts');

function fixture({ onTestFinished }: TestContext, outcome = outcomeReporter) {
  const root = mkdtempSync(join(tmpdir(), 'gate-admission-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  function write(path: string, source: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  function commit(message: string) {
    git(['add', '.'], root);
    git(
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '--no-gpg-sign', '-m', message],
      root,
    );
  }
  function gate(base: string, stage: 'review' | 'preflight', error = '') {
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', resolve('packages/slice/tools/gate/cli.ts'), '--stage', stage, '--base', base],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          MTG_GATE_HOME: join(root, 'gate'),
          FIXTURE_ERROR: error,
          MTG_TEST_WORKERS: '1',
          MTG_REQUIRE_FORGE_BRIDGE: '0',
        },
      },
    );
  }
  git(['init', '--template='], root);
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  write('.gitignore', 'node_modules\ngate\n');
  write(SEEDED_SWEEP, '');
  for (const path of PINNED_PRODUCT_TESTS)
    write(path, "import { it } from 'vitest';\nit('pins', () => {});\n");
  write(
    'package.json',
    JSON.stringify({
      type: 'module',
      scripts: { typecheck: 'node --check vitest.config.js', lint: 'node --check vitest.config.js' },
    }),
  );
  write('eslint.config.js', "export default [{ files: ['**/*.ts'], rules: {} }];\n");
  const reporters = [resolve('packages/slice/tools/test-load/rpc-timeout.ts'), outcome];
  write(
    'vitest.config.js',
    `export default { test: { maxWorkers: 1, reporters: ${JSON.stringify(reporters)}, projects: [{ extends: true, test: { name: 'unit' } }] } }`,
  );
  return { root, write, commit, gate };
}

it.for([inventory, verifier])(
  'checks the product CLI and scenarios for %s alone',
  { timeout: 30_000 },
  (path, context) => {
    const { root, write, commit, gate } = fixture(context);
    const check = `if (process.env.FIXTURE_ERROR === 'cli') process.exit(7);`;
    write(inventory, '[]');
    write(verifier, check);
    for (const file of [batch, layers, replay, 'packages/kernel/test/replacement.test.ts'])
      write(file, `import { it } from 'vitest'; it('required', () => {});`);
    write(
      products,
      `import { it } from 'vitest'; it.skipIf(process.env.FIXTURE_ERROR === 'skip')('pins', () => {});`,
    );
    commit('product inputs');
    const base = git(['rev-parse', 'HEAD'], root);
    write(path, path === inventory ? '[1]' : `${check}\n`);
    commit('change one product input');
    const rejected = gate(base, 'review', 'cli');
    expect(rejected.status, rejected.stdout + rejected.stderr).toBe(7);
    const skipped = gate(base, 'review', 'skip');
    expect(skipped.status, skipped.stdout + skipped.stderr).toBe(1);
    expect(skipped.stderr).toContain(products);
    const complete = gate(base, 'review');
    expect(complete.status, complete.stdout + complete.stderr).toBe(0);
    expect(complete.stdout).toContain('gate: recorded green');
  },
);

it('rejects incomplete runs before matching a known red but accepts reported skips', (context) => {
  const { root, write, commit, gate } = fixture(context, './partial.ts');
  write(
    'partial.ts',
    `import Outcome from ${JSON.stringify(outcomeReporter)};
    export default class Partial extends Outcome {
      onTestRunEnd(modules, errors, reason) {
        const fault = process.env.FIXTURE_ERROR;
        const reported = fault === 'missing' ? modules.filter(m => !m.moduleId.endsWith('/optional.test.ts')) : modules;
        super.onTestRunEnd(reported, errors, fault === 'interrupted' ? 'interrupted' : reason);
      }
    }`,
  );
  const known = 'packages/ui/test/known.test.ts';
  const optional = 'packages/ui/test/optional.test.ts';
  const failed = `import { it, expect } from 'vitest'; it('known', () => expect(1).toBe(2));`;
  const skipped = `import { it } from 'vitest'; it.skip('optional', () => {});`;
  for (const path of [batch, layers, replay, 'packages/kernel/test/replacement.test.ts'])
    write(path, `import { it } from 'vitest'; it('required', () => {});`);
  write(known, failed);
  write(optional, skipped);
  commit('base');
  const base = git(['rev-parse', 'HEAD'], root);
  for (const stage of ['preflight', 'review'] as const) {
    if (stage === 'review') {
      write(compiler, 'export const cost = 1;');
      write(known, `${failed}\n`);
      write(optional, `${skipped}\n`);
      commit('native change with known failure');
    }
    for (const fault of ['interrupted', 'missing']) {
      const run = gate(base, stage, fault);
      expect(run.status, run.stdout + run.stderr).toBe(1);
      expect(run.stderr).toContain(
        fault === 'missing' ? 'gate: missing scheduled modules' : 'gate: interrupted',
      );
      expect(run.stdout).not.toContain('gate: recorded');
    }
    const complete = gate(base, stage);
    expect(complete.status, complete.stdout + complete.stderr).toBe(0);
    expect(complete.stdout).toContain('gate: recorded red');
    if (stage === 'review') expect(complete.stdout).toContain('every red file is already red');
  }
}, 30_000);

it('never accepts or caches unexcused reporting errors alongside known failures', (context) => {
  const { root, write, commit, gate } = fixture(context);
  const file = 'packages/ui/test/known.test.ts';
  const timeout = '[vitest-worker]: Timeout calling "onTaskUpdate"';
  const scenario = `import { it, expect } from 'vitest';
    it('known', async () => {
      if (process.env.FIXTURE_ERROR) {
        void Promise.reject(new Error(process.env.FIXTURE_ERROR));
        await new Promise(resolve => setImmediate(resolve));
      }
      expect(1).toBe(2);
    });`;
  write(file, scenario);
  commit('base');
  const base = git(['rev-parse', 'HEAD'], root);
  const broken = gate(base, 'preflight', timeout);
  expect.soft(broken.status, broken.stdout + broken.stderr).toBe(1);
  const baseline = gate(base, 'preflight');
  expect.soft(baseline.stdout).toContain('gate: recorded red');
  write(file, `${scenario}\n`);
  commit('same failure');
  const lost = gate(base, 'review', timeout);
  expect(lost.stdout).toContain('THE EXIT CODE STANDS');
  expect.soft(lost.status, lost.stdout + lost.stderr).toBe(1);
  const ordinary = gate(base, 'review');
  expect.soft(ordinary.stdout).toContain('gate: recorded red');
  expect(ordinary.stdout).toContain('every red file is already red');
  expect(ordinary.status).toBe(0);
  write(file, scenario.replace('toBe(2)', 'toBe(1)'));
  commit('fixed');
  const settled = gate(base, 'review', timeout);
  expect(settled.stdout).toContain('NOT A TEST FAILURE');
  expect(settled.stdout).toContain('recorded green');
  expect(settled.status).toBe(0);
}, 30_000);

it('rejects dirty mandatory failures after a clean pass and deleted compiler scenarios', (context) => {
  const { root, write, commit, gate } = fixture(context);
  const actions = `${COVERAGE_PACKAGE}test/native-compiler-actions.test.ts`;
  const passing = `import { it, expect } from 'vitest'; it('scenario', () => expect(1).toBe(1));`;
  for (const path of [actions, batch, layers, replay, 'packages/kernel/test/replacement.test.ts'])
    write(path, passing);
  commit('base');
  const base = git(['rev-parse', 'HEAD'], root);
  const review = () => gate(base, 'review');
  write(compiler, 'export const cost = 1;');
  write(actions, `${passing}\n`);
  commit('compiler');
  const clean = review();
  expect(clean.status, clean.stdout + clean.stderr).toBe(0);
  expect(review().stdout).toContain('reusing a recorded review verdict');
  write(actions, passing.replace('toBe(1)', 'toBe(2)'));
  const dirty = review();
  expect(dirty.status).toBe(1);
  expect(dirty.stderr).toContain(actions);
  git(['rm', '-f', actions], root);
  commit('remove scenarios');
  const deleted = review();
  expect(deleted.status).toBe(1);
  expect(deleted.stderr).toContain(actions);
}, 30_000);
