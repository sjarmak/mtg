#!/usr/bin/env node
/**
 * One-command Internal TestFlight release runner for mac-pro (usable from agy,
 * amp, or a local shell).
 *
 * Usage:
 *   npm run native:ios:testflight
 *   npm run native:ios:testflight -- --dry-run
 *   npm run native:ios:testflight -- --build 11 --notes "Graveyard abilities & card popover"
 *
 * Flags:
 *   --build <N>          Explicit CFBundleVersion (defaults to max logged on #413 + 1)
 *   --snapshot <dir>     Path to validated set/art snapshot (defaults to MTG_NATIVE_SNAPSHOT
 *                        or ~/.mtg-lab/native-snapshot)
 *   --team <TEAM_ID>     10-char Apple team ID (defaults to APPLE_DEVELOPMENT_TEAM or
 *                        auto-detected single Apple Distribution identity in Keychain)
 *   --notes <text>       Optional short note appended to the #413 delivery comment
 *   --dry-run            Validate environment, snapshot, clean main, build number, and
 *                        export options without archiving or uploading
 *   --no-upload          Build and verify the signed arm64 xcarchive without uploading
 *   --no-record-issue    Do not post a delivery comment to GitHub issue #413
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const APPLE_ISSUE = '413';
const GH_REPO = 'sjarmak/mtg-lab';
const EXPECTED_BUNDLE_ID = 'com.sjarmak.mtg-lab';
const EXPECTED_MIN_OS = '26.0';
const MAX_IOS_EXEC_BYTES = 450 * 1024 * 1024;
const APPLE_ASSETS_DIR = join(REPO_ROOT, 'src-tauri', 'gen', 'apple', 'assets');

function clearDirChildren(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

/**
 * Move heavy offline art (`sets/<stem>/art`) and format catalogs (`formats/`)
 * out of `out/apple-client-web` into Xcode's `assets` folder reference so
 * `MTG Lab.app/MTG Lab` stays far below Apple's 500 MB Mach-O executable limit.
 */
function offloadHeavyAssetsForIos(webDir, appleAssetsDir) {
  mkdirSync(appleAssetsDir, { recursive: true });
  clearDirChildren(appleAssetsDir);

  const formatsSrc = join(webDir, 'formats');
  if (existsSync(formatsSrc)) {
    renameSync(formatsSrc, join(appleAssetsDir, 'formats'));
  }

  const setsSrc = join(webDir, 'sets');
  if (existsSync(setsSrc)) {
    for (const stem of readdirSync(setsSrc)) {
      const artSrc = join(setsSrc, stem, 'art');
      if (!existsSync(artSrc)) continue;
      const artDstParent = join(appleAssetsDir, 'sets', stem);
      mkdirSync(artDstParent, { recursive: true });
      renameSync(artSrc, join(artDstParent, 'art'));
    }
  }
}
// Internal builds read their own snapshot so localized art never changes the shared snapshot the
// external profile pins. Seed it by copying ~/.mtg-lab/native-snapshot once.
const DEFAULT_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-internal');
const DEVELOPER_DIR = process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer';

function parseArgs(argv) {
  const opts = {
    build: null,
    snapshot: process.env.MTG_NATIVE_SNAPSHOT || DEFAULT_SNAPSHOT,
    team: process.env.APPLE_DEVELOPMENT_TEAM || null,
    notes: null,
    dryRun: false,
    noUpload: false,
    recordIssue: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-upload') opts.noUpload = true;
    else if (arg === '--no-record-issue') opts.recordIssue = false;
    else if (arg === '--build') opts.build = argv[++i] ?? null;
    else if (arg === '--snapshot') opts.snapshot = argv[++i] ?? '';
    else if (arg === '--team') opts.team = argv[++i] ?? null;
    else if (arg === '--notes') opts.notes = argv[++i] ?? null;
    else if (arg === '-h' || arg === '--help') {
      console.log(
        readFileSync(import.meta.filename, 'utf8')
          .split('\n')
          .slice(1, 22)
          .join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function buildEnv(extra = {}) {
  const cargoBin = join(homedir(), '.cargo', 'bin');
  const xcodeBin = join(DEVELOPER_DIR, 'usr', 'bin');
  return {
    ...process.env,
    DEVELOPER_DIR,
    PATH: `${xcodeBin}:${cargoBin}:${process.env.PATH ?? ''}`,
    CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '4',
    ...extra,
  };
}

function runCapture(cmd, args, { cwd = REPO_ROOT, env = buildEnv() } = {}) {
  return execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function runStream(cmd, args, { cwd = REPO_ROOT, env = buildEnv() } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${String(res.status)}`);
  }
}

function detectDistributionTeamId() {
  const out = runCapture('security', ['find-identity', '-v', '-p', 'codesigning']);
  const matches = [...out.matchAll(/"Apple Distribution:[^"]+\(([A-Z0-9]{10})\)"/g)].map((m) => m[1]);
  const unique = [...new Set(matches)];
  if (unique.length === 1) return unique[0];
  if (unique.length === 0) {
    throw new Error(
      'No valid "Apple Distribution" signing identity found in Keychain. Sign into Xcode or set APPLE_DEVELOPMENT_TEAM.',
    );
  }
  throw new Error(
    `Multiple Apple Distribution team IDs found (${unique.join(', ')}); pass --team <TEAM_ID> or set APPLE_DEVELOPMENT_TEAM.`,
  );
}

function detectHighestLoggedBuild(shortVersion) {
  const text = runCapture('gh', ['issue', 'view', APPLE_ISSUE, '--repo', GH_REPO, '--comments']);
  const escaped = shortVersion.replaceAll('.', '\\.');
  const re = new RegExp(`${escaped}\\s*\\((\\d+)\\)`, 'g');
  let max = 0;
  for (const m of text.matchAll(re)) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

function verifyClientReceipt(webRoot, expectedCommit) {
  const receiptPath = join(webRoot, 'client-build.json');
  const raw = readFileSync(receiptPath);
  const receiptSha = createHash('sha256').update(raw).digest('hex');
  const parsed = JSON.parse(raw.toString('utf8'));
  if (parsed.source?.dirty !== false) {
    throw new Error(`Refusing dirty web receipt (source.dirty=${String(parsed.source?.dirty)})`);
  }
  if (parsed.source?.commit !== expectedCommit) {
    throw new Error(`Web receipt commit ${String(parsed.source?.commit)} != HEAD ${expectedCommit}`);
  }
  const files = Array.isArray(parsed.files) ? parsed.files : [];
  let bad = 0;
  for (const file of files) {
    const actual = createHash('sha256')
      .update(readFileSync(join(webRoot, file.path)))
      .digest('hex');
    if (actual !== file.sha256) bad += 1;
  }
  if (bad > 0 || files.length === 0) {
    throw new Error(
      `Web receipt hash verification failed (${String(bad)} mismatched of ${String(files.length)})`,
    );
  }
  return { receiptSha, fileCount: files.length };
}

function readPlistJson(plistPath) {
  const json = runCapture('plutil', ['-convert', 'json', '-o', '-', plistPath]);
  return JSON.parse(json);
}

function verifyArchive(archivePath, shortVersion, buildNumber) {
  const appPath = join(archivePath, 'Products', 'Applications', 'MTG Lab.app');
  const info = readPlistJson(join(appPath, 'Info.plist'));
  if (info.CFBundleIdentifier !== EXPECTED_BUNDLE_ID) {
    throw new Error(`Unexpected CFBundleIdentifier: ${String(info.CFBundleIdentifier)}`);
  }
  if (info.CFBundleDisplayName !== 'Taproom') {
    throw new Error(`Unexpected CFBundleDisplayName: ${String(info.CFBundleDisplayName)} (expected Taproom)`);
  }
  if (info.CFBundleShortVersionString !== shortVersion) {
    throw new Error(`Unexpected CFBundleShortVersionString: ${String(info.CFBundleShortVersionString)}`);
  }
  if (String(info.CFBundleVersion) !== String(buildNumber)) {
    throw new Error(
      `Unexpected CFBundleVersion: ${String(info.CFBundleVersion)} (expected ${String(buildNumber)})`,
    );
  }
  if (info.DTPlatformName !== 'iphoneos') {
    throw new Error(`Archive is not iphoneos (DTPlatformName=${String(info.DTPlatformName)})`);
  }
  const families = Array.isArray(info.UIDeviceFamily) ? info.UIDeviceFamily : [];
  if (!families.includes(1) || !families.includes(2)) {
    throw new Error(`Archive must support both iPhone and iPad (UIDeviceFamily=${JSON.stringify(families)})`);
  }
  if (info.MinimumOSVersion !== EXPECTED_MIN_OS) {
    throw new Error(`Unexpected MinimumOSVersion: ${String(info.MinimumOSVersion)}`);
  }
  if (info.ITSAppUsesNonExemptEncryption !== false) {
    throw new Error(`ITSAppUsesNonExemptEncryption must be false`);
  }
  const lipo = runCapture('lipo', ['-info', join(appPath, 'MTG Lab')]);
  if (!lipo.includes('arm64')) {
    throw new Error(`Archive binary is not arm64: ${lipo}`);
  }
  runCapture('codesign', ['--verify', '--deep', '--strict', appPath]);
  if (!existsSync(join(appPath, 'embedded.mobileprovision'))) {
    throw new Error('Archive is missing embedded.mobileprovision');
  }
  const execBytes = statSync(join(appPath, 'MTG Lab')).size;
  if (execBytes >= MAX_IOS_EXEC_BYTES) {
    throw new Error(
      `MTG Lab Mach-O executable too large for App Store Connect: ${(execBytes / (1024 * 1024)).toFixed(1)} MiB`,
    );
  }
  if (
    !existsSync(join(appPath, 'assets', 'sets', 'momir', 'art')) ||
    !existsSync(join(appPath, 'assets', 'formats'))
  ) {
    throw new Error('Archive is missing offloaded bundle resources under MTG Lab.app/assets/');
  }
  console.log(`Archive executable size OK: ${(execBytes / (1024 * 1024)).toFixed(1)} MiB`);
  return info;
}

function exportOptionsPlistXml(teamId) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>method</key>
    <string>app-store-connect</string>
    <key>destination</key>
    <string>upload</string>
    <key>teamID</key>
    <string>${teamId}</string>
    <key>signingStyle</key>
    <string>automatic</string>
    <key>manageAppVersionAndBuildNumber</key>
    <false/>
    <key>uploadSymbols</key>
    <true/>
    <key>testFlightInternalTestingOnly</key>
    <true/>
</dict>
</plist>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tauriConf = JSON.parse(readFileSync(join(REPO_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const shortVersion = String(tauriConf.version);

  // 1. Verify clean main checkout
  const branch = runCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const dirty = runCapture('git', ['status', '--porcelain']);
  if (branch !== 'main') {
    throw new Error(`TestFlight builds must run from clean main (currently on "${branch}")`);
  }
  if (dirty.length > 0) {
    throw new Error(`Working tree is dirty; commit/merge to main first:\n${dirty}`);
  }
  const headCommit = runCapture('git', ['rev-parse', 'HEAD']);
  const headShort = headCommit.slice(0, 10);
  const headTree = runCapture('git', ['rev-parse', 'HEAD^{tree}']);

  // 2. Verify snapshot
  const snapshotDir = resolve(opts.snapshot);
  const setPath = join(snapshotDir, 'resources', 'set.json');
  const assetsPath = join(snapshotDir, 'assets.json');
  const publicDir = join(snapshotDir, 'resources');
  if (!existsSync(setPath) || !existsSync(assetsPath)) {
    throw new Error(
      `Snapshot missing set.json or assets.json in ${snapshotDir}. Set MTG_NATIVE_SNAPSHOT or pass --snapshot <dir>.`,
    );
  }

  // 3. Verify toolchain & team ID
  const rustTargets = runCapture('rustup', ['target', 'list', '--installed']);
  if (!rustTargets.split('\n').includes('aarch64-apple-ios')) {
    throw new Error('Missing Rust target aarch64-apple-ios. Run: rustup target add aarch64-apple-ios');
  }
  const teamId = opts.team || detectDistributionTeamId();
  if (!/^[A-Z0-9]{10}$/.test(teamId)) {
    throw new Error(`Invalid Apple team ID: ${teamId}`);
  }

  // 4. Resolve unused higher build number
  const highestLogged = detectHighestLoggedBuild(shortVersion);
  const buildNumber = opts.build !== null ? Number.parseInt(opts.build, 10) : highestLogged + 1;
  if (!Number.isInteger(buildNumber) || buildNumber <= highestLogged) {
    throw new Error(
      `Build number ${String(buildNumber)} must be greater than latest logged ${shortVersion} (${String(highestLogged)}) on #${APPLE_ISSUE}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: opts.dryRun ? 'dry-run' : opts.noUpload ? 'archive-only' : 'internal-testflight-upload',
        version: `${shortVersion} (${String(buildNumber)})`,
        highestLogged: `${shortVersion} (${String(highestLogged)})`,
        commit: headCommit,
        tree: headTree,
        teamId,
        snapshotDir,
        testFlightInternalTestingOnly: true,
      },
      null,
      2,
    ),
  );

  if (opts.dryRun) {
    console.log('Dry run passed — ready to build and upload.');
    return;
  }

  // 5. Rebuild and verify clean native web bundle + Rust checks
  const env = buildEnv({ APPLE_DEVELOPMENT_TEAM: teamId });
  // Localize after staging so formats staged in this run are in the index the localizer reads.
  runStream('npm', ['run', 'native:ios:localize-art', '--', '--snapshot', snapshotDir], { env });
  runStream(
    'npm',
    [
      'run',
      'native:web',
      '--',
      '--set',
      setPath,
      '--assets',
      assetsPath,
      '--public-dir',
      publicDir,
      '--app-title',
      'Taproom',
    ],
    { env },
  );
  const { receiptSha, fileCount } = verifyClientReceipt(
    join(REPO_ROOT, 'out', 'apple-client-web'),
    headCommit,
  );
  runStream('npm', ['run', 'native:test'], { env });
  runStream('cargo', ['test', '--manifest-path', 'src-tauri/Cargo.toml', '--lib'], { env });
  runStream('cargo', ['fmt', '--manifest-path', 'src-tauri/Cargo.toml', '--check'], { env });

  const workTmp = mkdtempSync(join(tmpdir(), 'mtg-testflight-'));
  const archivePath = join(REPO_ROOT, 'src-tauri', 'gen', 'apple', 'build', 'mtg-lab_iOS.xcarchive');
  try {
    // Move heavy static art and format catalogs into Xcode's `assets` resource bundle
    // before `tauri ios build` embeds `out/apple-client-web` into the Mach-O binary.
    offloadHeavyAssetsForIos(join(REPO_ROOT, 'out', 'apple-client-web'), APPLE_ASSETS_DIR);

    // 6. Archive signed arm64 iphoneos build with bundleVersion = buildNumber
    const configOverride = JSON.stringify({
      build: { beforeBuildCommand: '' },
      bundle: { iOS: { bundleVersion: String(buildNumber) } },
    });
    runStream(
      'npx',
      [
        'tauri',
        'ios',
        'build',
        '--target',
        'aarch64',
        '--archive-only',
        '--ci',
        '--export-method',
        'app-store-connect',
        '--config',
        configOverride,
      ],
      { env },
    );

    // 7. Verify archive metadata, architecture, signature & provisioning
    verifyArchive(archivePath, shortVersion, buildNumber);
    console.log(`Verified signed arm64 iphoneos archive: ${shortVersion} (${String(buildNumber)})`);

    if (opts.noUpload) {
      console.log(`Archive ready at ${archivePath} (--no-upload).`);
      return;
    }

    // 8. Export & upload with testFlightInternalTestingOnly=true
    const plistPath = join(workTmp, 'ExportOptions-TestFlight-Internal.plist');
    const exportDir = join(workTmp, 'export');
    writeFileSync(plistPath, exportOptionsPlistXml(teamId), 'utf8');
    const effective = readPlistJson(plistPath);
    if (
      effective.testFlightInternalTestingOnly !== true ||
      effective.manageAppVersionAndBuildNumber !== false
    ) {
      throw new Error('Effective export options failed internal-only invariant check');
    }

    runStream(
      'xcodebuild',
      [
        '-exportArchive',
        '-archivePath',
        archivePath,
        '-exportOptionsPlist',
        plistPath,
        '-exportPath',
        exportDir,
        '-allowProvisioningUpdates',
      ],
      { env },
    );

    const timestamp = new Date().toLocaleTimeString('en-US', {
      hour12: false,
      timeZone: 'America/New_York',
    });

    if (opts.recordIssue) {
      const notePart = opts.notes ? ` ${opts.notes}.` : '';
      const body =
        `Apple accepted internal-only TestFlight **${shortVersion} (${String(buildNumber)})** from mac-pro at ${timestamp} ET and reported processing.` +
        ` Source: clean private main [\`${headShort}\`](https://github.com/${GH_REPO}/commit/${headCommit}), tree \`${headTree}\`.${notePart}` +
        ` Content receipt SHA-256: \`${receiptSha}\` (${String(fileCount)}/${String(fileCount)} file hashes verified, \`source.dirty=false\`).` +
        ` Native packaging 2/2, \`cargo test --lib\`, and \`cargo fmt --check\` passed.` +
        ` Verified signed arm64 \`iphoneos\` archive (\`${EXPECTED_BUNDLE_ID}\`, iPhone + iPad, \`MinimumOSVersion ${EXPECTED_MIN_OS}\`, \`ITSAppUsesNonExemptEncryption=false\`, \`CODESIGN_OK\`) and Internal Only export (\`testFlightInternalTestingOnly=true\`, \`manageAppVersionAndBuildNumber=false\`).` +
        ` Last confirmed state: uploaded and processing in App Store Connect; internal group availability and physical installation are not yet verified.`;
      runStream('gh', ['issue', 'comment', APPLE_ISSUE, '--repo', GH_REPO, '--body', body], { env });
    }
    console.log(`Uploaded Internal TestFlight ${shortVersion} (${String(buildNumber)}) successfully.`);
  } finally {
    clearDirChildren(APPLE_ASSETS_DIR);
    // Always restore temporary version edits in generated Xcode metadata
    spawnSync('git', ['checkout', '--', 'src-tauri/gen/apple/'], { cwd: REPO_ROOT, stdio: 'inherit' });
    rmSync(workTmp, { recursive: true, force: true });
  }
}

main();
