import { useEffect, useMemo, useState } from 'react';
import { presentationShardOf } from '@mtg/printed-card';
import type { PrintedCardPresentation } from '@mtg/printed-card';
import type { PrintedPresentationSource } from '../../lab/printed-presentation-source';

export interface ShardPrintings {
  readonly cards: readonly PrintedCardPresentation[];
  readonly failure: string | null;
}

interface Held {
  readonly source: PrintedPresentationSource | undefined;
  readonly shards: ReadonlyMap<number, readonly PrintedCardPresentation[]>;
  readonly failure: string | null;
}

const NO_SHARDS: ReadonlyMap<number, readonly PrintedCardPresentation[]> = new Map();

export function wantedPresentationShards(names: readonly string[], shardCount: number): readonly number[] {
  return [...new Set(names.map((name) => presentationShardOf(name, shardCount)))].sort(
    (left, right) => left - right,
  );
}

export function useShardPrintings(
  source: PrintedPresentationSource | undefined,
  names: readonly string[],
): ShardPrintings {
  const [held, setHeld] = useState<Held>({ source, shards: NO_SHARDS, failure: null });
  const wanted = source === undefined ? '' : wantedPresentationShards(names, source.shardCount).join(',');
  useEffect(() => {
    if (source === undefined || wanted === '') return;
    let active = true;
    const current = (state: Held): Held =>
      state.source === source ? state : { source, shards: NO_SHARDS, failure: null };
    setHeld((state) => {
      const base = current(state);
      return base.failure === null ? base : { ...base, failure: null };
    });
    for (const shard of wanted.split(',').map(Number)) {
      source.shard(shard).then(
        (cards) => {
          if (!active) return;
          setHeld((state) => {
            const base = current(state);
            return base.shards.has(shard)
              ? base
              : { ...base, shards: new Map(base.shards).set(shard, cards) };
          });
        },
        (cause: unknown) => {
          if (!active) return;
          setHeld((state) => ({
            ...current(state),
            failure: cause instanceof Error ? cause.message : String(cause),
          }));
        },
      );
    }
    return (): void => {
      active = false;
    };
  }, [source, wanted]);
  const shards = held.source === source ? held.shards : NO_SHARDS;
  const cards = useMemo(() => {
    const distinct = new Map<string, PrintedCardPresentation>();
    for (const card of [...shards.values()].flat()) distinct.set(card.physicalId, card);
    return [...distinct.values()];
  }, [shards]);
  return { cards, failure: held.source === source ? held.failure : null };
}
