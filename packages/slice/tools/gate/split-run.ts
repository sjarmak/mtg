import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORGE_FLAGS, forgeNeedingTests } from '../test-load/forge-split';
import { isForgeRequiredRun } from '../test-load/host-lock';
import type { GateOutcomeFile } from './outcome-reporter';

export interface RunResult {
  readonly status: number;
  readonly error: string | undefined;
}

export type RunTests = (command: readonly string[], env: NodeJS.ProcessEnv) => RunResult;

export function mergeOutcomes(parts: readonly GateOutcomeFile[]): GateOutcomeFile {
  const union = (pick: (part: GateOutcomeFile) => readonly string[]) => [...new Set(parts.flatMap(pick))];
  const incomplete = parts.find((part) => part.reporting !== 'complete');
  return {
    reporting: incomplete?.reporting ?? 'complete',
    redFiles: union((part) => part.redFiles),
    timeoutOnlyFiles: union((part) => part.timeoutOnlyFiles),
    selectedTestFiles: union((part) => part.selectedTestFiles).sort(),
    passedTestFiles: union((part) => part.passedTestFiles),
    load: parts.map((part) => part.load).find((load) => load !== null) ?? null,
  };
}

function withoutFlags(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const flag of FORGE_FLAGS) delete copy[flag];
  return copy;
}

/**
 * Run the tests, splitting a Forge-required run in two: the files that can start
 * the bridge run serially under the Forge lock with the flags set, and the rest
 * run in parallel without them. The merged outcome is written to `outcomePath`,
 * so the caller reads one file and reaches one verdict. A run that is not
 * Forge-required is one run, as before. A missing or unreadable part leaves
 * `outcomePath` unwritten, which the caller already rejects.
 */
export function runTestGroups(input: {
  readonly command: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly outcomePath: string;
  readonly scratch: string;
  readonly root: string;
  readonly run: RunTests;
  readonly forgeFiles?: readonly string[];
}): RunResult {
  const { command, env, outcomePath, scratch, run } = input;
  if (!isForgeRequiredRun(env)) return run(command, { ...env, MTG_GATE_OUTCOME: outcomePath });
  const forgeFiles = input.forgeFiles ?? forgeNeedingTests(input.root);
  const listPath = join(scratch, 'forge-files.json');
  writeFileSync(listPath, JSON.stringify(forgeFiles), 'utf8');
  const serialFiles = forgeFiles;
  const serialPath = join(scratch, 'forge-serial.json');
  writeFileSync(serialPath, JSON.stringify(serialFiles), 'utf8');
  const groups = [
    { name: 'parallel', env: withoutFlags(env) },
    { name: 'forge', env },
  ] as const;
  const parts: GateOutcomeFile[] = [];
  let status = 0;
  let error: string | undefined;
  for (const group of groups) {
    if (group.name === 'forge' && serialFiles.length === 0) continue;
    const partPath = join(scratch, `outcome-${group.name}.json`);
    process.stdout.write(
      `gate: ${group.name} group (${group.name === 'forge' ? serialFiles.length : forgeFiles.length} of ${forgeFiles.length} Forge-needing files run serially)\n`,
    );
    const result = run(command, {
      ...group.env,
      MTG_GATE_GROUP: group.name,
      MTG_GATE_FORGE_LIST: group.name === 'forge' ? serialPath : listPath,
      MTG_GATE_OUTCOME: partPath,
    });
    status ||= result.status;
    error ??= result.error;
    if (!existsSync(partPath))
      return { status: status || 1, error: error ?? `${group.name} group wrote no outcome` };
    parts.push(JSON.parse(readFileSync(partPath, 'utf8')) as GateOutcomeFile);
  }
  writeFileSync(outcomePath, `${JSON.stringify(mergeOutcomes(parts), null, 2)}\n`, 'utf8');
  return { status, error };
}
