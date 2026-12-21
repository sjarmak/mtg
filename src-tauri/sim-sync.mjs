#!/usr/bin/env node
/**
 * Builds and syncs the native Taproom iOS simulator app onto the three main
 * Mac Pro Device Hub simulators without wiping user saves or touching
 * isolated PR preview simulators (such as `#716`).
 */
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

const BUNDLE_ID = 'com.sjarmak.mtg-lab';

const MAIN_SIMULATORS = [
  { udid: 'D6161611-F659-4746-B8E7-021EFF1CD0A0', name: 'MTG iPhone 15 Pro' },
  { udid: '653D782D-5820-4C23-8CCE-925A834C0373', name: 'MTG iPad Pro 11 (4th gen)' },
  { udid: '97FE942C-1542-45AF-8D80-BDC74A4318F7', name: 'iPhone Air' },
];

const USAGE = `Usage: npm run native:ios:sim-sync [-- [options]]

Options:
  --snapshot <dir>   Snapshot root (default: ~/.mtg-lab/native-snapshot-internal)
  --skip-stage       Skip stage-rtr-snapshot, stage-native-snapshot, and localize-art
  --skip-build       Skip web bundle + tauri ios simulator build (reinstall existing .app)
  --dry-run          Print planned commands without executing them
  --help             Show this help message
`;

/** Build child environment with Xcode toolchain first and Forge disabled. */
function buildCleanEnv() {
  const env = { ...process.env };
  delete env.MTG_REQUIRE_FORGE;
  delete env.MTG_REQUIRE_FORGE_BRIDGE;
  delete env.MTG_REQUIRE_OBSERVED_FORGE;
  delete env.MTG_REQUIRE_FORGE_CONFORMANCE;
  env.DEVELOPER_DIR = '/Applications/Xcode.app/Contents/Developer';
  env.PATH = `/Applications/Xcode.app/Contents/Developer/usr/bin:${join(homedir(), '.cargo', 'bin')}:${env.PATH ?? ''}`;
  env.CARGO_BUILD_JOBS = env.CARGO_BUILD_JOBS ?? '4';
  return env;
}

/** Run a command synchronously, inheriting stdio unless capture is requested. */
function run(cmd, args, opts = {}) {
  const { dryRun = false, capture = false, env = buildCleanEnv(), cwd = process.cwd() } = opts;
  const label = `${cmd} ${args.join(' ')}`;
  if (dryRun) {
    console.log(`[dry-run] ${label}`);
    return '';
  }
  console.log(`> ${label}`);
  return execFileSync(cmd, args, {
    cwd,
    env,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: capture ? 'utf8' : undefined,
  });
}

/** Remove all children of a directory without removing the directory itself. */
function clearDirChildren(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

/** Move heavy catalog/art directories out of out/apple-client-web into src-tauri/gen/apple/assets. */
function offloadHeavyAssets(webOutDir, xcodeAssetsDir) {
  mkdirSync(xcodeAssetsDir, { recursive: true });
  clearDirChildren(xcodeAssetsDir);

  const formatsSrc = join(webOutDir, 'formats');
  if (existsSync(formatsSrc)) {
    renameSync(formatsSrc, join(xcodeAssetsDir, 'formats'));
  }

  const setsSrc = join(webOutDir, 'sets');
  if (existsSync(setsSrc)) {
    for (const entry of readdirSync(setsSrc, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const artSrc = join(setsSrc, entry.name, 'art');
      if (!existsSync(artSrc)) continue;
      const artDstParent = join(xcodeAssetsDir, 'sets', entry.name);
      mkdirSync(artDstParent, { recursive: true });
      renameSync(artSrc, join(artDstParent, 'art'));
    }
  }
}

/** Locate the built iphonesimulator MTG Lab.app bundle under src-tauri/gen/apple/build. */
function findSimAppBundle(buildRoot) {
  const candidates = [];
  const walk = (dir, depth) => {
    if (depth > 4 || !existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = join(dir, entry.name);
      if (entry.name === 'MTG Lab.app') {
        candidates.push(full);
      } else {
        walk(full, depth + 1);
      }
    }
  };
  walk(buildRoot, 0);
  const simMatch = candidates.find((p) => p.includes('iphonesimulator') || p.includes('-sim'));
  return simMatch ?? candidates[0] ?? null;
}

/** List available simulators keyed by UDID. */
function listSimulatorsByUdid(env) {
  const raw = run('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { capture: true, env });
  const parsed = JSON.parse(raw);
  const byUdid = new Map();
  for (const devices of Object.values(parsed.devices ?? {})) {
    if (!Array.isArray(devices)) continue;
    for (const dev of devices) {
      byUdid.set(dev.udid, dev);
    }
  }
  return byUdid;
}

async function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: 'string', default: join(homedir(), '.mtg-lab', 'native-snapshot-internal') },
      'skip-stage': { type: 'boolean', default: false },
      'skip-build': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const repoRoot = process.cwd();
  const snapshotDir = resolve(values.snapshot);
  const webOutDir = join(repoRoot, 'out', 'apple-client-web');
  const xcodeAssetsDir = join(repoRoot, 'src-tauri', 'gen', 'apple', 'assets');
  const xcodeGenDir = join(repoRoot, 'src-tauri', 'gen', 'apple');
  const simBuildRoot = join(xcodeGenDir, 'build');
  const env = buildCleanEnv();
  const dryRun = values['dry-run'];

  try {
    if (!values['skip-stage']) {
      run('npm', ['run', 'native:ios:localize-art', '--', '--snapshot', snapshotDir], { dryRun, env });
    }

    if (!values['skip-build']) {
      run(
        'npm',
        [
          'run',
          'native:web',
          '--',
          '--set',
          join(snapshotDir, 'resources', 'set.json'),
          '--assets',
          join(snapshotDir, 'assets.json'),
          '--public-dir',
          join(snapshotDir, 'resources'),
          '--native-only',
          '--app-title',
          'Taproom',
        ],
        { dryRun, env },
      );

      if (!dryRun) {
        offloadHeavyAssets(webOutDir, xcodeAssetsDir);
      } else {
        console.log(`[dry-run] offload ${webOutDir}/{formats,sets/*/art} -> ${xcodeAssetsDir}`);
      }

      run(
        'npx',
        [
          'tauri',
          'ios',
          'build',
          '--debug',
          '--target',
          'aarch64-sim',
          '--no-sign',
          '--config',
          JSON.stringify({ build: { beforeBuildCommand: '' } }),
        ],
        { dryRun, env },
      );
    }

    const appPath = dryRun
      ? join(simBuildRoot, 'MTG Lab_iOS.Debug', 'iphonesimulator', 'MTG Lab.app')
      : findSimAppBundle(simBuildRoot);
    if (!appPath) {
      throw new Error(`Could not locate MTG Lab.app under ${simBuildRoot}`);
    }

    const available = dryRun
      ? new Map(MAIN_SIMULATORS.map((s) => [s.udid, { udid: s.udid, state: 'Booted' }]))
      : listSimulatorsByUdid(env);
    let installedCount = 0;

    for (const target of MAIN_SIMULATORS) {
      const dev = available.get(target.udid);
      if (!dev) {
        console.warn(`Skipping missing simulator ${target.name} (${target.udid})`);
        continue;
      }
      if (dev.state !== 'Booted') {
        run('xcrun', ['simctl', 'boot', target.udid], { dryRun, env });
        run('xcrun', ['simctl', 'bootstatus', target.udid, '-b'], { dryRun, env });
      }
      try {
        run('xcrun', ['simctl', 'terminate', target.udid, BUNDLE_ID], { dryRun, env });
      } catch {
        // App may not currently be running.
      }
      run('xcrun', ['simctl', 'install', target.udid, appPath], { dryRun, env });
      run('xcrun', ['simctl', 'launch', target.udid, BUNDLE_ID], { dryRun, env });
      installedCount += 1;
      console.log(`Synced ${target.name} (${target.udid})`);
    }

    if (installedCount === 0) {
      throw new Error('None of the configured MAIN_SIMULATORS are available on this host.');
    }
  } finally {
    if (!dryRun) {
      clearDirChildren(xcodeAssetsDir);
      try {
        execFileSync('git', ['checkout', '--', 'src-tauri/gen/apple/'], { cwd: repoRoot, stdio: 'ignore' });
      } catch {
        // Ignore if gen/apple is not tracked or already clean.
      }
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
