import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

export const DEFAULT_DEVELOPER_DIR =
  process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer';

/** Builds the environment for Xcode and Cargo release tooling. */
export function buildAppleEnv(extra = {}, developerDir = DEFAULT_DEVELOPER_DIR) {
  const cargoBin = join(homedir(), '.cargo', 'bin');
  const xcodeBin = join(developerDir, 'usr', 'bin');
  return {
    ...process.env,
    DEVELOPER_DIR: developerDir,
    PATH: `${xcodeBin}:${cargoBin}:${process.env.PATH ?? ''}`,
    CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '4',
    ...extra,
  };
}

/** Runs a child command synchronously and returns trimmed UTF-8 stdout. */
export function runCapture(cmd, args, { cwd, env = buildAppleEnv() } = {}) {
  return execFileSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** Detects the unique Apple Distribution signing team ID in Keychain. */
export function detectDistributionTeamId({ cwd, env = buildAppleEnv() } = {}) {
  const out = runCapture('security', ['find-identity', '-v', '-p', 'codesigning'], { cwd, env });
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

/** Parses an Apple `.plist` file as JSON via `plutil`. */
export function readPlistJson(plistPath, { cwd, env = buildAppleEnv() } = {}) {
  const json = runCapture('plutil', ['-convert', 'json', '-o', '-', plistPath], { cwd, env });
  return JSON.parse(json);
}

/** Finds the highest numeric build logged for `shortVersion` in release issue text. */
export function detectHighestBuildInText(text, shortVersion) {
  const escaped = shortVersion.replaceAll('.', '\\.');
  const re = new RegExp(`${escaped}\\s*\\((\\d+)\\)`, 'g');
  let max = 0;
  for (const m of text.matchAll(re)) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

/** Generates ExportOptions plist XML for internal-only TestFlight upload. */
export function buildInternalOnlyExportPlistXml(teamId) {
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
