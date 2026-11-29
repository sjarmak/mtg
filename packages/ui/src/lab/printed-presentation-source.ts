import {
  parsePrintedPresentationIndex,
  parsePrintedPresentationShard,
  presentationShardsOf,
} from '@mtg/printed-card';
import type { PrintedCardPresentation } from '@mtg/printed-card';

export interface PrintedPresentationSource {
  readonly cardCount: number;
  readonly shardCount: number;
  readonly shard: (shard: number) => Promise<readonly PrintedCardPresentation[]>;
}

export function presentationShardUrl(indexUrl: string, shard: number, sha256: string): string {
  const directory = indexUrl.slice(0, indexUrl.lastIndexOf('/') + 1);
  return `${directory}presentation-shard-${String(shard)}-${sha256}.json`;
}

export async function loadPrintedPresentationSource(
  indexUrl: string,
  fetchJson: (url: string) => Promise<unknown>,
): Promise<PrintedPresentationSource> {
  const index = parsePrintedPresentationIndex(await fetchJson(indexUrl));
  const shardCount = index.shards.length;
  const held = new Map<number, Promise<readonly PrintedCardPresentation[]>>();
  const read = async (shard: number): Promise<readonly PrintedCardPresentation[]> => {
    const entry = index.shards[shard];
    if (entry === undefined) {
      throw new RangeError(`Presentation shard ${String(shard)} is outside 0..${String(shardCount - 1)}`);
    }
    const loaded = parsePrintedPresentationShard(
      await fetchJson(presentationShardUrl(indexUrl, shard, entry.sha256)),
    );
    if (loaded.shard !== shard || loaded.shardCount !== shardCount) {
      throw new Error(
        `Presentation shard ${String(shard)} of ${String(shardCount)} was served as shard ${String(loaded.shard)} of ${String(loaded.shardCount)}`,
      );
    }
    if (loaded.cards.length !== entry.cardCount) {
      throw new Error(
        `Presentation shard ${String(shard)} holds ${String(loaded.cards.length)} cards where its index promises ${String(entry.cardCount)}`,
      );
    }
    const stray = loaded.cards.find((card) => !presentationShardsOf(card, shardCount).includes(shard));
    if (stray !== undefined) {
      throw new Error(
        `Presentation shard ${String(shard)} holds ${stray.name}, which no lookup reaches there`,
      );
    }
    return loaded.cards;
  };
  return {
    cardCount: index.cardCount,
    shardCount,
    shard: (shard) => {
      const waiting = held.get(shard);
      if (waiting !== undefined) return waiting;
      const next = read(shard);
      held.set(shard, next);
      next.catch(() => {
        if (held.get(shard) === next) held.delete(shard);
      });
      return next;
    },
  };
}

export async function everyPresentation(
  source: PrintedPresentationSource,
): Promise<readonly PrintedCardPresentation[]> {
  const shards = await Promise.all(
    Array.from({ length: source.shardCount }, (_unused, shard) => source.shard(shard)),
  );
  const cards = new Map(shards.flat().map((card) => [card.physicalId, card]));
  if (cards.size !== source.cardCount) {
    throw new Error(
      `Presentation shards hold ${String(cards.size)} cards where their index promises ${String(source.cardCount)}`,
    );
  }
  return [...cards.values()].sort((left, right) => left.position - right.position);
}
