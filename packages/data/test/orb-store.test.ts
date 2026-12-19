import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it } from 'vitest';
import { closeStore, createHttpClient, openStore, storeStats } from '@mtg/data';
import { OrbStorePinSchema, prepareOrbStore, readOrbStorePin } from '../tools/orb-store';
import { FIXTURES, ORACLE_UPDATED_AT, RULINGS_UPDATED_AT, readFixtureJson } from './helpers';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function inputs() {
  const root = mkdtempSync(join(tmpdir(), 'mtg-orb-store-'));
  directories.push(root);
  const card = readFixtureJsonLine(FIXTURES.oracleCards) as Record<string, unknown>;
  const bulk = [
    { kind: 'oracle_cards', updatedAt: ORACLE_UPDATED_AT, rows: [card] },
    {
      kind: 'default_cards',
      updatedAt: '2026-12-04T10:06:28.551+00:00',
      rows: [
        { ...card, id: '00000000-0000-4000-8000-000000000001', oracle_text: 'Newer Oracle text.' },
        {
          ...card,
          id: '00000000-0000-4000-8000-000000000002',
          oracle_id: '00000000-0000-4000-8000-000000000003',
          name: 'Later Snapshot Card',
        },
      ],
    },
    { kind: 'rulings', updatedAt: RULINGS_UPDATED_AT, rows: [readFixtureJsonLine(FIXTURES.rulings)] },
  ].map(({ kind, updatedAt, rows }) => {
    const bytes = gzipSync(rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    return {
      kind,
      updatedAt,
      downloadUri: `https://data.scryfall.io/${kind}.jsonl.gz`,
      compressedSize: bytes.length,
      description: `Pinned ${kind}`,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes,
    };
  });
  const originalPin = OrbStorePinSchema.parse({
    bulk,
    vocabulary: {
      cardTypes: readFixtureJson(FIXTURES.cardTypes),
      keywords: readFixtureJson(FIXTURES.keywords),
      enumValues: readFixtureJson(FIXTURES.enumValues),
    },
  });
  const manifest = join(root, 'pin.json');
  writeFileSync(join(root, 'vocabulary.json'), JSON.stringify(originalPin.vocabulary));
  writeFileSync(manifest, JSON.stringify({ ...originalPin, vocabulary: 'vocabulary.json' }));
  const pin = readOrbStorePin(manifest);
  expect(pin).toEqual(originalPin);
  const client = createHttpClient({
    fetchImpl: async (url) => {
      const file = bulk.find((entry) => entry.downloadUri === url);
      if (file === undefined) throw new Error(`unexpected URL ${String(url)}`);
      return new Response(file.bytes, { headers: { 'content-length': String(file.bytes.length) } });
    },
  });
  return { root, pin, client, db: join(root, 'store.sqlite'), cache: join(root, 'cache') };
}

function readFixtureJsonLine(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8').split('\n')[0]!);
}

it('restores pinned Oracle semantics and vocabulary without losing additional printings, then reuses the store', async () => {
  const { pin, client, db, cache } = inputs();
  expect(await prepareOrbStore(pin, db, cache, client)).toBe('rebuilt');
  const store = openStore(db);
  expect(storeStats(store)).toMatchObject({ oracleCards: 1, printings: 3, rulings: 1 });
  expect(store.db.prepare('SELECT oracle_text, bulk_updated_at FROM oracle_card').all()).toEqual([
    { oracle_text: 'Lightning Bolt deals 3 damage to any target.', bulk_updated_at: ORACLE_UPDATED_AT },
  ]);
  expect(store.db.prepare('SELECT DISTINCT version FROM vocabulary').all()).toEqual([
    { version: '5.3.0+20260809' },
  ]);
  closeStore(store);
  expect(await prepareOrbStore(pin, db, cache, client)).toBe('reused');
  const changedPin = {
    ...pin,
    bulk: pin.bulk.map((entry) => ({ ...entry, description: 'New pin identity' })),
  };
  const stale = openStore(db);
  stale.db.prepare("UPDATE oracle_card SET oracle_text = 'Stale warm snapshot'").run();
  closeStore(stale);
  expect(await prepareOrbStore(changedPin, db, cache, client)).toBe('rebuilt');
  const restored = openStore(db);
  expect(restored.db.prepare('SELECT oracle_text FROM oracle_card').pluck().get()).toBe(
    'Lightning Bolt deals 3 damage to any target.',
  );
  expect(storeStats(restored)).toMatchObject({ oracleCards: 1, printings: 3, rulings: 1 });
  closeStore(restored);
});

it('refuses a changed bulk hash without replacing the existing store', async () => {
  const { pin, client, db, cache } = inputs();
  await prepareOrbStore(pin, db, cache, client);
  const changedPin = {
    ...pin,
    bulk: pin.bulk.map((entry) =>
      entry.kind === 'oracle_cards' ? { ...entry, sha256: '0'.repeat(64) } : entry,
    ),
  };
  await expect(prepareOrbStore(changedPin, db, cache, client)).rejects.toThrow('sha256');
  const store = openStore(db);
  expect(storeStats(store)).toMatchObject({ oracleCards: 1, printings: 3, rulings: 1 });
  closeStore(store);
});
