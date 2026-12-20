import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Computes the lowercase hex SHA-256 digest of a file on disk. */
export function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

/** Runs a child command with inherited stdio and throws on non-zero exit. */
export function runStream(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${String(res.status)}`);
  }
}

/** Verifies GitHub CLI authentication before uploading or downloading release assets. */
export function ensureGhAuthenticated(repo) {
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    throw new Error(
      `GitHub CLI (gh) must be installed and authenticated to access ${repo}: run \`gh auth login\``,
      { cause: err },
    );
  }
}
