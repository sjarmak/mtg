import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import {
  LEGACY_CUBE_PROVENANCE_PATH,
  ScryfallCardSchema,
  VINTAGE_CUBE_PROVENANCE_FILE,
  VintageCubeProvenanceSchema,
  buildVintageCubePrintedCatalog,
  closeStore,
  correctedVintageCubeName,
  findLegacyCubeStoreIdentities,
  getCardByOracleId,
  loadLegacyCubeProvenance,
  normalizeVintageCubeRows,
  openStore,
  parseVintageCubePage,
  verifyVintageCubeProvenance,
  verifyVintageCubeSnapshot,
  verifyVintageCubeStore,
  type VintageCubeProvenance,
} from '@mtg/data';

const USAGE = `build-vintage-cube

  --snapshot PATH       the saved vintage-cube-cardlist page bytes
  --retrieved-at ISO    UTC time the page was fetched
  --store PATH          pinned SQLite store
  --forge-scripts PATH  pinned cardsfolder.zip
  --out-dir PATH        directory for the provenance and catalog artifacts`;

const CORRECTIONS = [
  {
    sourceName: 'LÃ³rien Revealed',
    correctedName: 'Lórien Revealed',
    reason:
      'The page text is UTF-8 read as Latin-1 (L&#195;&#179;rien); the same row links the card as L%C3%B3rien.',
  },
  {
    sourceName: 'Troll of Khazad-dÃ»m',
    correctedName: 'Troll of Khazad-dûm',
    reason:
      'The page text is UTF-8 read as Latin-1 (Khazad-d&#195;&#187;m); the same row links the card as Khazad-d%C3%BBm.',
  },
  {
    sourceName: 'Dr. Leonard Bones McCoy',
    correctedName: 'Dr. Leonard "Bones" McCoy',
    reason:
      'The Full Card List drops the quotation marks around Bones; Changelist row 20 spells the name with them.',
  },
] as const;

const CHANGE_CONFLICTS = [
  {
    card: 'Vicious Rivalry',
    changeRows: [31, 36],
    fullCardlist: 'present' as const,
    evidence:
      'Row 31 swaps Vicious Rivalry in for Alpha Deathclaw (the Dec 10 update) and row 36 swaps it out for Deliver from Chaos (the Dec 9 list); the Full Card List holds both Vicious Rivalry and Deliver from Chaos.',
  },
];

const EDITION_EVIDENCE =
  'mtgo.com/news/mtgo120226 ("Vintage Cube for the Holidays"), mtgo120826 ("the Holiday version of the Vintage Cube Bundle", League December 9 to January 13) and the page header "Effective Date: Starting December 9, 10 a.m. PT".';

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function arg(argv: readonly string[], flag: string): string {
  const index = argv.indexOf(flag);
  const value = argv[index + 1];
  if (index < 0 || value === undefined || value.startsWith('--')) throw new Error(`${flag} is required`);
  return value;
}

function slug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’,]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function scriptIndex(root: string): ReadonlyMap<string, readonly string[]> {
  const index = new Map<string, string[]>();
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!path.endsWith('.txt')) continue;
    const line = readFileSync(join(root, path), 'utf8')
      .split('\n')
      .find((candidate) => candidate.startsWith('Name:'));
    if (line === undefined) continue;
    const name = line.slice('Name:'.length).trim();
    index.set(name, [...(index.get(name) ?? []), path]);
  }
  return index;
}

function forgeScriptFor(index: ReadonlyMap<string, readonly string[]>, storeName: string): string {
  const faces = storeName.split(' // ');
  const paths = index.get(storeName) ?? index.get(faces[0]!) ?? [];
  const exact = [...index.values()].flat().filter((path) => path.endsWith(`/${slug(storeName)}.txt`));
  const chosen = paths.length === 1 ? paths : paths.filter((path) => exact.includes(path));
  if (chosen.length !== 1) throw new Error(`${storeName} owns ${String(paths.length)} Forge scripts`);
  return chosen[0]!;
}

async function main(argv: readonly string[]): Promise<void> {
  if (argv.includes('--help')) {
    console.log(USAGE);
    return;
  }
  const snapshot = readFileSync(arg(argv, '--snapshot'));
  const retrievedAt = arg(argv, '--retrieved-at');
  const outDir = arg(argv, '--out-dir');
  const legacy = loadLegacyCubeProvenance(LEGACY_CUBE_PROVENANCE_PATH);
  const archive = readFileSync(arg(argv, '--forge-scripts'));
  if (sha256(archive) !== legacy.forge.cardScriptArchiveSha256)
    throw new Error('Forge archive checksum drift');

  const page = parseVintageCubePage(snapshot, retrievedAt.slice(0, 4));
  const root = mkdtempSync(join(tmpdir(), 'mtg-vintage-cube-scripts-'));
  const store = openStore(arg(argv, '--store'), { readonly: true });
  try {
    const unzipped = spawnSync('unzip', ['-q', arg(argv, '--forge-scripts'), '-d', root], {
      encoding: 'utf8',
    });
    if (unzipped.status !== 0) throw new Error(`unzip failed: ${unzipped.stderr}`);
    const scripts = scriptIndex(root);
    const identities: VintageCubeProvenance['identities'] = [];
    const unresolved: VintageCubeProvenance['unresolved'] = [];
    for (const row of page.sourceRows) {
      const correctedName = correctedVintageCubeName({ reviewedCorrections: [...CORRECTIONS] }, row.name);
      const matches = findLegacyCubeStoreIdentities(store, correctedName);
      if (matches.length > 1) throw new Error(`${correctedName} resolved ${String(matches.length)} times`);
      const match = matches[0];
      if (match === undefined) {
        unresolved.push({
          position: row.position,
          sourceName: row.name,
          correctedName,
          color: row.color,
          reason: 'absent from the pinned Scryfall oracle snapshot',
        });
        continue;
      }
      identities.push({
        position: row.position,
        sourceName: row.name,
        correctedName,
        color: row.color,
        storeOracleId: match.oracleId,
        storeName: match.storedName,
        forgeScript: forgeScriptFor(scripts, match.storedName),
      });
    }
    const artifact = VintageCubeProvenanceSchema.parse({
      schemaVersion: 1,
      source: {
        url: 'https://www.mtgo.com/vintage-cube-cardlist',
        pageTitle: 'Vintage Cube Cardlist',
        edition: 'Holiday version',
        editionEvidence: EDITION_EVIDENCE,
        effectiveOn: page.effectiveOn,
        effectiveAt: `${page.effectiveOn} 10:00 America/Los_Angeles`,
        updatedOn: page.updatedOn,
        updateNote: 'Dec 10 - Swapped Vicious Rivalry in for Apha Deathclaw (the page misspells Alpha)',
        retrievedAt,
        mutability:
          'MTGO edits this page in place; this artifact is a dated snapshot of the bytes with the recorded checksum, not a live reference.',
        rawBytes: snapshot.byteLength,
        rawSha256: sha256(snapshot),
        membershipAuthority: 'Full Card List',
      },
      normalization: {
        version: 1,
        format: 'name-tab-color-lf-v1',
        sha256: sha256(normalizeVintageCubeRows(page.sourceRows)),
      },
      sourceRows: page.sourceRows,
      changeRows: page.changeRows,
      reviewedCorrections: CORRECTIONS,
      changeConflicts: CHANGE_CONFLICTS,
      store: legacy.store,
      forge: {
        version: legacy.forge.version,
        releaseUrl: legacy.forge.releaseUrl,
        cardScriptArchiveSha256: legacy.forge.cardScriptArchiveSha256,
        cardScriptFiles: legacy.forge.cardScriptFiles,
      },
      identities,
      unresolved,
    });
    verifyVintageCubeProvenance(artifact);
    verifyVintageCubeSnapshot(artifact, snapshot);
    verifyVintageCubeStore(artifact, store);
    const catalog = buildVintageCubePrintedCatalog(artifact, {
      resolveCard: (oracleId) => {
        const row = getCardByOracleId(store, oracleId);
        return row === null ? null : ScryfallCardSchema.parse(JSON.parse(row.rawJson) as unknown);
      },
      readForgeScript: (path) => {
        try {
          return readFileSync(join(root, path));
        } catch {
          return null;
        }
      },
    });
    const emit = async (file: string, value: unknown): Promise<void> => {
      const path = join(outDir, file);
      writeFileSync(
        path,
        await format(JSON.stringify(value), { ...(await resolveConfig(process.cwd())), filepath: path }),
        'utf8',
      );
    };
    await emit(VINTAGE_CUBE_PROVENANCE_FILE, artifact);
    await emit('vintage-cube-2026-12-card-catalog-v1.json', catalog);
    console.log(
      `${String(artifact.sourceRows.length)} source rows, ${String(identities.length)} identities, ` +
        `${String(unresolved.length)} unresolved; catalog content ${catalog.contentSha256}`,
    );
  } finally {
    rmSync(root, { force: true, recursive: true });
    closeStore(store);
  }
}

try {
  await main(process.argv.slice(2));
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
}
