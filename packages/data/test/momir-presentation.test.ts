/**
 * The Momir presentation catalog, read two ways.
 *
 * The selection rules name cards, so they run against `fixtures/momir-cards.jsonl`:
 * seven real Scryfall records captured from the 2026-08-09 store, and Baneslayer
 * Angel's M10 and M11 records from the set source pins, ingested here through
 * the store's own ingest path. Scryfall's bulk files change what
 * they hold; on 2026-11-25 they carried one Alchemy rebalanced card where the
 * August files carried over two hundred, and a rule pinned to a card that is no
 * longer served fails on every store built after that day. The fixture keeps
 * the cards each rule is about.
 *
 * The working store is read only for claims that hold whatever cards the bulk
 * happens to carry: the catalog is built whole, draws art crops alone, never
 * puts a digital face on an Oracle identity with a paper printing, and gives a
 * face to every rebalanced creature the engine can create whose name the store
 * holds.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { closeStore, ingestBulkFile, type DataStore } from '@mtg/data';
import type { PrintedCardPresentation, PrintedPresentationCatalog } from '@mtg/printed-card';
import { FORGE_SCRIPT_ARCHIVE_PATH } from '../src/printed-card/forge-install';
import { buildMomirPresentationCatalog } from '../src/printed-card/momir-presentation';
import { descriptorFor, memoryStore } from './helpers';

type Row = Record<string, unknown>;

const MOMIR_CARDS = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'momir-cards.jsonl');

const LONGEST_NAME =
  'Our Market Research Shows That Players Like Really Long Card Names So We Made this Card to Have the Absolute Longest Card Name Ever Elemental';

const OLDER_DIGITAL_ID = '00000000-0000-4000-8000-000000000001';

const BANESLAYER_M10_ID = '6764ea7b-ccb3-4f39-b8ba-654a186210b9';

function frontFace(script: string): { readonly name: string; readonly types: readonly string[] } {
  const front = script.split(/^ALTERNATE$/m)[0] ?? '';
  const field = (label: string): string => new RegExp(`^${label}:(.*)$`, 'm').exec(front)?.[1]?.trim() ?? '';
  return { name: field('Name'), types: field('Types').split(' ') };
}

function rebalancedCreatureNames(): string[] {
  const root = mkdtempSync(join(tmpdir(), 'momir-rebalanced-'));
  try {
    execFileSync('unzip', ['-q', FORGE_SCRIPT_ARCHIVE_PATH, 'rebalanced/*', '-d', root], {
      timeout: 60_000,
    });
    const directory = join(root, 'rebalanced');
    return readdirSync(directory)
      .map((file) => frontFace(readFileSync(join(directory, file), 'utf8')))
      .filter((face) => face.types.includes('Creature'))
      .map((face) => face.name)
      .sort((left, right) => left.localeCompare(right, 'en'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function catalogNames(catalog: PrintedPresentationCatalog): ReadonlyMap<string, PrintedCardPresentation> {
  return new Map(catalog.cards.flatMap((card) => card.observedNames.map((name) => [name, card])));
}

function isDigitalIn(database: Database.Database, card: PrintedCardPresentation): boolean {
  return (
    database.prepare('SELECT digital FROM printing WHERE scryfall_id = ?').pluck().get(card.scryfallId) === 1
  );
}

describe('Momir presentation catalog, built from pinned printings', () => {
  let fixture: DataStore;
  let catalog: PrintedPresentationCatalog;
  let byName: ReadonlyMap<string, PrintedCardPresentation>;

  const named = (name: string): PrintedCardPresentation => {
    const card = byName.get(name);
    if (card === undefined) throw new Error(`the catalog has no ${name}`);
    return card;
  };

  beforeAll(async () => {
    fixture = memoryStore();
    const ingest = await ingestBulkFile(
      fixture,
      descriptorFor('default_cards', '2026-08-09T09:02:38.172+00:00'),
      MOMIR_CARDS,
    );
    expect(ingest).toMatchObject({ status: 'complete', rowsWritten: 9 });
    catalog = buildMomirPresentationCatalog(fixture.db);
    byName = catalogNames(catalog);
  });

  afterAll(() => {
    closeStore(fixture);
  });

  it('selects one printing for every creature Oracle identity and leaves out the rest', () => {
    expect(catalog.cards.map((card) => card.name)).toEqual([
      'A-Akki Ronin',
      'A-Civil Servant',
      'Akki Ronin',
      'Baneslayer Angel',
      'Momir Vig, Simic Visionary Avatar',
      LONGEST_NAME,
      'Ravenous Squirrel',
    ]);
    expect(named('Ravenous Squirrel')).toMatchObject({ setCode: 'MH2', rarity: 'uncommon' });
    expect(named('Ravenous Squirrel').art.status).toBe('available');
  });

  it('carries only the illustration address a face is drawn from', () => {
    const images = catalog.cards.flatMap((card) => (card.art.status === 'available' ? card.art.images : []));
    expect(images).toHaveLength(catalog.cards.length);
    expect([...new Set(images.flatMap((image) => Object.keys(image.uris)))]).toEqual(['art_crop']);
  });

  it('admits the Momir Vig avatar by name despite its only printing being digital', () => {
    const avatar = named('Momir Vig, Simic Visionary Avatar');
    expect(avatar).toMatchObject({
      typeLine: 'Vanguard',
      setCode: 'PMOA',
      oracleText:
        "{X}, Discard a card: Create a token that's a copy of a creature card with mana value X chosen at random. Activate only as a sorcery and only once each turn.",
    });
    expect(avatar.art.status).toBe('available');
  });

  it('gives a creature with no paper printing the face of its digital one', () => {
    for (const name of ['A-Akki Ronin', 'A-Civil Servant']) {
      const card = named(name);
      expect(card.manaCost, name).toMatch(/^\{/);
      expect(card.power, name).toMatch(/^\d+$/);
      expect(card.toughness, name).toMatch(/^\d+$/);
      expect(card.oracleText, name).not.toBeNull();
      expect(card.art.status, name).toBe('available');
      expect(isDigitalIn(fixture.db, card), name).toBe(true);
    }
    expect(named('Akki Ronin')).toMatchObject({ setCode: 'NEO' });
    expect(isDigitalIn(fixture.db, named('Akki Ronin'))).toBe(false);
  });

  /**
   * Baneslayer Angel is printed on paper in M10 (2009-07-17) and again in M11
   * (2010-07-16). The fixture lists the M11 record first, so neither file order
   * nor the order printings were ingested can pass this in place of the rule.
   */
  it('takes the oldest paper printing of a creature printed on paper more than once', () => {
    const printings = fixture.db
      .prepare(
        `SELECT p.set_code FROM printing p JOIN oracle_card o ON o.oracle_id = p.oracle_id
         WHERE o.name = 'Baneslayer Angel' AND p.digital = 0 ORDER BY p.set_code`,
      )
      .pluck()
      .all();
    expect(printings.map((code) => String(code).toUpperCase())).toEqual(['M10', 'M11']);
    expect(named('Baneslayer Angel')).toMatchObject({
      scryfallId: BANESLAYER_M10_ID,
      setCode: 'M10',
    });
  });

  it('keeps every character of a name longer than a layout carrier holds', () => {
    expect(LONGEST_NAME.length).toBeGreaterThan(80);
    expect(named(LONGEST_NAME)).toMatchObject({ name: LONGEST_NAME, setCode: 'UNH' });
    expect(named(LONGEST_NAME).faces.map((face) => face.name)).toEqual([LONGEST_NAME]);
  });

  it('prefers a paper printing over a digital one, however old the digital one is', () => {
    const paper = fixture.db
      .prepare(
        `SELECT p.* FROM printing p JOIN oracle_card o ON o.oracle_id = p.oracle_id
         WHERE o.name = 'Akki Ronin' AND p.digital = 0`,
      )
      .get() as Row;
    const oracle = fixture.db
      .prepare('SELECT * FROM oracle_card WHERE oracle_id = ?')
      .get(paper['oracle_id']) as Row;
    const olderDigital: Row = {
      ...paper,
      scryfall_id: OLDER_DIGITAL_ID,
      set_code: 'xdig',
      digital: 1,
      released_at: '1990-01-01',
      raw_json: JSON.stringify({
        ...(JSON.parse(String(paper['raw_json'])) as Row),
        id: OLDER_DIGITAL_ID,
        digital: true,
      }),
    };
    const scratch = memoryStore();
    try {
      const insert = (table: string, row: Row): void => {
        const columns = Object.keys(row);
        scratch.db
          .prepare(
            `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          )
          .run(...columns.map((column) => row[column]));
      };
      insert('oracle_card', oracle);
      insert('printing', olderDigital);
      expect(buildMomirPresentationCatalog(scratch.db).cards.map((card) => card.scryfallId)).toEqual([
        OLDER_DIGITAL_ID,
      ]);
      insert('printing', paper);
      expect(buildMomirPresentationCatalog(scratch.db).cards.map((card) => card.scryfallId)).toEqual([
        paper['scryfall_id'],
      ]);
    } finally {
      closeStore(scratch);
    }
  });
});

/**
 * The working-store checks state their own budget rather than taking vitest's
 * 5s default. Every query they make is indexed and none has slowness left to
 * remove: on ds-5090 on 2026-11-26, all 38,623 per-printing `digital` lookups
 * took 65ms and the paper query over all 2,132 digital identities took 4ms.
 * With 48 busy loops on 16 cores the slowest of them still took 1.4s. 15s
 * leaves room for a loaded run, and a hang still fails.
 *
 * The catalog build in `beforeAll` is the slow part, and it is slow on a cold
 * page cache rather than on CPU. An orb's store holds every default printing
 * (120,182 rows, 1.4 GB), and an a1.xxlarge preflight at 2744a601f2 ran this
 * hook past its 30s. On a 4-vCPU orb the build took 4s warm and 11s after
 * dropping the page cache, nearly all of it random index-order page reads. The
 * build's query no longer spills its window sort to disk (330 MB written per
 * build before), which is the part of that cost that was waste. The cold reads
 * are not: every selected printing's record sits in its own page across the
 * file. So the hook states 60s, twice the 30s an a1.xxlarge outran with eight
 * of its own files reading beside it.
 */
const STORE_BUDGET_MS = 15_000;
const CATALOG_BUILD_BUDGET_MS = 60_000;

describe('Momir presentation catalog, built from the working store', { timeout: STORE_BUDGET_MS }, () => {
  let store: Database.Database;
  let catalog: PrintedPresentationCatalog;
  let byName: ReadonlyMap<string, PrintedCardPresentation>;

  beforeAll(() => {
    store = new Database(join(process.cwd(), 'data/store/mtg.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    catalog = buildMomirPresentationCatalog(store);
    byName = catalogNames(catalog);
  }, CATALOG_BUILD_BUDGET_MS);

  afterAll(() => {
    store.close();
  });

  it('selects one printing for every creature Oracle identity in the store', () => {
    expect(catalog.cards.length).toBeGreaterThan(20_000);
    expect(new Set(catalog.cards.map((card) => card.oracleId)).size).toBe(catalog.cards.length);
    expect(byName.get('Momir Vig, Simic Visionary Avatar')?.art.status).toBe('available');
  });

  it('carries only the illustration address a face is drawn from', () => {
    const images = catalog.cards.flatMap((card) => (card.art.status === 'available' ? card.art.images : []));
    expect(images.length).toBeGreaterThan(20_000);
    expect([...new Set(images.flatMap((image) => Object.keys(image.uris)))]).toEqual(['art_crop']);
  });

  /**
   * Asks about each digital face's own Oracle identity through the oracle_id
   * index, rather than listing every paper identity first. That listing read
   * the raw JSON of every printing in the store: 2.1s on ds-5090 with the file
   * out of the page cache (0.1s warm) over its 38,623 printings, and an orb's
   * store holds every default printing on slower cores, where it ran past the
   * 5s default. This reads only the identities that have a digital face.
   */
  it('never draws a digital face for an Oracle identity the store holds a paper printing of', () => {
    const digital = store.prepare('SELECT digital FROM printing WHERE scryfall_id = ?').pluck();
    const paper = store.prepare(
      `SELECT 1 FROM printing
       WHERE oracle_id = ? AND source = 'scryfall' AND lang = 'en' AND digital = 0
         AND instr(raw_json, '"image_uris"') > 0
       LIMIT 1`,
    );
    const digitalFaces = catalog.cards.filter((card) => digital.get(card.scryfallId) === 1);
    expect(digitalFaces.length).toBeGreaterThan(0);
    expect(
      digitalFaces.filter((card) => paper.get(card.oracleId) !== undefined).map((card) => card.name),
    ).toEqual([]);
  });

  it('has a face for every rebalanced creature the engine can create whose name the store holds', () => {
    const names = rebalancedCreatureNames();
    expect(names.length).toBeGreaterThan(140);
    const storeNames = new Set(
      (
        store.prepare("SELECT name FROM oracle_card WHERE source = 'scryfall'").pluck().all() as string[]
      ).flatMap((name) => name.split(' // ')),
    );
    expect(names.filter((name) => storeNames.has(name) && !byName.has(name))).toEqual([]);
  }, 60_000);
});
