import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parsePrintedCardCatalog,
  serializedPrintedCardCatalogContent,
  type PrintedCardCatalog,
  type PrintedCardCatalogEntry,
} from '@mtg/printed-card';
import { InvalidInputError } from '../errors';
import { printedCardEntry } from '../printed-card/entry';
import type { ScryfallCard } from '../scryfall/schemas';
import type { LegacyCubeCatalogInputs } from '../legacy-cube/catalog';
import {
  VINTAGE_CUBE_FORMAT,
  VINTAGE_CUBE_PROVENANCE_FILE,
  loadVintageCubeProvenance,
  verifyVintageCubeProvenance,
  type VintageCubeProvenance,
} from './provenance';

export const VINTAGE_CUBE_PRINTED_CATALOG_PATH = fileURLToPath(
  new URL('../../data/vintage-cube-2026-12-card-catalog-v1.json', import.meta.url),
);

function invalid(message: string): never {
  throw new InvalidInputError('Vintage Cube printed-card catalog', message);
}

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function provenanceSha256(provenance: VintageCubeProvenance): string {
  return sha256(JSON.stringify(provenance));
}

function cardEntry(
  identity: VintageCubeProvenance['identities'][number],
  catalogPosition: number,
  inputs: LegacyCubeCatalogInputs,
): PrintedCardCatalogEntry {
  const card: ScryfallCard | null = inputs.resolveCard(identity.storeOracleId);
  if (card === null) invalid(`missing pinned Scryfall row for ${identity.correctedName}`);
  if (card.oracle_id !== identity.storeOracleId)
    invalid(`Oracle identity drift for ${identity.correctedName}`);
  if (card.name !== identity.storeName) {
    invalid(
      `stored name drift for ${identity.correctedName}: expected ${identity.storeName}, got ${card.name}`,
    );
  }
  const script = inputs.readForgeScript(identity.forgeScript);
  if (script === null) invalid(`missing Forge script for ${identity.correctedName}`);
  return printedCardEntry(
    VINTAGE_CUBE_FORMAT,
    {
      position: catalogPosition,
      sourceName: identity.sourceName,
      correctedName: identity.correctedName,
      forgeScript: identity.forgeScript,
    },
    card,
    script,
  );
}

export function buildVintageCubePrintedCatalog(
  provenance: VintageCubeProvenance,
  inputs: LegacyCubeCatalogInputs,
): PrintedCardCatalog {
  verifyVintageCubeProvenance(provenance);
  const withoutHash = {
    schemaVersion: 1 as const,
    kind: 'printed-card-catalog' as const,
    format: VINTAGE_CUBE_FORMAT,
    source: {
      provenanceArtifact: VINTAGE_CUBE_PROVENANCE_FILE,
      provenanceSha256: provenanceSha256(provenance),
      scryfallProvider: provenance.store.provider,
      scryfallBulkFile: provenance.store.bulkFile,
      scryfallBulkSha256: provenance.store.bulkSha256,
      scryfallBulkUpdatedAt: provenance.store.bulkUpdatedAt,
    },
    forgeVersion: provenance.forge.version,
    cards: provenance.identities.map((identity, index) => cardEntry(identity, index + 1, inputs)),
    contentSha256: '0'.repeat(64),
  };
  const parsed = parsePrintedCardCatalog(withoutHash);
  const catalog = parsePrintedCardCatalog({
    ...withoutHash,
    contentSha256: sha256(serializedPrintedCardCatalogContent(parsed)),
  });
  verifyVintageCubePrintedCatalog(catalog, provenance);
  return catalog;
}

export function verifyVintageCubePrintedCatalog(input: unknown, provenance: VintageCubeProvenance): void {
  verifyVintageCubeProvenance(provenance);
  const catalog = parsePrintedCardCatalog(input);
  if (catalog.format !== VINTAGE_CUBE_FORMAT) invalid(`format drift: ${catalog.format}`);
  if (catalog.cards.length !== provenance.identities.length) {
    invalid(`expected ${String(provenance.identities.length)} cards, found ${String(catalog.cards.length)}`);
  }
  if (
    catalog.source.provenanceArtifact !== VINTAGE_CUBE_PROVENANCE_FILE ||
    catalog.source.provenanceSha256 !== provenanceSha256(provenance)
  ) {
    invalid('provenance artifact identity drift');
  }
  if (
    catalog.source.scryfallProvider !== provenance.store.provider ||
    catalog.source.scryfallBulkFile !== provenance.store.bulkFile ||
    catalog.source.scryfallBulkSha256 !== provenance.store.bulkSha256 ||
    catalog.source.scryfallBulkUpdatedAt !== provenance.store.bulkUpdatedAt
  ) {
    invalid('pinned Scryfall source drift');
  }
  if (catalog.forgeVersion !== provenance.forge.version) invalid('Forge version drift');

  const oracleIds = new Set<string>();
  for (const [index, card] of catalog.cards.entries()) {
    const identity = provenance.identities[index];
    if (
      identity === undefined ||
      card.sourceName !== identity.sourceName ||
      card.correctedName !== identity.correctedName ||
      card.name !== identity.storeName ||
      card.oracleId !== identity.storeOracleId ||
      card.forgeScript !== identity.forgeScript
    ) {
      invalid(`identity drift at catalog position ${String(index + 1)}`);
    }
    if (oracleIds.has(card.oracleId))
      invalid(`duplicate Oracle identity at catalog position ${String(index + 1)}`);
    oracleIds.add(card.oracleId);
  }
  const actualHash = sha256(serializedPrintedCardCatalogContent(catalog));
  if (actualHash !== catalog.contentSha256) {
    invalid(`checksum drift: expected ${catalog.contentSha256}, got ${actualHash}`);
  }
}

export function loadVintageCubePrintedCatalog(
  path: string = VINTAGE_CUBE_PRINTED_CATALOG_PATH,
  provenance: VintageCubeProvenance = loadVintageCubeProvenance(),
): PrintedCardCatalog {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (cause) {
    invalid(cause instanceof Error ? `${path}: ${cause.message}` : `${path}: unreadable JSON`);
  }
  const catalog = parsePrintedCardCatalog(value);
  verifyVintageCubePrintedCatalog(catalog, provenance);
  return catalog;
}
