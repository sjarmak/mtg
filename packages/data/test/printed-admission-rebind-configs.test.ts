import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
});

describe('printed admission rebind configs', () => {
  it('forwards an explicitly selected controller contract bundle', () => {
    const directory = mkdtempSync(join(tmpdir(), 'commander-rebind-configs-'));
    directories.push(directory);
    execFileSync(
      process.execPath,
      ['packages/data/tools/printed-admission-rebind-configs.mjs', 'commander-precons', directory],
      { env: { ...process.env, MTG_PRINTED_CONTROLLER_CONTRACT_BUNDLE: 'out/reviewed-contracts' } },
    );
    const scenario = JSON.parse(readFileSync(join(directory, 'scenario.json'), 'utf8'));
    expect(scenario.controllerContractBundle).toBe('out/reviewed-contracts');
  });

  it('refuses a rebind without the installed computer cost policy contract before running probes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'commander-rebind-policy-'));
    directories.push(directory);
    const root = join(directory, 'packages/data/data');
    const admission = join(root, 'commander-precons/play-admission');
    mkdirSync(admission, { recursive: true });
    writeFileSync(
      join(root, 'printed-formats-v1.json'),
      JSON.stringify({ formats: [{ id: 'commander-precons', admissionDirectory: 'play-admission' }] }),
    );
    writeFileSync(join(admission, 'admission.json'), JSON.stringify({ unreviewedCostPolicy: 'computer' }));
    mkdirSync(join(directory, 'contracts'));
    writeFileSync(join(directory, 'contracts/manifest.json'), JSON.stringify({ contracts: [] }));
    const script = resolve('packages/data/tools/printed-admission-rebind-all.mjs');
    expect(() =>
      execFileSync(process.execPath, [script, 'build', 'out/rebind'], {
        cwd: directory,
        env: { ...process.env, MTG_PRINTED_CONTROLLER_CONTRACT_BUNDLE: 'contracts' },
        stdio: 'pipe',
      }),
    ).toThrow(/requires computer-cost-payment-v1/u);
  });

  it('reconstructs Momir Basic scenario and match test files', () => {
    const directory = mkdtempSync(join(tmpdir(), 'momir-rebind-configs-'));
    directories.push(directory);

    execFileSync(
      process.execPath,
      ['packages/data/tools/printed-admission-rebind-configs.mjs', 'momir-basic', directory],
      { cwd: process.cwd() },
    );

    const scenario = JSON.parse(readFileSync(join(directory, 'scenario.json'), 'utf8'));
    const match = JSON.parse(readFileSync(join(directory, 'match.json'), 'utf8'));

    // Qualification must read the rebuilt plan, not the installed plan that predates cost refusals.
    expect(scenario.coveragePlan).toBe(join(directory, 'coverage-plan.json'));
    expect(scenario.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/observed-m11-contract-witness.integration.test.ts',
      'packages/forge-export/test/observed-m11-contract-witness.integration.test.ts',
    ]);
    expect(match.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/bridge-momir.integration.test.ts',
      'packages/forge-export/test/bridge-momir.integration.test.ts',
    ]);
  });

  it('reconstructs Zendikar scenario and match test files', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zen-rebind-configs-'));
    directories.push(directory);

    execFileSync(
      process.execPath,
      ['packages/data/tools/printed-admission-rebind-configs.mjs', 'zen', directory],
      { cwd: process.cwd() },
    );

    const scenario = JSON.parse(readFileSync(join(directory, 'scenario.json'), 'utf8'));
    const match = JSON.parse(readFileSync(join(directory, 'match.json'), 'utf8'));

    expect(scenario.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/observed-zen-contract-witness.integration.test.ts',
      'packages/forge-export/test/observed-zen-contract-witness.integration.test.ts',
    ]);
    expect(match.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/observed-zen-mulligan-engine.integration.test.ts',
      'packages/forge-export/test/observed-zen-match-local.integration.test.ts',
      'packages/forge-export/test/observed-zen-match-engine.integration.test.ts',
      'packages/forge-export/test/observed-zen-start-engine.integration.test.ts',
    ]);
  });

  it('reconstructs Worldwake scenario and match test files', () => {
    const directory = mkdtempSync(join(tmpdir(), 'wwk-rebind-configs-'));
    directories.push(directory);

    execFileSync(
      process.execPath,
      ['packages/data/tools/printed-admission-rebind-configs.mjs', 'wwk', directory],
      { cwd: process.cwd() },
    );

    const scenario = JSON.parse(readFileSync(join(directory, 'scenario.json'), 'utf8'));
    const match = JSON.parse(readFileSync(join(directory, 'match.json'), 'utf8'));

    expect(scenario.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/observed-wwk-contract-witness.integration.test.ts',
      'packages/forge-export/test/observed-wwk-contract-witness.integration.test.ts',
    ]);
    expect(match.probes.map((probe: { testFile: string }) => probe.testFile)).toEqual([
      'packages/forge-export/test/observed-wwk-mulligan-engine.integration.test.ts',
      'packages/forge-export/test/observed-wwk-match-local.integration.test.ts',
      'packages/forge-export/test/observed-wwk-match-engine.integration.test.ts',
      'packages/forge-export/test/observed-wwk-start-engine.integration.test.ts',
    ]);
  });
});
