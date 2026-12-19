import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGame } from '@mtg/kernel';
import { parseCard, SET_CODE_PATTERN, type Card } from '@mtg/dsl';
import {
  checkCommanderDeck,
  parsePrintedCardCatalog,
  validatePrintedDisplayMetadata,
} from '@mtg/printed-card';
import { ArtManifestSchema, type ArtManifest } from '@mtg/render-spec';
import { z } from 'zod';
import { CommanderDecks, type CommanderTable } from '../src/lab/commander-table';
import { checkPrintedConstructedBundle } from '../src/lab/printed-constructed-format';
import { compileBatch } from './produce-rtr-native-constructed';

const DATA = 'packages/data/data';
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

const rowSchema = z.object({
  oracleId: z.uuid(),
  printings: z.array(
    z.object({
      format: z.string(),
      physicalId: z.string(),
      scryfallId: z.uuid(),
      products: z.record(z.string(), z.number().int().positive()),
    }),
  ),
  rules: z.record(z.string(), z.unknown()).optional(),
});
const batchSchema = z.object({ rows: z.array(rowSchema).min(1) });
const formatsSchema = z.object({
  formats: z.array(
    z.object({
      id: z.string(),
      name: z.string().optional(),
      formatFile: z.string().optional(),
      displayMetadataFile: z.string().optional(),
      catalogs: z.array(z.object({ code: z.string(), name: z.string(), file: z.string() })),
    }),
  ),
});

export const NATIVE_COMMANDER_FORMATS: readonly string[] = ['scd'];

export interface NativeCommanderProduction {
  readonly setName: string;
  readonly table: CommanderTable;
  readonly art: ArtManifest;
  readonly set: {
    readonly set: { readonly code: string; readonly name: string; readonly origin: 'official' };
    readonly cards: readonly Card[];
  };
}

function catalogArtCrop(
  images: readonly { readonly face: number | null; readonly uris: Readonly<Record<string, string>> }[],
): string | undefined {
  const chosen =
    images.find((candidate) => candidate.face === 0) ??
    images.find((candidate) => candidate.face === null) ??
    images[0];
  const crop = chosen?.uris['art_crop'];
  return typeof crop === 'string' && crop.length > 0 ? crop : undefined;
}

export async function stageNativeCommander(
  formatId: string,
  repoRoot = process.cwd(),
  batchInput: unknown = compileBatch(),
): Promise<NativeCommanderProduction> {
  const read = (path: string): unknown =>
    JSON.parse(readFileSync(join(repoRoot, DATA, path), 'utf8')) as unknown;
  const row = formatsSchema
    .parse(read('printed-formats-v1.json'))
    .formats.find((entry) => entry.id === formatId);
  if (row?.formatFile === undefined || row.displayMetadataFile === undefined) {
    throw new Error(`Printed Commander format ${formatId} has no formatFile or displayMetadataFile`);
  }
  const catalogs = row.catalogs.map((source) => parsePrintedCardCatalog(read(`${formatId}/${source.file}`)));
  const { format, printings } = await checkPrintedConstructedBundle(
    read(`${formatId}/${row.formatFile}`),
    catalogs,
    async (text) => sha(text),
  );
  if (format.id !== formatId || format.rules.variant !== 'commander') {
    throw new Error(`Printed format ${formatId} is not a Commander format`);
  }
  const rarities = Object.assign(
    {},
    ...validatePrintedDisplayMetadata(read(`${formatId}/${row.displayMetadataFile}`), catalogs).catalogs.map(
      (source) => source.rarities,
    ),
  ) as Record<string, string>;
  const batch = batchSchema.parse(batchInput);
  const compiled = new Map<string, Card>();
  const artByCardId: Record<string, string> = {};
  const manifestArt: Record<string, readonly { readonly href: string; readonly alt: string }[]> = {};
  const formatCode = formatId.toUpperCase();

  for (const { oracleId, printings: rowPrintings, rules } of batch.rows) {
    for (const printing of rowPrintings) {
      if (printing.format !== formatId) continue;
      const source = printings.get(printing.physicalId);
      if (source === undefined || rules === undefined || compiled.has(printing.physicalId)) continue;
      if (oracleId !== source.oracleId || printing.scryfallId !== source.scryfallId) {
        throw new Error(`Unbound ${formatId} compiler printing: ${printing.physicalId}`);
      }
      const catalog = printing.physicalId.split('-printed-')[0]!;
      const id = `${catalog}-${source.position}`;
      const cardSetCode = SET_CODE_PATTERN.test(formatCode) ? formatCode : catalog.toUpperCase();
      const card = parseCard({
        ...rules,
        id,
        set: { code: cardSetCode, collectorNumber: source.position },
        rarity: rarities[printing.physicalId],
      });
      compiled.set(printing.physicalId, card);
      const crop = source.art.status === 'available' ? catalogArtCrop(source.art.images) : undefined;
      if (crop !== undefined) {
        artByCardId[card.id] = crop;
        manifestArt[card.id] = [{ href: crop, alt: card.name }];
      }
    }
  }

  const usedCards = new Map<string, Card>();
  const decks = CommanderDecks.parse(
    format.decks.map((deck) => {
      const verdict = checkCommanderDeck(deck, printings);
      if (!verdict.legal) {
        throw new Error(
          `Illegal ${formatId} Commander deck ${deck.id}: ${verdict.findings.map((finding) => finding.detail).join('; ')}`,
        );
      }
      const leaders = deck.commanders.map(({ physicalId, name }) => {
        const card = compiled.get(physicalId);
        if (card === undefined) {
          throw new Error(`Missing compiled card for ${formatId}/${deck.id}: ${name} (${physicalId})`);
        }
        usedCards.set(card.id, card);
        return card;
      });
      const [primary, ...alternatives] = leaders;
      if (primary === undefined) {
        throw new Error(`Commander deck ${formatId}/${deck.id} has no commander`);
      }
      const mainboard: Card[] = [];
      for (const slot of deck.cards) {
        const card = compiled.get(slot.physicalId);
        if (card === undefined) {
          throw new Error(
            `Missing compiled card for ${formatId}/${deck.id}: ${slot.name} (${slot.physicalId})`,
          );
        }
        usedCards.set(card.id, card);
        for (let i = 0; i < slot.count; i += 1) mainboard.push(card);
      }
      return {
        id: deck.id,
        name: deck.name,
        commander: primary,
        alternativeCommanders: alternatives,
        cards: mainboard,
      };
    }),
  );

  for (let i = 0; i < decks.length; i += 1) {
    const you = decks[i]!;
    const opponent = decks[(i + 1) % decks.length]!;
    for (const commander of [you.commander, ...you.alternativeCommanders]) {
      createGame({
        seed: `commander-validation:${formatId}:${you.id}`,
        decks: [
          { name: you.name, commander, cards: you.cards },
          { name: opponent.name, commander: opponent.commander, cards: opponent.cards },
        ],
      });
    }
  }

  const setName = row.catalogs[0]?.name ?? format.name;
  return {
    setName,
    table: { setCode: formatCode, decks, art: artByCardId },
    art: ArtManifestSchema.parse({ formatVersion: 2, art: manifestArt }),
    set: {
      set: { code: formatCode, name: setName, origin: 'official' },
      cards: [...usedCards.values()],
    },
  };
}
