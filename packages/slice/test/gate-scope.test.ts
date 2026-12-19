import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  barForChangedFiles,
  changedTestListCommand,
  directTestListCommand,
  directReaderTestFiles,
  gatePlan,
  isFullBarFile,
  parseListedTestFiles,
  relatedTestCommand,
} from '../tools/gate/scope';

const COVERAGE_PACKAGE = 'packages/coverage-private/';
const PROOF_DIR = 'proof-private/';

describe('gate scope', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('keeps a CSS-only change scoped to UI tests and skips the simulation gate', () => {
    const plan = gatePlan(
      ['packages/ui/src/styles/table.css'],
      ['packages/ui/test/table.browser.test.ts'],
      [],
    );

    expect(plan).toEqual({
      bar: 'scoped',
      changedFiles: ['packages/ui/src/styles/table.css'],
      reviewTestFiles: ['packages/ui/test/table.browser.test.ts'],
      mergeTestFiles: [],
    });
  });

  it('selects balance and calibration when a kernel change reaches simulations', () => {
    const plan = gatePlan(
      ['packages/kernel/src/reduce.ts'],
      ['packages/kernel/test/reduce.test.ts'],
      [
        'packages/metrics/test/balance/format-health.test.ts',
        'packages/metrics/test/legacy-cube-quality-pipeline.test.ts',
      ],
    );

    expect(plan.bar).toBe('scoped');
    expect(plan.mergeTestFiles).toEqual([
      'packages/metrics/test/balance/format-health.test.ts',
      'packages/metrics/test/legacy-cube-quality-pipeline.test.ts',
    ]);
  });

  it('forces the full bar for a package manifest', () => {
    expect(barForChangedFiles(['packages/ui/package.json'])).toBe('full');
    expect(gatePlan(['package.json'], [], []).bar).toBe('full');
  });

  it('keeps the full-bar file decision invariant under ordering and duplicates', () => {
    const ordinary = ['packages/ui/src/App.tsx', 'packages/kernel/src/reduce.ts'];
    const global = ['vitest.config.ts', ...ordinary];
    for (const changed of [global, [...global].reverse(), [...global, ...global]]) {
      expect(barForChangedFiles(changed)).toBe('full');
    }
    for (const changed of [ordinary, [...ordinary].reverse(), [...ordinary, ...ordinary]]) {
      expect(barForChangedFiles(changed)).toBe('scoped');
    }
  });

  it('holds the global file list in one exported predicate', () => {
    expect(
      [
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'tsconfig.build.json',
        'vitest.config.ts',
        'eslint.config.mjs',
        '.prettierrc.json',
        'packages/data/tools/orb-store.ts',
        'packages/ui/package.json',
        'tools/native-proof-inputs.ts',
        'packages/slice/tools/gate/cli.ts',
        'packages/slice/tools/test-load/reporter.ts',
        'packages/ui/test/helpers.ts',
        'packages/deckbuild/test/helpers/pool.ts',
      ].every(isFullBarFile),
    ).toBe(true);
    expect(isFullBarFile('packages/ui/src/App.tsx')).toBe(false);
  });

  it('selects tests that name a changed document even when there is no import edge', () => {
    const root = mkdtempSync(join(tmpdir(), 'mtg-gate-scope-'));
    roots.push(root);
    mkdirSync(join(root, 'packages/slice/test'), { recursive: true });
    writeFileSync(
      join(root, 'packages/slice/test/reads-doc.test.ts'),
      "readFileSync(join(root, 'CLAUDE.md'), 'utf8')\n",
      'utf8',
    );
    writeFileSync(join(root, 'packages/slice/test/unrelated.test.ts'), "readFileSync('README.md')\n", 'utf8');

    expect(directReaderTestFiles(root, ['CLAUDE.md'])).toEqual(['packages/slice/test/reads-doc.test.ts']);
  });

  it('selects computed family paths and the combined pool, expanding unknown proof layouts', () => {
    const root = mkdtempSync(join(tmpdir(), 'family-readers-'));
    roots.push(root);
    const coverage = `${COVERAGE_PACKAGE}test/`;
    const family = `${coverage}${PROOF_DIR}supported-families/subtype-charm-spells.test.ts`;
    const cost = `${coverage}${PROOF_DIR}self-effect-cost.test.ts`;
    const pool = `${coverage}reference-reduced.test.ts`;
    const unrelated = `${coverage}m10-shadow-emission.test.ts`;
    const all = [family, cost, pool, unrelated].sort();
    for (const file of all) {
      mkdirSync(join(root, file, '..'), { recursive: true });
      writeFileSync(join(root, file), 'readComputedInput();');
    }
    const data = `${COVERAGE_PACKAGE}data/${PROOF_DIR}`;
    const charm = `${data}subtype-charm-spells/evidence.json`;
    const payment = `${data}self-effect-cost/checkpoints.json`;
    expect(directReaderTestFiles(root, [charm])).toEqual([family, pool].sort());
    expect(directReaderTestFiles(root, [payment, charm])).toEqual([family, cost, pool].sort());
    expect(directReaderTestFiles(root, [charm, `${data}unknown/evidence.json`])).toEqual(all);
    expect(directReaderTestFiles(root, [`${PROOF_DIR}unknown/nested/proof.json`])).toEqual(all);
  });

  it('keeps payment changes in replay and admission checks and isolates disconnected modules', () => {
    const root = mkdtempSync(join(tmpdir(), 'proof-inputs-'));
    roots.push(root);
    const kernel = 'packages/kernel/src/';
    const coverage = `${COVERAGE_PACKAGE}test/`;
    const shard = `${coverage}native-promotion-shard-04.test.ts`;
    const rival = `${coverage}${PROOF_DIR}supported-families/tap-two-color-mana-creature.test.ts`;
    const shadow = `${coverage}m10-shadow-emission.test.ts`;
    const release = `${coverage}native-limited-digests.test.ts`;
    const staging = 'packages/ui/test/play/set-bundles.test.ts';
    const put = (path: string, text: string) => {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    const lands = `${coverage}reference-nonbasic-lands.test.ts`;
    const all = [shard, rival, shadow, release, staging, lands].sort();
    for (const path of all) put(path, 'readComputedInput();');
    put(staging, 'stageNativeLimited(set);');
    put('packages/kernel/package.json', JSON.stringify({ exports: { '.': './src/index.ts' } }));
    put(`${kernel}index.ts`, "export * from './mana';");
    put(`${kernel}mana.ts`, "import './mana-plan';");
    put(`${kernel}mana-plan.ts`, "import './mana';");
    put(`${kernel}variant.ts`, 'export const alternate = 1;');
    const select = (...files: string[]) =>
      directReaderTestFiles(
        root,
        files.map((f) => kernel + f),
      );
    expect(directReaderTestFiles(root, ['packages/ui/src/layout.ts'])).toEqual([]);
    expect(select('variant.ts')).toEqual([release, lands, staging].sort());
    expect(directReaderTestFiles(root, ['packages/dsl/data/vocabulary-snapshot.json'])).toEqual(all);
    expect(directReaderTestFiles(root, ['packages/engine/src/actions.ts'])).toEqual(all);
    for (const path of ['mana-plan.ts', 'mana.ts', 'index.ts', 'removed.ts']) {
      expect(select(path)).toEqual(all);
      expect(select('variant.ts', path)).toEqual(all);
    }
    for (const source of [
      "import './variant';",
      'export const load = () => import(name);',
      "import './missing';",
      'export {',
    ]) {
      put(`${kernel}mana-plan.ts`, source);
      expect(select('variant.ts')).toEqual(all);
    }
    put(`${kernel}mana-plan.ts`, "import './mana';");
    put(`${kernel}variant.ts`, "export * from './missing';");
    expect(select('variant.ts')).toEqual(all);
    put(`${kernel}variant.ts`, 'export const alternate = 1;');
    put(
      'packages/kernel/package.json',
      JSON.stringify({ exports: { '.': './src/index.ts', './other': './src/variant.ts' } }),
    );
    expect(select('variant.ts')).toEqual(all);
  });

  it('builds vitest related over changed files and direct readers for named projects', () => {
    expect(
      relatedTestCommand(
        ['packages/ui/src/styles/table.css'],
        ['packages/ui/test/reads-style.test.ts'],
        ['unit', 'browser'],
      ),
    ).toEqual([
      'node_modules/.bin/vitest',
      'related',
      '--run',
      '--passWithNoTests',
      '--project',
      'unit',
      '--project',
      'browser',
      'packages/ui/src/styles/table.css',
      'packages/ui/test/reads-style.test.ts',
    ]);
  });

  it('starts vitest directly when the related scope contains eleven thousand paths', () => {
    const paths = Array.from(
      { length: 11_000 },
      (_, index) => `packages/synthetic/path-${index.toString().padStart(5, '0')}.ts`,
    );
    const command = relatedTestCommand(paths, [], ['unit', 'browser']);
    const [binary] = command;

    expect(binary).toBe('node_modules/.bin/vitest');
    expect(binary).not.toBe('npx');
    if (binary === undefined) throw new Error('related command has no binary');
    const result = spawnSync(binary, ['--version', ...paths], { encoding: 'utf8' });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
  });

  it('parses and deduplicates vitest list output without retaining project labels', () => {
    expect(
      parseListedTestFiles(
        '[unit] packages/kernel/test/reduce.test.ts\n' +
          '[balance] packages/metrics/test/balance/format-health.test.ts\n' +
          '[unit] packages/kernel/test/reduce.test.ts\n',
      ),
    ).toEqual(['packages/kernel/test/reduce.test.ts', 'packages/metrics/test/balance/format-health.test.ts']);
  });

  it('builds merge-selection commands for import edges and direct readers', () => {
    expect(changedTestListCommand('abc123', ['balance', 'calibration'])).toEqual([
      'node_modules/.bin/vitest',
      'list',
      '--changed',
      'abc123',
      '--filesOnly',
      '--passWithNoTests',
      '--project',
      'balance',
      '--project',
      'calibration',
    ]);
    expect(
      directTestListCommand(['packages/metrics/test/balance/format-health.test.ts'], ['balance']),
    ).toEqual([
      'node_modules/.bin/vitest',
      'list',
      '--filesOnly',
      '--passWithNoTests',
      '--project',
      'balance',
      'packages/metrics/test/balance/format-health.test.ts',
    ]);
  });
});

describe('path-selected review checks', () => {
  it('runs the kernel suites only for dsl, kernel or engine heads, and browser only for UI paths', async () => {
    const { requiredReviewTests, reviewProjects, lintCommand } = await import('../tools/gate/scope');
    const kernelSuite = 'packages/kernel/test/backend.test.ts';
    const compilerOnly = [`${COVERAGE_PACKAGE}src/native-compiler/lower.ts`];
    expect(requiredReviewTests(compilerOnly)).not.toContain(kernelSuite);
    expect(requiredReviewTests(compilerOnly)).toContain(`${COVERAGE_PACKAGE}test/native-compiler.test.ts`);
    expect(requiredReviewTests(['packages/kernel/src/session.ts'])).toContain(kernelSuite);
    expect(requiredReviewTests(['packages/dsl/src/oracle.ts'])).toContain(kernelSuite);
    expect(reviewProjects(compilerOnly)).toEqual(['unit']);
    expect(reviewProjects(['packages/ui/src/App.tsx'])).toEqual(['unit', 'browser']);
    expect(lintCommand(['docs/x.md'])).toBeNull();
    expect(lintCommand(compilerOnly)).toContain(compilerOnly[0]);
    expect(lintCommand(['package.json'])).toContain('packages');
  });
});

describe('review test command', () => {
  it('names files for a head touching a hub, and keeps import-following for a leaf', async () => {
    const { reviewTestCommand } = await import('../tools/gate/scope');
    const hub = reviewTestCommand(['packages/dsl/src/oracle.ts'], ['packages/dsl/test/a.test.ts'], ['unit']);
    expect(hub[1]).toBe('run');
    expect(hub).toContain('packages/dsl/test/a.test.ts');
    expect(hub).not.toContain('packages/dsl/src/oracle.ts');
    expect(reviewTestCommand(['packages/ui/src/App.tsx'], [], ['unit'])[1]).toBe('related');
  });
});

describe('legacy Forge archive tests', () => {
  it('are left out of the review selection for hub and leaf heads', async () => {
    const { reviewTestCommand } = await import('../tools/gate/scope');
    const legacy = ['packages/data/test/token-references.test.ts'];
    const hub = reviewTestCommand(
      ['packages/dsl/src/oracle.ts'],
      [...legacy, 'packages/dsl/test/a.test.ts'],
      ['unit'],
      legacy,
    );
    expect(hub).toContain('packages/dsl/test/a.test.ts');
    expect(hub).not.toContain(legacy[0]);
    const leaf = reviewTestCommand(['packages/ui/src/App.tsx'], legacy, ['unit'], legacy);
    expect(leaf).toEqual(expect.arrayContaining(['--exclude', legacy[0]]));
  });
});
