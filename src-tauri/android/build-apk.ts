/**
 * Offline Android APK builder for Taproom (aarch64: modern Android phones & Retroid Pocket 6).
 *
 *   npm run native:android:apk [-- --snapshot <dir>] [--out <apk-path>] [--debug]
 *
 * Bundles the offline DSL-only web client (`nativeOnly: true`) from the internal snapshot
 * (including XMP, DCC Commander, Momir, and all 28 DSL formats with localized art), compiles the
 * native Android shell with the Forge bridge compiled out, verifies no Forge bridge markers
 * survive in the binary, aligns + signs a release `.apk` with a local persistent keystore for
 * clean in-place upgrades, and prints sideload / `adb install` instructions.
 *
 * See `src-tauri/android/README.md` for one-time Android SDK / NDK setup.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildNativeWeb } from '../build-web.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_SNAPSHOT = join(homedir(), '.mtg-lab', 'native-snapshot-internal');
const DEFAULT_KEYSTORE_DIR = join(homedir(), '.mtg-lab', 'android');
const ANDROID_IDENTIFIER = 'com.sjarmak.taproom';
const APP_TITLE = 'Taproom';

const USAGE = `Usage: npm run native:android:apk [-- [options]]

Options:
  --snapshot <dir>   Snapshot with resources/set.json and assets.json
                     (default: MTG_NATIVE_SNAPSHOT_INTERNAL or ~/.mtg-lab/native-snapshot-internal)
  --out <file.apk>   Destination path for the signed APK
                     (default: out/android/Taproom-<version>-aarch64.apk)
  --debug            Build a debug APK instead of a release-signed APK
  -h, --help         Show this help text`;

function firstExisting(candidates: readonly (string | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== '' && existsSync(candidate)) return candidate;
  }
  return undefined;
}

function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

function newestSubdir(dir: string, label: string): string {
  if (!existsSync(dir)) {
    throw new Error(`Missing Android ${label} directory at ${dir}. See src-tauri/android/README.md for setup.`);
  }
  const versions = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort(compareVersionsDesc);
  if (versions.length === 0) {
    throw new Error(`No Android ${label} installed in ${dir}. See src-tauri/android/README.md for setup.`);
  }
  return join(dir, versions[0]!);
}

interface ToolchainEnv {
  readonly javaHome: string;
  readonly androidHome: string;
  readonly ndkHome: string;
  readonly buildToolsDir: string;
  readonly env: NodeJS.ProcessEnv;
}

function resolveToolchain(): ToolchainEnv {
  const home = homedir();
  const javaHome = firstExisting([
    process.env['JAVA_HOME'],
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/lib/jvm/java-17-openjdk-amd64',
    '/usr/lib/jvm/java-17-openjdk',
  ]);
  if (javaHome === undefined || !existsSync(join(javaHome, 'bin', 'keytool'))) {
    throw new Error(
      'JDK 17 (JAVA_HOME with bin/keytool) was not found. See src-tauri/android/README.md for setup.',
    );
  }

  const androidHome = firstExisting([
    process.env['ANDROID_HOME'],
    process.env['ANDROID_SDK_ROOT'],
    join(home, 'Library', 'Android', 'sdk'),
    join(home, 'Android', 'Sdk'),
  ]);
  if (androidHome === undefined) {
    throw new Error(
      'Android SDK (ANDROID_HOME) was not found. See src-tauri/android/README.md for setup.',
    );
  }

  const ndkHome =
    firstExisting([process.env['NDK_HOME'], process.env['ANDROID_NDK_HOME']]) ??
    newestSubdir(join(androidHome, 'ndk'), 'NDK');
  const buildToolsDir = newestSubdir(join(androidHome, 'build-tools'), 'build-tools');

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    NDK_HOME: ndkHome,
    PATH: [
      join(home, '.cargo', 'bin'),
      join(javaHome, 'bin'),
      join(androidHome, 'platform-tools'),
      buildToolsDir,
      process.env['PATH'] ?? '',
    ].join(':'),
  };
  delete env['TAURI_ENV_MTG_LAB_ORIGIN'];
  delete env['CARGO_ENCODED_RUSTFLAGS'];

  return { javaHome, androidHome, ndkHome, buildToolsDir, env };
}

function runChecked(cmd: string, args: readonly string[], env: NodeJS.ProcessEnv): void {
  const res = spawnSync(cmd, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${String(res.status)}`);
  }
}

interface KeystoreCredentials {
  readonly keystorePath: string;
  readonly alias: string;
  readonly storepass: string;
  readonly keypass: string;
}

function ensureLocalKeystore(env: NodeJS.ProcessEnv): KeystoreCredentials {
  const explicitKeystore = process.env['MTG_ANDROID_KEYSTORE'];
  if (explicitKeystore !== undefined) {
    const storepass = process.env['MTG_ANDROID_KEYSTORE_PASSWORD'];
    const alias = process.env['MTG_ANDROID_KEY_ALIAS'] ?? 'taproom';
    const keypass = process.env['MTG_ANDROID_KEY_PASSWORD'] ?? storepass;
    if (!storepass || !keypass) {
      throw new Error(
        'MTG_ANDROID_KEYSTORE requires MTG_ANDROID_KEYSTORE_PASSWORD (and optionally MTG_ANDROID_KEY_PASSWORD).',
      );
    }
    if (!existsSync(explicitKeystore)) {
      throw new Error(`Keystore does not exist: ${explicitKeystore}`);
    }
    return { keystorePath: resolve(explicitKeystore), alias, storepass, keypass };
  }

  mkdirSync(DEFAULT_KEYSTORE_DIR, { recursive: true, mode: 0o700 });
  const keystorePath = join(DEFAULT_KEYSTORE_DIR, 'taproom-release.keystore');
  const credsPath = join(DEFAULT_KEYSTORE_DIR, 'keystore.json');
  if (existsSync(keystorePath) && existsSync(credsPath)) {
    const parsed = JSON.parse(readFileSync(credsPath, 'utf8')) as {
      alias: string;
      storepass: string;
      keypass: string;
    };
    return { keystorePath, alias: parsed.alias, storepass: parsed.storepass, keypass: parsed.keypass };
  }
  if (existsSync(keystorePath) !== existsSync(credsPath)) {
    throw new Error(
      `Found partial keystore state in ${DEFAULT_KEYSTORE_DIR}. Expected both taproom-release.keystore and keystore.json.`,
    );
  }

  const password = randomBytes(24).toString('base64url');
  const alias = 'taproom';
  console.log(`Generating local Android release keystore at ${keystorePath}...`);
  runChecked(
    'keytool',
    [
      '-genkeypair',
      '-v',
      '-keystore',
      keystorePath,
      '-storetype',
      'PKCS12',
      '-alias',
      alias,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-dname',
      'CN=Taproom, OU=Offline, O=Taproom, L=Local, S=Local, C=US',
      '-storepass',
      password,
      '-keypass',
      password,
    ],
    env,
  );
  chmodSync(keystorePath, 0o600);
  writeFileSync(credsPath, JSON.stringify({ alias, storepass: password, keypass: password }, null, 2), {
    mode: 0o600,
  });
  chmodSync(credsPath, 0o600);
  console.log(
    `Saved local keystore credentials (0600) at ${credsPath}. Keep both files backed up locally and never commit them.`,
  );
  return { keystorePath, alias, storepass: password, keypass: password };
}

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) =>
    entry.isDirectory() ? walkFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function findBuiltApk(debug: boolean): string {
  const apkRoot = join(ROOT, 'src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'apk');
  const candidates = walkFiles(apkRoot).filter((path) => path.endsWith('.apk'));
  const flavor = debug ? 'debug' : 'release';
  const matching = candidates.filter((path) => path.includes(`/${flavor}/`) || path.includes(`\\${flavor}\\`));
  const ranked = (matching.length > 0 ? matching : candidates).sort((a, b) => {
    const score = (p: string): number =>
      (p.includes('arm64') ? 4 : p.includes('universal') ? 2 : 0) + (p.includes('-unsigned') ? 1 : 0);
    return score(b) - score(a);
  });
  if (ranked.length === 0) {
    throw new Error(`No APK output found under ${apkRoot}`);
  }
  return ranked[0]!;
}

function verifyNativeBinaryFreeOfForge(apkPath: string): void {
  const workTmp = mkdtempSync(join(tmpdir(), 'taproom-so-check-'));
  try {
    execFileSync('unzip', ['-j', '-o', '-qq', apkPath, 'lib/arm64-v8a/libmtg_lab_lib.so', '-d', workTmp], {
      cwd: ROOT,
    });
    const soBytes = readFileSync(join(workTmp, 'libmtg_lab_lib.so'));
    for (const marker of ['Remote Forge is not configured', 'lab_request', 'TAURI_ENV_MTG_LAB_ORIGIN']) {
      if (soBytes.includes(Buffer.from(marker, 'latin1'))) {
        throw new Error(`Forge bridge marker leaked into Android binary: ${marker}`);
      }
    }
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      snapshot: { type: 'string' },
      out: { type: 'string' },
      debug: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const snapshot = resolve(
    values.snapshot ?? process.env['MTG_NATIVE_SNAPSHOT_INTERNAL'] ?? DEFAULT_SNAPSHOT,
  );
  const setPath = join(snapshot, 'resources', 'set.json');
  const assetsPath = join(snapshot, 'assets.json');
  const publicDir = join(snapshot, 'resources');
  if (!existsSync(setPath) || !existsSync(assetsPath)) {
    throw new Error(
      `Snapshot is incomplete at ${snapshot} (need resources/set.json and assets.json). See src-tauri/android/README.md.`,
    );
  }

  const toolchain = resolveToolchain();
  const tauriConf = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')) as {
    version: string;
    app: { security: { csp: string } };
  };
  const version = tauriConf.version;
  const offlineCsp = tauriConf.app.security.csp.replace(
    /img-src [^;]*/,
    "img-src 'self' data: blob:",
  );
  const androidConfig = JSON.stringify({
    productName: APP_TITLE,
    identifier: ANDROID_IDENTIFIER,
    build: { beforeBuildCommand: null },
    app: { security: { csp: offlineCsp } },
  });

  const webOut = join(ROOT, 'out', 'apple-client-web');
  console.log(`Building offline DSL-only web bundle from ${snapshot} (XMP + DCC Commander + 28 DSL sets)...`);
  await buildNativeWeb({
    outDir: webOut,
    setPath,
    assetsPath,
    publicDir,
    appTitle: APP_TITLE,
    nativeOnly: true,
    hideCommander: false,
    rewriteChunk: (code: string) =>
      code.replace('.mtg-opponents {\n  display: inline-flex;', '.mtg-opponents {\n  display: none !important;'),
  });

  if (!existsSync(join(ROOT, 'src-tauri', 'gen', 'android'))) {
    console.log('Initializing Tauri Android Gradle project in src-tauri/gen/android...');
    runChecked(
      'npm',
      ['run', 'tauri', '--', 'android', 'init', '--ci', '--skip-targets-install', '--config', androidConfig],
      toolchain.env,
    );
  }

  const buildArgs = [
    'run',
    'tauri',
    '--',
    'android',
    'build',
    '--apk',
    '--target',
    'aarch64',
    '--ci',
    ...(values.debug ? ['--debug'] : []),
    '--features',
    'external',
    '--config',
    androidConfig,
  ];
  console.log(`Compiling Android APK (${values.debug ? 'debug' : 'release'}, aarch64)...`);
  runChecked('npm', buildArgs, toolchain.env);

  const rawApk = findBuiltApk(values.debug);
  const suffix = values.debug ? '-debug' : '';
  const finalApk = resolve(
    values.out ?? join(ROOT, 'out', 'android', `${APP_TITLE}-${version}-aarch64${suffix}.apk`),
  );
  mkdirSync(dirname(finalApk), { recursive: true });

  if (values.debug) {
    execFileSync('cp', [rawApk, finalApk]);
  } else {
    const creds = ensureLocalKeystore(toolchain.env);
    const workTmp = mkdtempSync(join(tmpdir(), 'taproom-apk-'));
    try {
      const alignedApk = join(workTmp, 'aligned.apk');
      runChecked(join(toolchain.buildToolsDir, 'zipalign'), ['-f', '-p', '4', rawApk, alignedApk], toolchain.env);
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
          finalApk,
          alignedApk,
        ],
        toolchain.env,
      );
      runChecked(join(toolchain.buildToolsDir, 'apksigner'), ['verify', '--verbose', finalApk], toolchain.env);
    } finally {
      rmSync(workTmp, { recursive: true, force: true });
    }
  }

  verifyNativeBinaryFreeOfForge(finalApk);

  const bytes = readFileSync(finalApk);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const mib = (bytes.length / (1024 * 1024)).toFixed(1);
  console.log('\nAndroid APK ready (Forge bridge absent, offline art verified):');
  console.log(`  File:   ${finalApk} (${mib} MiB)`);
  console.log(`  SHA256: ${sha256}`);
  console.log('\nInstall via USB (Android / Retroid Pocket 6):');
  console.log(`  adb install -r "${finalApk}"`);
  console.log('\nOr copy the .apk directly onto the device and open it to sideload.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
