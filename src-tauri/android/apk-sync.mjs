#!/usr/bin/env node
/**
 * Publishes and downloads the latest prebuilt offline Android APK for Taproom
 * via GitHub Release `android-latest` on `sjarmak/mtg-lab`.
 *
 * Collaborators (no Android SDK/NDK/Rust needed):
 *   npm run native:android:pull [-- --out <apk-path>] [--tag android-latest]
 *
 * Maintainers:
 *   npm run native:android:push [-- --apk <apk-path>] [--tag android-latest]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GH_REPO = 'sjarmak/mtg-lab';
const DEFAULT_TAG = 'android-latest';
const ASSET_APK_NAME = 'Taproom-latest-aarch64.apk';
const ASSET_SHA_NAME = 'Taproom-latest-aarch64.apk.sha256';
const DEFAULT_PULL_OUT = join(ROOT, 'out', 'android', ASSET_APK_NAME);

const USAGE = `Usage: node src-tauri/android/apk-sync.mjs <pull|push> [options]

Subcommands:
  pull    Download ${ASSET_APK_NAME} from GitHub Release "${DEFAULT_TAG}" and verify sha256
  push    Upload the signed Android APK + sha256 to GitHub Release "${DEFAULT_TAG}"

Options:
  --apk <path>   Signed APK path for push (default: out/android/Taproom-<version>-aarch64.apk)
  --out <path>   Destination APK path for pull (default: out/android/${ASSET_APK_NAME})
  --tag <tag>    GitHub Release tag (default: ${DEFAULT_TAG})
  -h, --help     Show this help text`;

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

function readTauriVersion() {
  const conf = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  return typeof conf.version === 'string' && conf.version.length > 0 ? conf.version : '0.1.0';
}

function currentGitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

function pushApk(apkPath, tag) {
  if (!existsSync(apkPath)) {
    throw new Error(`Signed APK not found at ${apkPath}. Run \`npm run native:android:apk\` first.`);
  }
  ensureGhAuthenticated();

  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-apk-push-'));
  try {
    const stagedApk = join(workTmp, ASSET_APK_NAME);
    const stagedSha = join(workTmp, ASSET_SHA_NAME);
    copyFileSync(apkPath, stagedApk);

    const digest = sha256File(stagedApk);
    const mib = (statSync(stagedApk).size / (1024 * 1024)).toFixed(1);
    writeFileSync(stagedSha, `${digest}  ${ASSET_APK_NAME}\n`, 'utf8');

    const sha = currentGitShortSha();
    const publishedAt = new Date().toISOString();
    const notes = [
      `Latest signed offline Android APK (arm64 aarch64, zero Forge dependencies) built from \`${sha}\` (${mib} MiB) at ${publishedAt}.`,
      '',
      'Collaborators can pull and verify:',
      '```bash',
      'npm run native:android:pull',
      '```',
    ].join('\n');

    const releaseExists =
      spawnSync('gh', ['release', 'view', tag, '--repo', GH_REPO], { stdio: 'ignore' }).status === 0;
    if (!releaseExists) {
      console.log(`Creating release "${tag}" on ${GH_REPO} (${mib} MiB, sha256: ${digest})...`);
      runStream('gh', [
        'release',
        'create',
        tag,
        '--repo',
        GH_REPO,
        '--title',
        'Taproom Android APK (Offline arm64)',
        '--notes',
        notes,
        stagedApk,
        stagedSha,
      ]);
    } else {
      console.log(`Updating release "${tag}" on ${GH_REPO} (${mib} MiB, sha256: ${digest})...`);
      runStream('gh', ['release', 'edit', tag, '--repo', GH_REPO, '--notes', notes]);
      runStream('gh', ['release', 'upload', tag, '--repo', GH_REPO, '--clobber', stagedApk, stagedSha]);
    }
    console.log(`Published ${ASSET_APK_NAME} to "${tag}" on ${GH_REPO}.`);
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

function pullApk(outPath, tag) {
  ensureGhAuthenticated();
  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-apk-pull-'));
  try {
    console.log(`Downloading ${ASSET_APK_NAME} from ${GH_REPO} release "${tag}"...`);
    runStream('gh', [
      'release',
      'download',
      tag,
      '--repo',
      GH_REPO,
      '--pattern',
      ASSET_APK_NAME,
      '--pattern',
      ASSET_SHA_NAME,
      '--dir',
      workTmp,
    ]);

    const downloadedApk = join(workTmp, ASSET_APK_NAME);
    const shaFile = join(workTmp, ASSET_SHA_NAME);
    const expected = readFileSync(shaFile, 'utf8').trim().split(/\s+/)[0];
    const actual = sha256File(downloadedApk);
    if (!expected || actual !== expected) {
      throw new Error(`Checksum mismatch for ${ASSET_APK_NAME}: expected ${String(expected)}, got ${actual}`);
    }

    mkdirSync(dirname(outPath), { recursive: true });
    if (existsSync(outPath)) rmSync(outPath, { force: true });
    copyFileSync(downloadedApk, outPath);

    const mib = (statSync(outPath).size / (1024 * 1024)).toFixed(1);
    console.log(`Verified ${ASSET_APK_NAME} (${mib} MiB, sha256: ${actual})`);
    console.log(`Saved to: ${outPath}`);
    console.log(`Install via ADB: adb install -r "${outPath}"`);
    console.log('Or copy the APK to Android/Retroid Downloads and tap it in Files.');
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      apk: { type: 'string' },
      out: { type: 'string' },
      tag: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    console.log(USAGE);
    return;
  }

  const command = positionals[0];
  const tag = values.tag ?? DEFAULT_TAG;
  const defaultApk = join(ROOT, 'out', 'android', `Taproom-${readTauriVersion()}-aarch64.apk`);

  if (command === 'push') pushApk(resolve(values.apk ?? defaultApk), tag);
  else if (command === 'pull') pullApk(resolve(values.out ?? DEFAULT_PULL_OUT), tag);
  else {
    console.error(USAGE);
    process.exit(1);
  }
}

main();
