import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  BulkKindSchema,
  CardTypesFileSchema,
  EnumValuesFileSchema,
  KeywordsFileSchema,
  SCHEMA_VERSION,
  closeStore,
  createHttpClient,
  downloadBulkFile,
  getMeta,
  ingestBulkFile,
  openStore,
  saveVocabularyFiles,
  setMeta,
} from '@mtg/data';
import type { DataStore, HttpClient } from '@mtg/data';

export const OrbStorePinSchema = z.object({
  bulk: z
    .array(
      z.object({
        kind: BulkKindSchema,
        updatedAt: z.string().min(1),
        downloadUri: z.url(),
        compressedSize: z.number().int().nonnegative(),
        description: z.string(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .length(3)
    .refine((entries) => new Set(entries.map(({ kind }) => kind)).size === 3, 'duplicate bulk kind'),
  vocabulary: z.object({
    cardTypes: CardTypesFileSchema,
    keywords: KeywordsFileSchema,
    enumValues: EnumValuesFileSchema,
  }),
});

type OrbStorePin = z.infer<typeof OrbStorePinSchema>;
const PIN_KEY = 'orb-store-pin';
const TABLES = ['meta', 'oracle_card', 'printing', 'ruling', 'ingest_run', 'ingest_reject', 'vocabulary'];

export function readOrbStorePin(path: string): OrbStorePin {
  const manifest = OrbStorePinSchema.extend({ vocabulary: z.string().min(1) }).parse(
    JSON.parse(readFileSync(path, 'utf8')),
  );
  return OrbStorePinSchema.parse({
    ...manifest,
    vocabulary: JSON.parse(readFileSync(resolve(dirname(path), manifest.vocabulary), 'utf8')),
  });
}

async function verifiedBulk(
  pin: OrbStorePin['bulk'][number],
  cacheDir: string,
  client: HttpClient,
): Promise<string> {
  const downloaded = await downloadBulkFile(client, pin, { cacheDir });
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(downloaded.path)) hash.update(chunk);
  if (hash.digest('hex') !== pin.sha256) throw new Error(`${pin.kind}: pinned sha256 mismatch`);
  return downloaded.path;
}

function replaceStore(source: string, destination: string): void {
  const target = openStore(destination);
  try {
    target.db.prepare('ATTACH DATABASE ? AS pinned').run(source);
    target.db.transaction(() => {
      for (const table of TABLES) {
        target.db.exec(`DELETE FROM main.${table}; INSERT INTO main.${table} SELECT * FROM pinned.${table}`);
      }
    })();
  } finally {
    closeStore(target);
  }
}

async function populateStore(
  store: DataStore,
  pin: OrbStorePin,
  cacheDir: string,
  client: HttpClient,
): Promise<void> {
  for (const kind of ['default_cards', 'oracle_cards', 'rulings'] as const) {
    const descriptor = pin.bulk.find((entry) => entry.kind === kind)!;
    const path = await verifiedBulk(descriptor, cacheDir, client);
    if (kind === 'oracle_cards') store.db.exec('DELETE FROM oracle_card');
    const result = await ingestBulkFile(store, descriptor, path);
    if (result.status !== 'complete') throw new Error(`${kind}: incomplete pinned ingest`);
    process.stdout.write(`${kind}: ${result.rowsWritten} written, ${result.rowsRejected} rejected\n`);
  }
  saveVocabularyFiles(store, pin.vocabulary);
}

export async function prepareOrbStore(
  pin: OrbStorePin,
  dbPath: string,
  cacheDir: string,
  client: HttpClient = createHttpClient(),
): Promise<'rebuilt' | 'reused'> {
  const identity = createHash('sha256')
    .update(JSON.stringify({ schema: SCHEMA_VERSION, pin }))
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest('hex');
  if (existsSync(dbPath)) {
    const existing = openStore(dbPath, { readonly: true });
    try {
      if (getMeta(existing, PIN_KEY) === identity) return 'reused';
    } finally {
      closeStore(existing);
    }
  }
  const temporary = await mkdtemp(join(tmpdir(), 'mtg-orb-store-'));
  try {
    const path = join(temporary, 'mtg.sqlite');
    const store = openStore(path);
    try {
      await populateStore(store, pin, cacheDir, client);
      setMeta(store, PIN_KEY, identity);
    } finally {
      closeStore(store);
    }
    replaceStore(path, dbPath);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return 'rebuilt';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pinPath, dbPath, cacheDir] = process.argv.slice(2);
  if (!pinPath || !dbPath || !cacheDir || process.argv.length !== 5)
    throw new Error('usage: orb-store.ts <pin.json> <disposable-store.sqlite> <cache-directory>');
  const pin = readOrbStorePin(pinPath);
  const started = performance.now();
  const result = await prepareOrbStore(pin, dbPath, cacheDir);
  process.stdout.write(`orb store: ${result} in ${((performance.now() - started) / 1000).toFixed(2)}s\n`);
}
