import { describe, expect, it } from 'vitest';
import { presentationShardOf } from '@mtg/printed-card';
import {
  everyPresentation,
  loadPrintedPresentationSource,
  presentationShardUrl,
} from '../../src/lab/printed-presentation-source';
import { presentation, servedPresentation } from '../support/presentation-fixture';

const CARDS = Array.from({ length: 96 }, (_unused, index) =>
  presentation(index + 1, `Probe ${String(index)}`),
);
const BUDGET = Buffer.byteLength(JSON.stringify(CARDS[0])) * 10;

async function loaded() {
  const served = servedPresentation(CARDS, BUDGET);
  const source = await loadPrintedPresentationSource(served.staged.indexUrl, served.fetchJson);
  return { served, source };
}

function shardsApart(shardCount: number, wanted: number): readonly string[] {
  const names = new Map<number, string>();
  for (const card of CARDS) {
    const shard = presentationShardOf(card.name, shardCount);
    if (!names.has(shard)) names.set(shard, card.name);
    if (names.size === wanted) break;
  }
  return [...names.values()];
}

describe('printed presentation source', () => {
  it('fetches only the index until a face is asked for', async () => {
    const { served, source } = await loaded();
    expect(served.fetched).toEqual([served.staged.indexUrl]);
    expect(source.cardCount).toBe(CARDS.length);
    expect(source.shardCount).toBeGreaterThanOrEqual(8);
  });

  it('finds a name in each of three shards with one fetch apiece, and misses a name nobody printed', async () => {
    const { served, source } = await loaded();
    const names = shardsApart(source.shardCount, 3);
    expect(names).toHaveLength(3);
    for (const name of names) {
      const shard = presentationShardOf(name, source.shardCount);
      const first = await source.shard(shard);
      const again = await source.shard(shard);
      expect(again).toBe(first);
      expect(first.filter((card) => card.name === name)).toHaveLength(1);
    }
    expect(served.fetched).toHaveLength(4);
    expect(new Set(served.fetched).size).toBe(4);

    const stranger = 'A Name No Catalog Carries';
    const strangerShard = await source.shard(presentationShardOf(stranger, source.shardCount));
    expect(strangerShard.some((card) => card.name === stranger)).toBe(false);
  });

  it('shares one fetch between two callers that ask before the shard arrives', async () => {
    const { served, source } = await loaded();
    const [left, right] = await Promise.all([source.shard(0), source.shard(0)]);
    expect(left).toBe(right);
    expect(served.fetched).toHaveLength(2);
  });

  it('asks again after a shard failed to arrive, and keeps it once it does', async () => {
    const served = servedPresentation(CARDS, BUDGET);
    let refuse = true;
    const calls: string[] = [];
    const source = await loadPrintedPresentationSource(served.staged.indexUrl, async (url) => {
      calls.push(url);
      if (refuse && url !== served.staged.indexUrl) throw new Error('the connection dropped');
      return served.fetchJson(url);
    });
    await expect(source.shard(2)).rejects.toThrow('the connection dropped');
    refuse = false;
    const cards = await source.shard(2);
    expect(await source.shard(2)).toBe(cards);
    expect(calls.filter((url) => url !== served.staged.indexUrl)).toHaveLength(2);
  });

  it('refuses a shard number outside the index', async () => {
    const { served, source } = await loaded();
    await expect(source.shard(source.shardCount)).rejects.toThrow(RangeError);
    await expect(source.shard(-1)).rejects.toThrow(RangeError);
    expect(served.fetched).toEqual([served.staged.indexUrl]);
  });

  it('refuses a shard served under another shard number', async () => {
    const served = servedPresentation(CARDS, BUDGET);
    const [first, second] = served.staged.files.slice(1);
    served.files.set(first!.url, second!.body);
    const source = await loadPrintedPresentationSource(served.staged.indexUrl, served.fetchJson);
    await expect(source.shard(0)).rejects.toThrow(/was served as shard 1 of/);
  });

  it('refuses a shard holding fewer cards than its index promises', async () => {
    const served = servedPresentation(CARDS, BUDGET);
    const file = served.staged.files.slice(1).find((entry) => {
      const body = JSON.parse(entry.body) as { readonly cards: readonly unknown[] };
      return body.cards.length > 1;
    })!;
    const body = JSON.parse(file.body) as { readonly shard: number; readonly cards: readonly unknown[] };
    served.files.set(file.url, JSON.stringify({ ...body, cards: body.cards.slice(1) }));
    const source = await loadPrintedPresentationSource(served.staged.indexUrl, served.fetchJson);
    await expect(source.shard(body.shard)).rejects.toThrow(/where its index promises/);
  });

  it('refuses a shard holding a card no lookup reaches there', async () => {
    const served = servedPresentation(CARDS, BUDGET);
    const files = served.staged.files.slice(1).map((entry) => ({
      url: entry.url,
      body: JSON.parse(entry.body) as { readonly shard: number; readonly cards: readonly unknown[] },
    }));
    const target = files.find((entry) => entry.body.cards.length > 0)!;
    const donor = files.find(
      (entry) => entry.body.shard !== target.body.shard && entry.body.cards.length > 0,
    )!;
    served.files.set(
      target.url,
      JSON.stringify({ ...target.body, cards: [donor.body.cards[0], ...target.body.cards.slice(1)] }),
    );
    const source = await loadPrintedPresentationSource(served.staged.indexUrl, served.fetchJson);
    await expect(source.shard(target.body.shard)).rejects.toThrow(/which no lookup reaches there/);
  });

  it('refuses an index that is not one', async () => {
    await expect(
      loadPrintedPresentationSource('formats/probe/presentation-index-x.json', async () => ({
        schemaVersion: 1,
        kind: 'printed-presentation-catalog',
      })),
    ).rejects.toThrow();
  });

  it('reads the shard beside its index', () => {
    expect(presentationShardUrl('formats/momir-basic/presentation-index-abc.json', 7, 'def')).toBe(
      'formats/momir-basic/presentation-shard-7-def.json',
    );
    expect(presentationShardUrl('presentation-index-abc.json', 0, 'def')).toBe(
      'presentation-shard-0-def.json',
    );
  });

  it('gathers every card once, in catalog order, and says so when the shards fall short', async () => {
    const { source } = await loaded();
    expect((await everyPresentation(source)).map((card) => card.position)).toEqual(
      CARDS.map((card) => card.position),
    );
    await expect(everyPresentation({ ...source, cardCount: CARDS.length + 1 })).rejects.toThrow(
      /hold 96 cards where their index promises 97/,
    );
  });
});
