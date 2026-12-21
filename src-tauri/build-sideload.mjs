/**
 * Public Taproom sideload packager (`out/sideload/`).
 *
 *   npm run native:sideload [-- [options]]
 *
 * Derives clean public official-only snapshots from `~/.mtg-lab/native-snapshot-internal`
 * (`~/.mtg-lab/native-snapshot-public` for full offline builds, and
 * `~/.mtg-lab/native-snapshot-public-slim` with online Scryfall art URLs),
 * verifies zero private-noun leaks and zero Forge bridge references, and builds:
 *   1. `Taproom-latest-android-aarch64.apk` + `.sha256` (offline, locally signed)
 *   2. `Taproom-latest-ios-slim.ipa` + `.sha256` (unsigned arm64, online Scryfall art)
 *   3. `Taproom-latest-ios-offline.ipa` + `.sha256` (unsigned arm64, full offline art)
 *   4. `manifest.json` (version, commit, buildDate, sizes, sha256 checksums)
 *
 * Pass `--web-only` to refresh only `out/apple-client-web` from the public snapshot.
 */
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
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
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildNativeWeb } from './build-web.mjs';
import { applyExemptions, externalTerms, scanBundle } from './external/scan.ts';
import { auditBundleArt } from '../packages/ui/tools/verify-bundle-art.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APPLE_ASSETS_DIR = join(ROOT, 'src-tauri', 'gen', 'apple', 'assets');
const DEFAULT_INTERNAL_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-internal');
const DEFAULT_PUBLIC_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-public');
const DEFAULT_SLIM_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-public-slim');
const DEFAULT_KEYSTORE_DIR = join(homedir(), '.mtg-lab', 'android');
const APP_TITLE = 'Taproom';
const BUNDLE_IDENTIFIER = 'com.sjarmak.taproom';
const SLIM_IMG_SRC = "img-src 'self' data: blob: https://cards.scryfall.io https://api.scryfall.com/cards/";
const OFFLINE_IMG_SRC = "img-src 'self' data: blob:";
const TAPROOM_D20_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="100" fill="#201b17"/><polygon points="256,56 436,158 436,354 256,456 76,354 76,158" fill="#d9c69e" stroke="#f0e4ca" stroke-width="10" stroke-linejoin="round"/><polygon points="256,120 374,324 138,324" fill="#dfceaa" stroke="#f2e7cf" stroke-width="8" stroke-linejoin="round"/><polyline points="256,56 256,120 436,158 374,324 436,354 256,456 374,324 138,324 256,456 76,354 138,324 76,158 256,120" fill="none" stroke="#f2e7cf" stroke-width="7" stroke-linejoin="round"/><text x="256" y="294" text-anchor="middle" font-family="ui-monospace,monospace" font-weight="700" font-size="108" fill="#1f2225">20</text></svg>';

const USAGE = `Usage: npm run native:sideload [-- [options]]

Options:
  --snapshot <dir>     Internal snapshot source (default: ~/.mtg-lab/native-snapshot-internal)
  --out <dir>          Output directory (default: out/sideload)
  --web-only           Stage public snapshot & build out/apple-client-web only, then exit
  --skip-android       Skip Taproom-latest-android-aarch64.apk
  --skip-ios-slim      Skip Taproom-latest-ios-slim.ipa
  --skip-ios-offline   Skip Taproom-latest-ios-offline.ipa
  -h, --help           Show this help text
`;

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) =>
    entry.isDirectory() ? walkFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function clearDirChildren(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

function runChecked(cmd, args, env, capture = false) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    env,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: capture ? 'utf8' : undefined,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${String(res.status)}`);
  }
  return capture ? String(res.stdout).trim() : '';
}

function offloadHeavyAssetsForIos(webOutDir, xcodeAssetsDir) {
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

function readExternalProfile() {
  return JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'external', 'profile.json'), 'utf8'));
}

function createChunkRewriter(profile) {
  const rewrites = profile.chunkRewrites ?? [];
  const stripBlockComments = Boolean(profile.stripLineStartBlockComments);
  return (code) => {
    let out = code;
    for (const { find, pattern, replace } of rewrites) {
      const source = pattern ?? find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(source, 'g');
      if (re.test(out)) {
        out = out.replace(new RegExp(source, 'g'), () => replace);
      }
    }
    return stripBlockComments ? out.replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\n?/gm, '') : out;
  };
}

/** Official Momir Basic / Un-set / Bloomburrow card text that coincides by hash with derived terms. */
const OFFICIAL_MOMIR_CARD_EXEMPTIONS = [
  {
    tag: '47ae1b103b16',
    files: '^(?:assets/)?formats/momir-basic/presentation-shard-[^/]+\\.json$',
    max: 2,
    why: 'Official Magic Contraption rules text in Momir presentation shards',
  },
  {
    tag: '20f40b96e8f2',
    files: '^(?:assets/)?(?:formats/momir-basic/presentation-shard-[^/]+\\.json|sets/npf/set\\.json)$',
    max: 10,
    why: 'Chance term overlap in official Momir creature shards',
  },
  {
    tag: '162094c4d871',
    files: '^(?:assets/)?(?:formats/momir-basic/presentation-shard-[^/]+\\.json|sets/npf/set\\.json)$',
    max: 4,
    why: 'Chance term overlap in official Momir creature shards',
  },
  {
    tag: '1fc148378903',
    files: '^(?:assets/)?formats/momir-basic/presentation-shard-[^/]+\\.json$',
    max: 1,
    why: 'Official Bloomburrow legendary creature name in Momir presentation shards',
  },
];

function allExemptions(profile) {
  return [...(profile.scanExemptions ?? []), ...OFFICIAL_MOMIR_CARD_EXEMPTIONS];
}

function assertCleanWebBundle(webDir, profile, terms) {
  const raw = scanBundle(webDir, terms);
  const remaining = applyExemptions(raw, allExemptions(profile));
  if (remaining.length > 0) {
    const sample = remaining
      .slice(0, 10)
      .map((f) => `${f.term} in ${f.file} (${f.where})`)
      .join('; ');
    throw new Error(`Public web bundle leak check failed (${remaining.length} findings): ${sample}`);
  }
  for (const { why, text } of profile.absentFromWebScripts ?? []) {
    const hits = walkFiles(webDir).filter((p) => p.endsWith('.js') && readFileSync(p, 'utf8').includes(text));
    if (hits.length > 0) {
      throw new Error(`Absent-from-scripts invariant failed (${why}): "${text}" in ${hits.join(', ')}`);
    }
  }
  console.log(`Web bundle leak gate clean (${raw.length - remaining.length} pinned exemptions).`);
}

function buildLocalToRemoteMap(printedArtAliases) {
  const map = new Map();
  for (const [remote, local] of Object.entries(printedArtAliases ?? {})) {
    if (!local || local.startsWith('http')) continue;
    if (!map.has(local)) {
      map.set(local, remote);
    } else if (
      remote.includes('cards.scryfall.io') &&
      !String(map.get(local)).includes('cards.scryfall.io')
    ) {
      map.set(local, remote);
    }
  }
  return map;
}

function isUnderExcludedSet(relPosix, excludedStems) {
  const parts = relPosix.split('/');
  return parts[0] === 'sets' && parts.length >= 2 && excludedStems.has(parts[1]);
}

function rewriteManifestToRemote(doc, localToRemote, unrewrittenLocalTargets) {
  let changed = false;
  if (doc && typeof doc.art === 'object' && doc.art !== null && !Array.isArray(doc.art)) {
    for (const [key, value] of Object.entries(doc.art)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item && typeof item.href === 'string' && !item.href.startsWith('http')) {
            const remote = localToRemote.get(item.href);
            if (remote !== undefined) {
              item.href = remote;
              changed = true;
            } else {
              unrewrittenLocalTargets.add(item.href.replace(/^\//, ''));
            }
          }
        }
      } else if (typeof value === 'string' && !value.startsWith('http')) {
        const remote = localToRemote.get(value);
        if (remote !== undefined) {
          doc.art[key] = remote;
          changed = true;
        } else {
          unrewrittenLocalTargets.add(value.replace(/^\//, ''));
        }
      }
    }
  }
  if (doc && typeof doc.backArt === 'object' && doc.backArt !== null) {
    for (const [key, value] of Object.entries(doc.backArt)) {
      if (typeof value === 'string' && !value.startsWith('http')) {
        const remote = localToRemote.get(value);
        if (remote !== undefined) {
          doc.backArt[key] = remote;
          changed = true;
        } else {
          unrewrittenLocalTargets.add(value.replace(/^\//, ''));
        }
      }
    }
  }
  return changed;
}

/**
 * Builds a clean official-only public snapshot directory from an internal snapshot.
 * `slim === true` strips local set art images whose URLs invert back to Scryfall HTTPS URLs
 * and omits `printedArtAliases` so the online-art bundle verifies cleanly without local art files.
 */
function derivePublicSnapshot(sourceDir, targetDir, slim) {
  const srcRes = join(sourceDir, 'resources');
  const srcAssetsPath = join(sourceDir, 'assets.json');
  const srcIndexPath = join(srcRes, 'sets', 'index.json');
  if (!existsSync(srcAssetsPath) || !existsSync(srcIndexPath)) {
    throw new Error(`Incomplete internal snapshot at ${sourceDir}`);
  }

  const srcAssets = JSON.parse(readFileSync(srcAssetsPath, 'utf8'));
  const srcSetsIndex = JSON.parse(readFileSync(srcIndexPath, 'utf8'));
  const excludedStems = new Set();
  const excludedCodes = new Set();
  const officialSets = [];
  for (const row of srcSetsIndex.sets ?? []) {
    if (row.origin === 'official') {
      officialSets.push(row);
    } else {
      if (typeof row.stem === 'string' && row.stem.length > 0) excludedStems.add(row.stem);
      if (typeof row.code === 'string' && row.code.length > 0) excludedCodes.add(row.code.toUpperCase());
    }
  }
  if (officialSets.length === 0) {
    throw new Error(`No official sets found in ${srcIndexPath}`);
  }

  const officialDefaultRow = officialSets.find((row) => row.stem === 'rtr') ?? officialSets[0];
  const fallbackSetCandidates = [
    join(srcRes, 'sets', officialDefaultRow.stem, 'native-limited-set.json'),
    join(srcRes, 'sets', officialDefaultRow.stem, 'set.json'),
  ];
  const officialRootSetSrc = fallbackSetCandidates.find((p) => existsSync(p));
  if (officialRootSetSrc === undefined) {
    throw new Error(`Unable to locate fallback official set document for ${officialDefaultRow.stem}`);
  }

  const localToRemote = slim ? buildLocalToRemoteMap(srcAssets.printedArtAliases) : new Map();
  const unrewrittenLocalTargets = new Set();

  rmSync(targetDir, { recursive: true, force: true });
  const dstRes = join(targetDir, 'resources');
  mkdirSync(dstRes, { recursive: true });

  const keptPaths = new Set();

  // Pass 1: copy official manifest files (skipping precons.json, set.json, and non-official sets)
  for (const entry of srcAssets.files ?? []) {
    const rel = String(entry.path ?? '').replace(/\\/g, '/');
    if (!rel || rel === 'precons.json' || rel === 'set.json') continue;
    if (rel.startsWith('art/') && rel !== 'art/native-tables.json' && !rel.startsWith('art/native-table/')) {
      continue;
    }
    if (isUnderExcludedSet(rel, excludedStems)) continue;
    if (rel.startsWith('set-icons/') && rel.endsWith('.svg')) {
      const iconCode = rel.slice('set-icons/'.length, -'.svg'.length).toUpperCase();
      if (excludedCodes.has(iconCode)) continue;
    }
    const absSrc = join(srcRes, rel);
    if (!existsSync(absSrc)) continue;
    const absDst = join(dstRes, rel);
    mkdirSync(dirname(absDst), { recursive: true });
    copyFileSync(absSrc, absDst);
    keptPaths.add(rel);
  }

  // Replace top-level set.json with the official default set document
  copyFileSync(officialRootSetSrc, join(dstRes, 'set.json'));
  keptPaths.add('set.json');

  // Filter art/native-tables.json to official allowlisted prefixes and prune orphaned images
  const nativeTablesPath = join(dstRes, 'art', 'native-tables.json');
  if (existsSync(nativeTablesPath)) {
    const allowedPrefixes = new Set([
      ...officialSets.map((row) => String(row.stem ?? '').toLowerCase()),
      'mom',
      'forge',
    ]);
    const nativeTables = JSON.parse(readFileSync(nativeTablesPath, 'utf8'));
    const referencedTableImgs = new Set();
    if (nativeTables && typeof nativeTables.art === 'object' && nativeTables.art !== null) {
      const nextArt = {};
      for (const [key, entries] of Object.entries(nativeTables.art)) {
        const prefix = key.split('-')[0].toLowerCase();
        if (!allowedPrefixes.has(prefix)) continue;
        nextArt[key] = entries;
        if (Array.isArray(entries)) {
          for (const item of entries) {
            if (item && typeof item.href === 'string' && !item.href.startsWith('http')) {
              referencedTableImgs.add(item.href.replace(/^\//, ''));
            }
          }
        }
      }
      nativeTables.art = nextArt;
      writeFileSync(nativeTablesPath, `${JSON.stringify(nativeTables)}\n`, 'utf8');
    }
    for (const rel of [...keptPaths]) {
      if (rel.startsWith('art/native-table/') && !referencedTableImgs.has(rel)) {
        rmSync(join(dstRes, rel), { force: true });
        keptPaths.delete(rel);
      }
    }
  }

  // Filter sets/index.json to official sets only and ensure `selected` points to an official set
  const selectedStem = officialSets.some((row) => row.stem === srcSetsIndex.selected)
    ? srcSetsIndex.selected
    : officialDefaultRow.stem;
  writeFileSync(
    join(dstRes, 'sets', 'index.json'),
    `${JSON.stringify({ ...srcSetsIndex, selected: selectedStem, sets: officialSets }, null, 2)}\n`,
    'utf8',
  );
  keptPaths.add('sets/index.json');

  // Filter formats/index.json if present
  const formatsIdxPath = join(dstRes, 'formats', 'index.json');
  if (existsSync(formatsIdxPath)) {
    const formatsIdx = JSON.parse(readFileSync(formatsIdxPath, 'utf8'));
    if (Array.isArray(formatsIdx.formats)) {
      formatsIdx.formats = formatsIdx.formats.filter(
        (row) => !excludedStems.has(String(row.id ?? '').toLowerCase()),
      );
    }
    writeFileSync(formatsIdxPath, `${JSON.stringify(formatsIdx, null, 2)}\n`, 'utf8');
    keptPaths.add('formats/index.json');
  }

  // Pass 2 (slim only): rewrite art manifests back to Scryfall URLs and prune redundant images
  if (slim) {
    for (const rel of [...keptPaths]) {
      if (
        rel === 'art/native-tables.json' ||
        rel.endsWith('/art.json') ||
        rel.endsWith('/commander-table.json')
      ) {
        const absFile = join(dstRes, rel);
        const doc = JSON.parse(readFileSync(absFile, 'utf8'));
        if (rewriteManifestToRemote(doc, localToRemote, unrewrittenLocalTargets)) {
          writeFileSync(absFile, `${JSON.stringify(doc)}\n`, 'utf8');
        }
      }
    }
    for (const rel of [...keptPaths]) {
      if (
        (/^sets\/[^/]+\/art\//.test(rel) || rel.startsWith('art/native-table/')) &&
        localToRemote.has(rel) &&
        !unrewrittenLocalTargets.has(rel)
      ) {
        rmSync(join(dstRes, rel), { force: true });
        keptPaths.delete(rel);
      }
    }
  }

  // Recompute file manifest + clean setIcons & printedArtAliases
  const dstFiles = [...keptPaths]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((rel) => ({ path: rel, sha256: sha256Hex(readFileSync(join(dstRes, rel))) }));

  const keptSetIcons = String(srcAssets.setIcons ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((code) => code.length > 0 && !excludedCodes.has(code.toUpperCase()));

  const dstAssets = {
    formatVersion: srcAssets.formatVersion ?? 1,
    symbolSet: srcAssets.symbolSet ?? 'local',
    setIcons: keptSetIcons.join(','),
    files: dstFiles,
  };

  if (!slim && srcAssets.printedArtAliases && typeof srcAssets.printedArtAliases === 'object') {
    const keptAliases = {};
    const dstPathSet = new Set(dstFiles.map((f) => f.path));
    for (const [remote, local] of Object.entries(srcAssets.printedArtAliases)) {
      if (typeof local === 'string' && dstPathSet.has(local.replace(/^\//, ''))) {
        keptAliases[remote] = local;
      }
    }
    dstAssets.printedArtAliases = keptAliases;
  }

  if (Array.isArray(srcAssets.limitations)) {
    dstAssets.limitations = srcAssets.limitations;
  }

  writeFileSync(join(targetDir, 'assets.json'), `${JSON.stringify(dstAssets, null, 2)}\n`, 'utf8');
  console.log(
    `Derived ${slim ? 'slim' : 'offline'} public snapshot at ${targetDir} (${officialSets.length} official sets, ${dstFiles.length} files).`,
  );
}

function buildCleanBaseEnv() {
  const env = { ...process.env };
  delete env['MTG_REQUIRE_FORGE'];
  delete env['MTG_REQUIRE_FORGE_BRIDGE'];
  delete env['MTG_REQUIRE_OBSERVED_FORGE'];
  delete env['MTG_REQUIRE_FORGE_CONFORMANCE'];
  delete env['TAURI_ENV_MTG_LAB_ORIGIN'];
  delete env['CARGO_ENCODED_RUSTFLAGS'];
  delete env['APPLE_DEVELOPMENT_TEAM'];
  env['DEVELOPER_DIR'] = '/Applications/Xcode.app/Contents/Developer';
  env['PATH'] =
    `/Applications/Xcode.app/Contents/Developer/usr/bin:${join(homedir(), '.cargo', 'bin')}:${env['PATH'] ?? ''}`;
  env['CARGO_BUILD_JOBS'] = env['CARGO_BUILD_JOBS'] ?? '4';
  return env;
}

function firstExisting(candidates) {
  return candidates.find((c) => c !== undefined && c !== '' && existsSync(c));
}

function compareVersionsDesc(a, b) {
  const pa = a.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const pb = b.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

function newestSubdir(dir, label) {
  if (!existsSync(dir)) throw new Error(`Missing Android ${label} directory at ${dir}`);
  const versions = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort(compareVersionsDesc);
  if (versions.length === 0) throw new Error(`No Android ${label} found in ${dir}`);
  return join(dir, versions[0]);
}

function resolveAndroidToolchain(baseEnv) {
  const home = homedir();
  const javaHome = firstExisting([
    process.env['JAVA_HOME'],
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
  ]);
  if (javaHome === undefined || !existsSync(join(javaHome, 'bin', 'keytool'))) {
    throw new Error('JDK 17 (JAVA_HOME with bin/keytool) was not found for Android build.');
  }
  const androidHome = firstExisting([
    process.env['ANDROID_HOME'],
    process.env['ANDROID_SDK_ROOT'],
    join(home, 'Library', 'Android', 'sdk'),
    join(home, 'Android', 'Sdk'),
  ]);
  if (androidHome === undefined) {
    throw new Error('Android SDK (ANDROID_HOME) was not found.');
  }
  const ndkHome =
    firstExisting([process.env['NDK_HOME'], process.env['ANDROID_NDK_HOME']]) ??
    newestSubdir(join(androidHome, 'ndk'), 'NDK');
  const buildToolsDir = newestSubdir(join(androidHome, 'build-tools'), 'build-tools');
  const env = {
    ...baseEnv,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    NDK_HOME: ndkHome,
    PATH: [
      join(home, '.cargo', 'bin'),
      join(javaHome, 'bin'),
      join(androidHome, 'platform-tools'),
      buildToolsDir,
      baseEnv['PATH'] ?? '',
    ].join(':'),
  };
  return { buildToolsDir, env };
}

function ensureLocalKeystore() {
  mkdirSync(DEFAULT_KEYSTORE_DIR, { recursive: true, mode: 0o700 });
  const keystorePath = join(DEFAULT_KEYSTORE_DIR, 'taproom-release.keystore');
  const credsPath = join(DEFAULT_KEYSTORE_DIR, 'keystore.json');
  if (!existsSync(keystorePath) || !existsSync(credsPath)) {
    throw new Error(
      `Missing persistent Android keystore at ${DEFAULT_KEYSTORE_DIR}. Run "npm run native:android:apk" once or provide keystore.json.`,
    );
  }
  chmodSync(keystorePath, 0o600);
  const creds = JSON.parse(readFileSync(credsPath, 'utf8'));
  return { keystorePath, alias: creds.alias, storepass: creds.storepass, keypass: creds.keypass };
}

function writeArtifactAndDigest(srcPath, destPath) {
  mkdirSync(dirname(destPath), { recursive: true });
  copyFileSync(srcPath, destPath);
  const bytes = readFileSync(destPath);
  const sha256 = sha256Hex(bytes);
  writeFileSync(`${destPath}.sha256`, `${sha256}  ${destPath.split('/').pop()}\n`, 'utf8');
  return { filename: destPath.split('/').pop(), sha256, size: bytes.length };
}

function assertBinaryFreeOfForge(bytes, label) {
  for (const marker of ['Remote Forge is not configured', 'lab_request', 'TAURI_ENV_MTG_LAB_ORIGIN']) {
    if (bytes.includes(Buffer.from(marker, 'latin1'))) {
      throw new Error(`Forge bridge marker leaked into ${label}: ${marker}`);
    }
  }
}

async function buildAndroidApkArtifact({ publicSnapshot, outDir, tauriConf, profile, terms, baseEnv }) {
  const webOut = join(ROOT, 'out', 'apple-client-web');
  await buildNativeWeb({
    outDir: webOut,
    setPath: join(publicSnapshot, 'resources', 'set.json'),
    assetsPath: join(publicSnapshot, 'assets.json'),
    publicDir: join(publicSnapshot, 'resources'),
    commanderTablePath: null,
    appTitle: APP_TITLE,
    iconSvg: TAPROOM_D20_ICON_SVG,
    nativeOnly: true,
    hideCommander: false,
    rewriteChunk: createChunkRewriter(profile),
  });
  assertCleanWebBundle(webOut, profile, terms);

  const toolchain = resolveAndroidToolchain(baseEnv);
  const offlineCsp = tauriConf.app.security.csp.replace(/img-src [^;]*/, OFFLINE_IMG_SRC);
  const androidConfig = JSON.stringify({
    productName: APP_TITLE,
    identifier: BUNDLE_IDENTIFIER,
    build: { beforeBuildCommand: null },
    app: { security: { csp: offlineCsp } },
  });

  if (!existsSync(join(ROOT, 'src-tauri', 'gen', 'android'))) {
    runChecked(
      'npm',
      ['run', 'tauri', '--', 'android', 'init', '--ci', '--skip-targets-install', '--config', androidConfig],
      toolchain.env,
    );
  }
  runChecked(
    'npm',
    [
      'run',
      'tauri',
      '--',
      'android',
      'build',
      '--apk',
      '--target',
      'aarch64',
      '--ci',
      '--features',
      'external',
      '--config',
      androidConfig,
    ],
    toolchain.env,
  );

  const apkRoot = join(ROOT, 'src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'apk');
  const candidates = walkFiles(apkRoot).filter((p) => p.endsWith('.apk') && p.includes('/release/'));
  candidates.sort((a, b) => (b.includes('arm64') ? 1 : 0) - (a.includes('arm64') ? 1 : 0));
  if (candidates.length === 0) throw new Error(`No release APK found under ${apkRoot}`);

  const rawApk = candidates[0];
  const creds = ensureLocalKeystore();
  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-sideload-apk-'));
  try {
    const alignedApk = join(workTmp, 'aligned.apk');
    const signedApk = join(workTmp, 'signed.apk');
    runChecked(
      join(toolchain.buildToolsDir, 'zipalign'),
      ['-f', '-p', '4', rawApk, alignedApk],
      toolchain.env,
    );
    runChecked(
      join(toolchain.buildToolsDir, 'apksigner'),
      [
        'sign',
        '--ks',
        creds.keystorePath,
        '--ks-key-alias',
        creds.alias,
        '--ks-pass',
        `pass:${creds.storepass}`,
        '--key-pass',
        `pass:${creds.keypass}`,
        '--out',
        signedApk,
        alignedApk,
      ],
      toolchain.env,
    );
    runChecked(join(toolchain.buildToolsDir, 'apksigner'), ['verify', '--verbose', signedApk], toolchain.env);
    const soTmp = join(workTmp, 'so');
    mkdirSync(soTmp, { recursive: true });
    execFileSync('unzip', ['-j', '-o', '-qq', signedApk, 'lib/arm64-v8a/libmtg_lab_lib.so', '-d', soTmp], {
      cwd: ROOT,
    });
    assertBinaryFreeOfForge(readFileSync(join(soTmp, 'libmtg_lab_lib.so')), 'Android libmtg_lab_lib.so');

    const destApk = join(outDir, 'Taproom-latest-android-aarch64.apk');
    const meta = writeArtifactAndDigest(signedApk, destApk);
    return {
      ...meta,
      platform: 'android',
      mode: 'offline',
      bundleIdentifier: BUNDLE_IDENTIFIER,
    };
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

async function buildIosIpaArtifact({
  snapshotDir,
  slim,
  outFilename,
  outDir,
  tauriConf,
  profile,
  terms,
  baseEnv,
}) {
  const webOut = join(ROOT, 'out', 'apple-client-web');
  await buildNativeWeb({
    outDir: webOut,
    setPath: join(snapshotDir, 'resources', 'set.json'),
    assetsPath: join(snapshotDir, 'assets.json'),
    publicDir: join(snapshotDir, 'resources'),
    commanderTablePath: null,
    appTitle: APP_TITLE,
    iconSvg: TAPROOM_D20_ICON_SVG,
    nativeOnly: true,
    hideCommander: false,
    rewriteChunk: createChunkRewriter(profile),
  });
  if (slim) {
    const audit = auditBundleArt({ clientDir: webOut, requireLocal: false });
    if (!audit.ok) {
      throw new Error(`Slim bundle art check failed:\n${audit.issues.slice(0, 12).join('\n')}`);
    }
  }
  assertCleanWebBundle(webOut, profile, terms);

  clearDirChildren(APPLE_ASSETS_DIR);
  if (!slim) {
    offloadHeavyAssetsForIos(webOut, APPLE_ASSETS_DIR);
  }

  const csp = tauriConf.app.security.csp.replace(/img-src [^;]*/, slim ? SLIM_IMG_SRC : OFFLINE_IMG_SRC);
  const trackedAppleFiles = [
    'src-tauri/gen/apple/mtg-lab_iOS/Info.plist',
    'src-tauri/gen/apple/mtg-lab.xcodeproj/project.pbxproj',
  ];

  const makeIosConfig = (minOs) =>
    JSON.stringify({
      productName: APP_TITLE,
      identifier: BUNDLE_IDENTIFIER,
      build: { beforeBuildCommand: null },
      bundle: {
        iOS: {
          minimumSystemVersion: minOs,
        },
      },
      app: { security: { csp } },
    });

  const runIosBuild = (minOs) => {
    runChecked(
      'npx',
      [
        'tauri',
        'ios',
        'build',
        '--target',
        'aarch64',
        '--ci',
        '--no-sign',
        '--features',
        'external',
        '--archive-only',
        '--export-method',
        'app-store-connect',
        '--config',
        makeIosConfig(minOs),
      ],
      baseEnv,
    );
  };

  try {
    try {
      runIosBuild('16.0');
    } catch {
      const configuredMinOs = String(tauriConf.bundle?.iOS?.minimumSystemVersion ?? '26.0');
      console.warn(`iOS archive with minimumSystemVersion=16.0 failed; retrying with ${configuredMinOs}...`);
      runIosBuild(configuredMinOs);
    }

    const appsDir = join(
      ROOT,
      'src-tauri',
      'gen',
      'apple',
      'build',
      'mtg-lab_iOS.xcarchive',
      'Products',
      'Applications',
    );
    const appName = readdirSync(appsDir).find((name) => name.endsWith('.app'));
    if (appName === undefined) {
      throw new Error(`No .app bundle found under ${appsDir}`);
    }
    const builtAppPath = join(appsDir, appName);

    const workTmp = mkdtempSync(join(tmpdir(), 'taproom-sideload-ipa-'));
    try {
      const payloadDir = join(workTmp, 'Payload');
      mkdirSync(payloadDir, { recursive: true });
      const dstApp = join(payloadDir, `${APP_TITLE}.app`);
      execFileSync('ditto', [builtAppPath, dstApp], { cwd: ROOT });

      // Ensure neutral display name, bundle identifier, and stripped provisioning/signature
      const plistPath = join(dstApp, 'Info.plist');
      execFileSync('plutil', ['-replace', 'CFBundleDisplayName', '-string', APP_TITLE, plistPath]);
      execFileSync('plutil', ['-replace', 'CFBundleName', '-string', APP_TITLE, plistPath]);
      execFileSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', BUNDLE_IDENTIFIER, plistPath]);
      rmSync(join(dstApp, 'embedded.mobileprovision'), { force: true });
      rmSync(join(dstApp, '_CodeSignature'), { recursive: true, force: true });
      const plistJson = JSON.parse(
        execFileSync('plutil', ['-convert', 'json', '-o', '-', plistPath], { encoding: 'utf8' }),
      );
      const exeName = String(plistJson.CFBundleExecutable ?? 'MTG Lab');
      const exePath = join(dstApp, exeName);
      spawnSync('codesign', ['--remove-signature', dstApp], { stdio: 'ignore' });
      spawnSync('codesign', ['--remove-signature', exePath], { stdio: 'ignore' });

      const lipoOut = runChecked('lipo', ['-info', exePath], baseEnv, true);
      if (!lipoOut.includes('arm64')) {
        throw new Error(`Expected arm64 iOS binary, got: ${lipoOut}`);
      }
      assertBinaryFreeOfForge(readFileSync(exePath), `iOS ${outFilename} (${exeName})`);

      const exeRel = relative(dstApp, exePath);
      const appFindings = scanBundle(dstApp, terms, [exeRel]).map((f) =>
        f.file === exeRel ? { ...f, file: 'MTG Lab' } : f,
      );
      const remaining = applyExemptions(appFindings, allExemptions(profile));
      if (remaining.length > 0) {
        const sample = remaining
          .slice(0, 10)
          .map((f) => `${f.term} in ${f.file} (${f.where})`)
          .join('; ');
        throw new Error(`iOS .app leak check failed (${remaining.length} findings): ${sample}`);
      }

      const rawIpa = join(workTmp, outFilename);
      execFileSync('zip', ['-r', '-y', '-q', rawIpa, 'Payload'], { cwd: workTmp });
      const destIpa = join(outDir, outFilename);
      const meta = writeArtifactAndDigest(rawIpa, destIpa);
      return {
        ...meta,
        platform: 'ios',
        mode: slim ? 'slim-online-art' : 'offline',
        bundleIdentifier: BUNDLE_IDENTIFIER,
        minOSVersion: String(plistJson.MinimumOSVersion ?? '16.0'),
        bundleVersion: String(plistJson.CFBundleVersion ?? '1'),
      };
    } finally {
      rmSync(workTmp, { recursive: true, force: true });
    }
  } finally {
    clearDirChildren(APPLE_ASSETS_DIR);
    spawnSync('git', ['checkout', '--', ...trackedAppleFiles], { cwd: ROOT, stdio: 'inherit' });
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: 'string' },
      out: { type: 'string' },
      'web-only': { type: 'boolean', default: false },
      'skip-android': { type: 'boolean', default: false },
      'skip-ios-slim': { type: 'boolean', default: false },
      'skip-ios-offline': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const baseEnv = buildCleanBaseEnv();
  const internalSnapshot = resolve(
    values.snapshot ?? process.env['MTG_NATIVE_SNAPSHOT_INTERNAL'] ?? DEFAULT_INTERNAL_SNAPSHOT,
  );
  const outDir = resolve(ROOT, values.out ?? join('out', 'sideload'));
  const tauriConf = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const profile = readExternalProfile();
  const terms = externalTerms();

  derivePublicSnapshot(internalSnapshot, DEFAULT_PUBLIC_SNAPSHOT, false);

  if (values['web-only']) {
    const webOut = join(ROOT, 'out', 'apple-client-web');
    await buildNativeWeb({
      outDir: webOut,
      setPath: join(DEFAULT_PUBLIC_SNAPSHOT, 'resources', 'set.json'),
      assetsPath: join(DEFAULT_PUBLIC_SNAPSHOT, 'assets.json'),
      publicDir: join(DEFAULT_PUBLIC_SNAPSHOT, 'resources'),
      commanderTablePath: null,
      appTitle: APP_TITLE,
      iconSvg: TAPROOM_D20_ICON_SVG,
      nativeOnly: true,
      hideCommander: false,
      rewriteChunk: createChunkRewriter(profile),
    });
    assertCleanWebBundle(webOut, profile, terms);
    console.log(`Public offline web bundle staged cleanly at ${webOut}.`);
    return;
  }

  derivePublicSnapshot(internalSnapshot, DEFAULT_SLIM_SNAPSHOT, true);
  mkdirSync(outDir, { recursive: true });

  const artifacts = [];
  if (!values['skip-android']) {
    artifacts.push(
      await buildAndroidApkArtifact({
        publicSnapshot: DEFAULT_PUBLIC_SNAPSHOT,
        outDir,
        tauriConf,
        profile,
        terms,
        baseEnv,
      }),
    );
  }
  if (!values['skip-ios-slim']) {
    artifacts.push(
      await buildIosIpaArtifact({
        snapshotDir: DEFAULT_SLIM_SNAPSHOT,
        slim: true,
        outFilename: 'Taproom-latest-ios-slim.ipa',
        outDir,
        tauriConf,
        profile,
        terms,
        baseEnv,
      }),
    );
  }
  if (!values['skip-ios-offline']) {
    artifacts.push(
      await buildIosIpaArtifact({
        snapshotDir: DEFAULT_PUBLIC_SNAPSHOT,
        slim: false,
        outFilename: 'Taproom-latest-ios-offline.ipa',
        outDir,
        tauriConf,
        profile,
        terms,
        baseEnv,
      }),
    );
  }

  const commit = runChecked('git', ['rev-parse', 'HEAD'], baseEnv, true);
  const manifest = {
    app: APP_TITLE,
    version: String(tauriConf.version ?? '0.1.0'),
    bundleIdentifier: BUNDLE_IDENTIFIER,
    buildDate: new Date().toISOString(),
    commit,
    artifacts,
  };
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`\nSideload manifest written to ${join(outDir, 'manifest.json')}`);
  for (const item of artifacts) {
    console.log(`  - ${item.filename}: ${(item.size / (1024 * 1024)).toFixed(1)} MiB (${item.sha256})`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
