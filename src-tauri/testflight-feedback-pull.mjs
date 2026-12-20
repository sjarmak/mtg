#!/usr/bin/env node
/**
 * Pulls TestFlight screenshot feedback submissions and tester metadata via
 * Apple's App Store Connect API (`betaFeedbackScreenshotSubmissions`).
 */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createSign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { parseArgs } from 'node:util';

const DEFAULT_ENV_FILE = join(homedir(), '.mtg-lab', 'appstore-connect.env');
const DEFAULT_OUT_DIR = join(homedir(), '.mtg-lab', 'testflight-feedback');

const USAGE = `Usage: npm run native:ios:feedback:pull [-- [options]]

Options:
  --env <file>       Env file with ASC_ISSUER_ID, ASC_KEY_ID, ASC_PRIVATE_KEY_PATH, ASC_APP_ID
                     (default: ~/.mtg-lab/appstore-connect.env)
  --out <dir>        Output directory for index, JSON, and screenshots
                     (default: ~/.mtg-lab/testflight-feedback)
  --limit <N>        Maximum feedback items to fetch (default: 50)
  --help             Show this help message
`;

/** Encode an object or Buffer into unpadded base64url. */
function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Parse simple KEY=VALUE lines from an env file without overriding set env vars. */
function loadEnvFile(filePath) {
  const values = {};
  if (!existsSync(filePath)) return values;
  const raw = readFileSync(filePath, 'utf8');
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    values[key] = val;
  }
  return values;
}

/** Expand leading $HOME or ~ in a configured filesystem path. */
function expandHome(p) {
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return p.replace(/^\$HOME(?=\/|$)/, homedir());
}

/** Mint a short-lived ES256 App Store Connect API bearer token. */
function signAscJwt({ issuerId, keyId, privateKeyPem }) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({ iss: issuerId, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' }),
  );
  const unsigned = `${header}.${payload}`;
  const signer = createSign('SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign({ key: privateKeyPem, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${base64url(signature)}`;
}

/** Fetch feedback submissions from App Store Connect with safe include fallback. */
async function fetchFeedbackPage({ appId, limit, token }) {
  const baseUrl = `https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(appId)}/betaFeedbackScreenshotSubmissions`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const primaryUrl = `${baseUrl}?limit=${encodeURIComponent(String(limit))}&include=build`;
  let res = await globalThis.fetch(primaryUrl, { headers });
  if (res.status === 400) {
    res = await globalThis.fetch(`${baseUrl}?limit=${encodeURIComponent(String(limit))}`, { headers });
  }
  return res;
}

/** Resolve file extension for a downloaded screenshot asset. */
function screenshotExt(url, contentType) {
  try {
    const ext = extname(new URL(url).pathname).toLowerCase();
    if (ext && ['.png', '.jpg', '.jpeg', '.heic', '.webp'].includes(ext)) return ext;
  } catch {
    // Fallback to Content-Type.
  }
  if (contentType?.includes('jpeg')) return '.jpg';
  if (contentType?.includes('webp')) return '.webp';
  return '.png';
}

async function main() {
  const { values } = parseArgs({
    options: {
      env: { type: 'string', default: DEFAULT_ENV_FILE },
      out: { type: 'string', default: DEFAULT_OUT_DIR },
      limit: { type: 'string', default: '50' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const fileEnv = loadEnvFile(resolve(expandHome(values.env)));
  const getCfg = (key) => process.env[key] ?? fileEnv[key];
  const issuerId = getCfg('ASC_ISSUER_ID');
  const keyId = getCfg('ASC_KEY_ID');
  const privateKeyRaw = getCfg('ASC_PRIVATE_KEY_PATH');
  const appId = getCfg('ASC_APP_ID');

  for (const [k, v] of [
    ['ASC_ISSUER_ID', issuerId],
    ['ASC_KEY_ID', keyId],
    ['ASC_PRIVATE_KEY_PATH', privateKeyRaw],
    ['ASC_APP_ID', appId],
  ]) {
    if (!v) {
      throw new Error(`Missing ${k}. Provide via environment or ${resolve(expandHome(values.env))}.`);
    }
  }

  const privateKeyPath = resolve(expandHome(privateKeyRaw));
  if (!existsSync(privateKeyPath)) {
    throw new Error(`Private key file not found at ${privateKeyPath}`);
  }
  const privateKeyPem = readFileSync(privateKeyPath, 'utf8');
  const token = signAscJwt({ issuerId, keyId, privateKeyPem });

  const limit = Number.parseInt(values.limit, 10);
  const res = await fetchFeedbackPage({
    appId,
    limit: Number.isFinite(limit) && limit > 0 ? limit : 50,
    token,
  });

  if (res.status === 401 || res.status === 403) {
    const body = await res.text();
    console.error(
      `App Store Connect authentication failed (HTTP ${String(res.status)}). Check whether ASC_ISSUER_ID (${issuerId}) or ASC_KEY_ID (${keyId}) matches the Issuer ID / Key ID on App Store Connect -> Integrations -> App Store Connect API.`,
    );
    if (body) console.error(body);
    process.exit(1);
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`App Store Connect API returned HTTP ${String(res.status)}: ${body}`);
  }

  const doc = await res.json();
  const buildsById = new Map();
  for (const inc of doc.included ?? []) {
    if (inc?.type === 'builds' && inc?.id) {
      buildsById.set(inc.id, inc.attributes?.version ?? null);
    }
  }

  const outDir = resolve(expandHome(values.out));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.json'), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');

  const summary = [];
  for (const item of doc.data ?? []) {
    const id = String(item.id);
    const attrs = item.attributes ?? {};
    const buildId = item.relationships?.build?.data?.id ?? null;
    const buildVersion = (buildId ? buildsById.get(buildId) : null) ?? attrs.appVersionString ?? null;

    const itemDir = join(outDir, id);
    mkdirSync(itemDir, { recursive: true });
    writeFileSync(join(itemDir, 'feedback.json'), `${JSON.stringify(item, null, 2)}\n`, 'utf8');

    const localScreenshots = [];
    const screenshots = Array.isArray(attrs.screenshots) ? attrs.screenshots : [];
    for (let i = 0; i < screenshots.length; i += 1) {
      const shot = screenshots[i];
      const url = shot?.url ?? shot?.imageAsset?.templateUrl;
      if (typeof url !== 'string' || !url.startsWith('http')) continue;
      const downloadUrl = url.replace('{w}', '1200').replace('{h}', '2600').replace('{f}', 'png');
      const existingPng = join(itemDir, `screenshot-${String(i + 1)}.png`);
      const existingJpg = join(itemDir, `screenshot-${String(i + 1)}.jpg`);
      if (existsSync(existingPng)) {
        localScreenshots.push(existingPng);
        continue;
      }
      if (existsSync(existingJpg)) {
        localScreenshots.push(existingJpg);
        continue;
      }
      const imgRes = await globalThis.fetch(downloadUrl);
      if (!imgRes.ok) {
        console.warn(`Failed to download screenshot for ${id} (${String(imgRes.status)})`);
        continue;
      }
      const ext = screenshotExt(downloadUrl, imgRes.headers.get('content-type'));
      const outPath = join(itemDir, `screenshot-${String(i + 1)}${ext}`);
      const buf = Buffer.from(await imgRes.arrayBuffer());
      writeFileSync(outPath, buf);
      localScreenshots.push(outPath);
    }

    summary.push({
      id,
      createdDate: attrs.createdDate ?? null,
      build: buildVersion,
      deviceModel: attrs.deviceModel ?? null,
      osVersion: attrs.osVersion ?? null,
      comment: attrs.comment ?? null,
      screenshots: localScreenshots,
    });
  }

  console.log(JSON.stringify({ count: summary.length, outDir, submissions: summary }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
