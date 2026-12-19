import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { InvalidInputError } from '../errors';
import { findLegacyCubeStoreIdentities } from '../legacy-cube/provenance';
import type { DataStore } from '../store/store';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const NonemptyString = z.string().min(1);
const OracleIdSchema = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);

export const VINTAGE_CUBE_FORMAT = 'vintage-cube-2026-12';
export const VINTAGE_CUBE_PROVENANCE_FILE = 'vintage-cube-2026-12-v1.json';

export const VintageCubeSourceRowSchema = z.object({
  position: z.number().int().positive(),
  name: NonemptyString,
  color: NonemptyString,
});

export const VintageCubeChangeRowSchema = z.object({
  position: z.number().int().positive(),
  colorIn: NonemptyString,
  cardIn: NonemptyString,
  colorOut: NonemptyString,
  cardOut: NonemptyString,
});

export const VintageCubeCorrectionSchema = z.object({
  sourceName: NonemptyString,
  correctedName: NonemptyString,
  reason: NonemptyString,
});

export const VintageCubeChangeConflictSchema = z.object({
  card: NonemptyString,
  changeRows: z.array(z.number().int().positive()).min(2),
  fullCardlist: z.enum(['present', 'absent']),
  evidence: NonemptyString,
});

export const VintageCubeIdentitySchema = z.object({
  position: z.number().int().positive(),
  sourceName: NonemptyString,
  correctedName: NonemptyString,
  color: NonemptyString,
  storeOracleId: OracleIdSchema,
  storeName: NonemptyString,
  forgeScript: NonemptyString,
});

export const VintageCubeUnresolvedSchema = z.object({
  position: z.number().int().positive(),
  sourceName: NonemptyString,
  correctedName: NonemptyString,
  color: NonemptyString,
  reason: z.literal('absent from the pinned Scryfall oracle snapshot'),
});

export const VintageCubeProvenanceSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.object({
    url: z.literal('https://www.mtgo.com/vintage-cube-cardlist'),
    pageTitle: z.literal('Vintage Cube Cardlist'),
    edition: z.literal('Holiday version'),
    editionEvidence: NonemptyString,
    effectiveOn: DateSchema,
    effectiveAt: NonemptyString,
    updatedOn: DateSchema,
    updateNote: NonemptyString,
    retrievedAt: z.iso.datetime(),
    mutability: NonemptyString,
    rawBytes: z.number().int().positive(),
    rawSha256: Sha256Schema,
    membershipAuthority: z.literal('Full Card List'),
  }),
  normalization: z.object({
    version: z.literal(1),
    format: z.literal('name-tab-color-lf-v1'),
    sha256: Sha256Schema,
  }),
  sourceRows: z.array(VintageCubeSourceRowSchema).length(540),
  changeRows: z.array(VintageCubeChangeRowSchema).length(41),
  reviewedCorrections: z.array(VintageCubeCorrectionSchema),
  changeConflicts: z.array(VintageCubeChangeConflictSchema),
  store: z.object({
    provider: z.literal('Scryfall oracle_cards'),
    bulkFile: NonemptyString,
    bulkUpdatedAt: NonemptyString,
    bulkSha256: Sha256Schema,
    oracleCards: z.number().int().positive(),
    resolutionPolicy: NonemptyString,
  }),
  forge: z.object({
    version: NonemptyString,
    releaseUrl: z.url(),
    cardScriptArchiveSha256: Sha256Schema,
    cardScriptFiles: z.number().int().positive(),
  }),
  identities: z.array(VintageCubeIdentitySchema),
  unresolved: z.array(VintageCubeUnresolvedSchema),
});

export type VintageCubeSourceRow = z.infer<typeof VintageCubeSourceRowSchema>;
export type VintageCubeChangeRow = z.infer<typeof VintageCubeChangeRowSchema>;
export type VintageCubeIdentity = z.infer<typeof VintageCubeIdentitySchema>;
export type VintageCubeProvenance = z.infer<typeof VintageCubeProvenanceSchema>;

export interface ParsedVintageCubePage {
  readonly updatedOn: string;
  readonly effectiveOn: string;
  readonly sourceRows: readonly VintageCubeSourceRow[];
  readonly changeRows: readonly VintageCubeChangeRow[];
}

export const VINTAGE_CUBE_PROVENANCE_PATH = fileURLToPath(
  new URL(`../../data/${VINTAGE_CUBE_PROVENANCE_FILE}`, import.meta.url),
);

const MONTHS: Readonly<Record<string, string>> = {
  January: '01',
  February: '02',
  March: '03',
  April: '04',
  May: '05',
  June: '06',
  July: '07',
  August: '08',
  September: '09',
  October: '10',
  November: '11',
  December: '12',
};

function invalid(message: string): never {
  throw new InvalidInputError('Vintage Cube provenance', message);
}

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function normalizeVintageCubeRows(rows: readonly VintageCubeSourceRow[]): string {
  return rows.map((row) => `${row.name}\t${row.color}\n`).join('');
}

function htmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_whole, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-f]+);/gi, (_whole, digits: string) =>
      String.fromCodePoint(Number.parseInt(digits, 16)),
    )
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tableRowsAfterHeading(html: string, heading: RegExp): string[][] {
  const match = html.match(
    new RegExp(
      `<h1\\s+class="accordion">${heading.source}<\\/h1>\\s*<table[^>]*>[\\s\\S]*?<tbody>([\\s\\S]*?)<\\/tbody>`,
    ),
  );
  if (match?.[1] === undefined) invalid(`missing table for ${heading.source}`);
  return [...match[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...(row[1] ?? '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => htmlText(cell[1] ?? '')),
  );
}

function monthDay(text: string, label: string): string {
  const match = text.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})/,
  );
  if (match?.[1] === undefined || match[2] === undefined) invalid(`missing ${label} date`);
  return `${MONTHS[match[1]]!}-${match[2].padStart(2, '0')}`;
}

export function parseVintageCubePage(bytes: Uint8Array, year: string): ParsedVintageCubePage {
  let html: string;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    invalid(cause instanceof Error ? `page is not UTF-8: ${cause.message}` : 'page is not UTF-8');
  }
  const updated = html.match(/<strong>Updated:\s*([^<]+)<\/strong>/);
  const effective = html.match(/<strong>Effective Date:\s*([^<]+)<\/strong>/);
  if (updated?.[1] === undefined || effective?.[1] === undefined) {
    invalid('missing Updated or Effective Date line');
  }
  const full = tableRowsAfterHeading(
    html,
    /<span[^>]*>Starting [A-Za-z]+ \d+<\/span> - Vintage Cube Full Card List/,
  );
  const changes = tableRowsAfterHeading(html, /Changelist [A-Za-z]+ \d+/);
  if (full[0]?.join('|') !== 'Color|Card') invalid('Full Card List header drift');
  if (changes[0]?.join('|') !== 'Color|In|Color|Out') invalid('Changelist header drift');
  return {
    updatedOn: `${year}-${monthDay(updated[1], 'Updated')}`,
    effectiveOn: `${year}-${monthDay(effective[1], 'Effective')}`,
    sourceRows: full
      .slice(1)
      .map(([color, name], index) => VintageCubeSourceRowSchema.parse({ position: index + 1, name, color })),
    changeRows: changes
      .slice(1)
      .map(([colorIn, cardIn, colorOut, cardOut], index) =>
        VintageCubeChangeRowSchema.parse({ position: index + 1, colorIn, cardIn, colorOut, cardOut }),
      ),
  };
}

export function correctedVintageCubeName(
  artifact: Pick<VintageCubeProvenance, 'reviewedCorrections'>,
  sourceName: string,
): string {
  return (
    artifact.reviewedCorrections.find((correction) => correction.sourceName === sourceName)?.correctedName ??
    sourceName
  );
}

function assertUnique(values: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) invalid(`duplicate ${label}: ${value}`);
    seen.add(value);
  }
}

export function verifyVintageCubeProvenance(input: VintageCubeProvenance): void {
  const parsed = VintageCubeProvenanceSchema.safeParse(input);
  if (!parsed.success) invalid(parsed.error.message);
  const artifact = parsed.data;
  for (const [index, row] of artifact.sourceRows.entries()) {
    if (row.position !== index + 1) invalid(`source position ${String(row.position)} is out of order`);
  }
  assertUnique(
    artifact.sourceRows.map((row) => row.name),
    'Full Card List name',
  );
  const actualNormalized = sha256(normalizeVintageCubeRows(artifact.sourceRows));
  if (actualNormalized !== artifact.normalization.sha256) {
    invalid(
      `normalized row checksum drift: expected ${artifact.normalization.sha256}, got ${actualNormalized}`,
    );
  }
  const corrected = new Set<string>();
  for (const correction of artifact.reviewedCorrections) {
    if (corrected.has(correction.sourceName)) invalid(`duplicate correction: ${correction.sourceName}`);
    corrected.add(correction.sourceName);
  }

  const members = [...artifact.identities, ...artifact.unresolved].sort(
    (left, right) => left.position - right.position,
  );
  if (members.length !== artifact.sourceRows.length) {
    invalid(
      `${String(members.length)} identities and unresolved rows for ${String(artifact.sourceRows.length)} source rows`,
    );
  }
  for (const [index, member] of members.entries()) {
    const row = artifact.sourceRows[index]!;
    if (
      member.position !== row.position ||
      member.sourceName !== row.name ||
      member.color !== row.color ||
      member.correctedName !== correctedVintageCubeName(artifact, row.name)
    ) {
      invalid(`position ${String(index + 1)} does not match its corrected source row`);
    }
  }
  assertUnique(
    artifact.identities.map((row) => row.storeOracleId),
    'store oracle id',
  );
  assertUnique(
    artifact.identities.map((row) => row.forgeScript),
    'Forge script path',
  );
  assertUnique(
    members.map((row) => row.correctedName),
    'corrected card name',
  );

  const inList = new Set(members.map((row) => row.correctedName));
  const conflicts = new Map(artifact.changeConflicts.map((conflict) => [conflict.card, conflict]));
  for (const row of artifact.changeRows) {
    const cardIn = correctedVintageCubeName(artifact, row.cardIn);
    if (!inList.has(cardIn) && !conflicts.has(cardIn)) {
      invalid(`Changelist card in is not in the Full Card List: ${cardIn}`);
    }
    if (inList.has(row.cardOut) && !conflicts.has(row.cardOut)) {
      invalid(
        `Changelist card out is still in the Full Card List without a recorded conflict: ${row.cardOut}`,
      );
    }
  }
  for (const conflict of artifact.changeConflicts) {
    for (const position of conflict.changeRows) {
      const row = artifact.changeRows[position - 1];
      if (row === undefined || (row.cardIn !== conflict.card && row.cardOut !== conflict.card)) {
        invalid(`Changelist row ${String(position)} does not name ${conflict.card}`);
      }
    }
    if (inList.has(conflict.card) !== (conflict.fullCardlist === 'present')) {
      invalid(`Full Card List membership does not support the conflict for ${conflict.card}`);
    }
  }
}

export function verifyVintageCubeSnapshot(artifact: VintageCubeProvenance, snapshot: Uint8Array): void {
  verifyVintageCubeProvenance(artifact);
  const page = parseVintageCubePage(snapshot, artifact.source.effectiveOn.slice(0, 4));
  if (page.updatedOn !== artifact.source.updatedOn) invalid('Updated date drift');
  if (page.effectiveOn !== artifact.source.effectiveOn) invalid('Effective Date drift');
  if (JSON.stringify(page.sourceRows) !== JSON.stringify(artifact.sourceRows))
    invalid('Full Card List drift');
  if (JSON.stringify(page.changeRows) !== JSON.stringify(artifact.changeRows)) invalid('Changelist drift');
  const actualHash = sha256(snapshot);
  if (snapshot.byteLength !== artifact.source.rawBytes || actualHash !== artifact.source.rawSha256) {
    invalid(
      `raw response checksum drift: expected ${artifact.source.rawSha256}/${String(artifact.source.rawBytes)} bytes, ` +
        `got ${actualHash}/${String(snapshot.byteLength)} bytes`,
    );
  }
}

export function verifyVintageCubeStore(artifact: VintageCubeProvenance, store: DataStore): void {
  verifyVintageCubeProvenance(artifact);
  const stats = store.db
    .prepare<[], { count: number; minimum: string | null; maximum: string | null }>(
      `SELECT COUNT(*) AS count, MIN(bulk_updated_at) AS minimum, MAX(bulk_updated_at) AS maximum
       FROM oracle_card WHERE source = 'scryfall'`,
    )
    .get();
  if (
    stats === undefined ||
    stats.count !== artifact.store.oracleCards ||
    stats.minimum !== artifact.store.bulkUpdatedAt ||
    stats.maximum !== artifact.store.bulkUpdatedAt
  ) {
    invalid(
      `store population pin drift: got ${String(stats?.count ?? 0)} rows at ${String(stats?.minimum)}..${String(stats?.maximum)}`,
    );
  }
  for (const identity of artifact.identities) {
    const matches = findLegacyCubeStoreIdentities(store, identity.correctedName);
    if (matches.length !== 1) invalid(`${identity.correctedName} resolved ${String(matches.length)} times`);
    const match = matches[0]!;
    if (match.oracleId !== identity.storeOracleId || match.storedName !== identity.storeName) {
      invalid(`store identity drift: ${identity.correctedName}`);
    }
  }
  for (const missing of artifact.unresolved) {
    if (findLegacyCubeStoreIdentities(store, missing.correctedName).length !== 0) {
      invalid(`${missing.correctedName} now resolves; it is pinned as unresolved`);
    }
  }
}

export function loadVintageCubeProvenance(
  path: string = VINTAGE_CUBE_PROVENANCE_PATH,
): VintageCubeProvenance {
  const parsed = VintageCubeProvenanceSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  if (!parsed.success) invalid(`${path}: ${parsed.error.message}`);
  verifyVintageCubeProvenance(parsed.data);
  return parsed.data;
}
