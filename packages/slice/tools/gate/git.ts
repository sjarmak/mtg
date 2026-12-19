import { spawnSync } from 'node:child_process';

const MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;

export function git(args: readonly string[], cwd?: string, emptyOnFailure = false): string {
  const result = spawnSync('git', [...args], {
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
    ...(cwd === undefined ? {} : { cwd }),
  });
  if (result.error !== undefined) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error.message}`);
  }
  if (result.status !== 0 && emptyOnFailure) return '';
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return args.includes('-z') ? result.stdout : result.stdout.trim();
}

export function dirtyReviewPaths(): string[] {
  return git(['status', '--porcelain', '--no-renames', '--untracked-files=all', '-z'])
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3));
}

export function changedFilesFrom(baseSha: string, cwd?: string): string[] {
  const paths = git(['diff', '--name-only', '--no-renames', '-z', `${baseSha}...HEAD`], cwd);
  return paths.split('\0').filter(Boolean).sort();
}
