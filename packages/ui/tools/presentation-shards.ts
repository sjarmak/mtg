import { createHash } from 'node:crypto';
import { partitionPresentations, PRINTED_PRESENTATION_SHARD_KEY } from '@mtg/printed-card';
import type { PrintedPresentationCatalog, PrintedPresentationIndex } from '@mtg/printed-card';
import { presentationShardUrl } from '../src/lab/printed-presentation-source';

export const PRESENTATION_SHARD_BYTE_BUDGET = 256 * 1024;
const MAXIMUM_SHARD_COUNT = 4096;

export interface StagedPresentation {
  readonly indexUrl: string;
  readonly shardCount: number;
  readonly files: readonly { readonly url: string; readonly body: string }[];
}

function sha256(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

function shardBodies(
  catalog: PrintedPresentationCatalog,
  shardCount: number,
): readonly { readonly body: string; readonly cardCount: number }[] {
  return partitionPresentations(catalog.cards, shardCount).map((cards, shard) => ({
    body: `${JSON.stringify({ schemaVersion: 1, kind: 'printed-presentation-shard', shard, shardCount, cards })}\n`,
    cardCount: cards.length,
  }));
}

export function stagedPresentation(
  catalog: PrintedPresentationCatalog,
  directory: string,
  byteBudget: number = PRESENTATION_SHARD_BYTE_BUDGET,
): StagedPresentation {
  for (let shardCount = 1; shardCount <= MAXIMUM_SHARD_COUNT; shardCount *= 2) {
    const shards = shardBodies(catalog, shardCount);
    if (shards.some((shard) => Buffer.byteLength(shard.body) > byteBudget)) continue;
    const index: PrintedPresentationIndex = {
      schemaVersion: 1,
      kind: 'printed-presentation-index',
      selection: catalog.selection,
      shardKey: PRINTED_PRESENTATION_SHARD_KEY,
      cardCount: catalog.cards.length,
      shards: shards.map((shard) => ({ sha256: sha256(shard.body), cardCount: shard.cardCount })),
    };
    const indexBody = `${JSON.stringify(index)}\n`;
    const indexUrl = `${directory}/presentation-index-${sha256(indexBody)}.json`;
    return {
      indexUrl,
      shardCount,
      files: [
        { url: indexUrl, body: indexBody },
        ...shards.map((shard, number) => ({
          url: presentationShardUrl(indexUrl, number, index.shards[number]!.sha256),
          body: shard.body,
        })),
      ],
    };
  }
  throw new Error(
    `No split into ${String(MAXIMUM_SHARD_COUNT)} presentation shards or fewer keeps every shard within ${String(byteBudget)} bytes`,
  );
}
