#!/usr/bin/env node
/**
 * Syncs the pre-localized offline internal snapshot (XMP custom art, DCC Commander
 * art, symbols, set icons, tokens, Momir, and 28 official DSL sets) via a private
 * GitHub Release asset on `sjarmak/mtg-lab` (`snapshot-latest`).
 *
 * Keeps ~489 MB of binary art assets out of git history while letting any repo
 * collaborator pull the complete offline art bundle in one command:
 *   npm run native:snapshot:pull [-- --snapshot <dir>] [--tag snapshot-latest]
 *   npm run native:snapshot:push [-- --snapshot <dir>] [--tag snapshot-latest]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import process from 'node:process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const GH_REPO = 'sjarmak/mtg-lab';
const DEFAULT_TAG = 'snapshot-latest';
const DEFAULT_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-internal');
const TARBALL_NAME = 'native-snapshot-internal.tar.gz';
const SHA_NAME = 'native-snapshot-internal.sha256';

const USAGE = `Usage: node src-tauri/snapshot-sync.mjs <pull|push> [--snapshot <dir>] [--tag <tag>]

Subcommands:
  pull    Download the offline art snapshot release asset from ${GH_REPO}
          and extract it into ~/.mtg-lab/native-snapshot-internal (or --snapshot)
  push    Package ~/.mtg-lab/native-snapshot-internal and upload it to GitHub Release

Options:
  --snapshot <dir>  Snapshot directory (default: MTG_NATIVE_SNAPSHOT_INTERNAL or ~/.mtg-lab/native-snapshot-internal)
  --tag <tag>       GitHub Release tag (default: snapshot-latest)
  -h, --help        Show this help text`;

function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

function runStream(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${String(res.status)}`);
  }
}

function ensureGhAuthenticated() {
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    throw new Error(
      `GitHub CLI (gh) must be installed and authenticated to access ${GH_REPO}: run \`gh auth login\``,
      { cause: err },
    );
  }
}

function pushSnapshot(snapshotDir, tag) {
  const manifestPath = join(snapshotDir, 'assets.json');
  const resourcesPath = join(snapshotDir, 'resources');
  if (!existsSync(manifestPath) || !existsSync(resourcesPath)) {
    throw new Error(
      `Snapshot is incomplete at ${snapshotDir} (need assets.json and resources/). Run \`npm run native:ios:localize-art -- --snapshot "${snapshotDir}"\` first.`,
    );
  }
  ensureGhAuthenticated();

  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-snap-push-'));
  try {
    const tarball = join(workTmp, TARBALL_NAME);
    const shaFile = join(workTmp, SHA_NAME);
    console.log(`Packaging ${snapshotDir} into ${TARBALL_NAME}...`);
    runStream('tar', ['-czf', tarball, '-C', snapshotDir, 'assets.json', 'resources']);
    const digest = sha256File(tarball);
    const mib = (statSync(tarball).size / (1024 * 1024)).toFixed(1);
    writeFileSync(shaFile, `${digest}  ${TARBALL_NAME}\n`, 'utf8');
    console.log(`Packaged ${TARBALL_NAME} (${mib} MiB, sha256: ${digest})`);

    const releaseExists =
      spawnSync('gh', ['release', 'view', tag, '--repo', GH_REPO], { stdio: 'ignore' }).status === 0;
    if (!releaseExists) {
      console.log(`Creating release "${tag}" on ${GH_REPO}...`);
      runStream('gh', [
        'release',
        'create',
        tag,
        '--repo',
        GH_REPO,
        '--title',
        'Offline Art Snapshot (Internal / Android)',
        '--notes',
        'Pre-localized offline snapshot (XMP, DCC Commander, Momir, tokens, and 28 official DSL sets) for repo collaborators. Pull with: npm run native:snapshot:pull',
        tarball,
        shaFile,
      ]);
    } else {
      console.log(`Uploading updated assets to release "${tag}" on ${GH_REPO}...`);
      runStream('gh', ['release', 'upload', tag, '--repo', GH_REPO, '--clobber', tarball, shaFile]);
    }
    console.log(`Published ${tag} on ${GH_REPO}. Collaborators can run: npm run native:snapshot:pull`);
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

function pullSnapshot(snapshotDir, tag) {
  ensureGhAuthenticated();
  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-snap-pull-'));
  try {
    console.log(`Downloading ${TARBALL_NAME} from ${GH_REPO} release "${tag}"...`);
    runStream('gh', [
      'release',
      'download',
      tag,
      '--repo',
      GH_REPO,
      '--pattern',
      TARBALL_NAME,
      '--pattern',
      SHA_NAME,
      '--dir',
      workTmp,
    ]);
    const tarball = join(workTmp, TARBALL_NAME);
    const shaFile = join(workTmp, SHA_NAME);
    const expected = readFileSync(shaFile, 'utf8').trim().split(/\s+/)[0];
    const actual = sha256File(tarball);
    if (!expected || actual !== expected) {
      throw new Error(`Checksum mismatch for ${TARBALL_NAME}: expected ${String(expected)}, got ${actual}`);
    }
    console.log(`Verified sha256: ${actual}`);

    const stageDir = join(workTmp, 'extracted');
    mkdirSync(stageDir, { recursive: true });
    runStream('tar', ['-xzf', tarball, '-C', stageDir]);
    if (!existsSync(join(stageDir, 'assets.json')) || !existsSync(join(stageDir, 'resources', 'set.json'))) {
      throw new Error('Downloaded archive did not contain assets.json and resources/set.json');
    }

    mkdirSync(dirname(snapshotDir), { recursive: true });
    const backupDir = `${snapshotDir}.bak-${Date.now()}`;
    const hadPrevious = existsSync(snapshotDir);
    if (hadPrevious) {
      renameSync(snapshotDir, backupDir);
    }
    try {
      renameSync(stageDir, snapshotDir);
      if (hadPrevious) rmSync(backupDir, { recursive: true, force: true });
    } catch (err) {
      if (hadPrevious && !existsSync(snapshotDir) && existsSync(backupDir)) {
        renameSync(backupDir, snapshotDir);
      }
      throw err;
    }

    const manifest = JSON.parse(readFileSync(join(snapshotDir, 'assets.json'), 'utf8'));
    const count = Array.isArray(manifest.files) ? manifest.files.length : 0;
    console.log(`Snapshot ready at ${snapshotDir} (${String(count)} verified asset files).`);
    console.log('Next step: npm run native:android:apk');
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      snapshot: { type: 'string' },
      tag: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    console.log(USAGE);
    return;
  }

  const command = positionals[0];
  const snapshotDir = resolve(
    values.snapshot ?? process.env['MTG_NATIVE_SNAPSHOT_INTERNAL'] ?? DEFAULT_SNAPSHOT,
  );
  const tag = values.tag ?? DEFAULT_TAG;

  if (command === 'push') pushSnapshot(snapshotDir, tag);
  else if (command === 'pull') pullSnapshot(snapshotDir, tag);
  else {
    console.error(USAGE);
    process.exit(1);
  }
}

main();
