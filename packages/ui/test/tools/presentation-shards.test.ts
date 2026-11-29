import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parsePrintedPresentationIndex,
  parsePrintedPresentationShard,
  presentationLookupNames,
  presentationShardOf,
} from '@mtg/printed-card';
import { everyPresentation, loadPrintedPresentationSource } from '../../src/lab/printed-presentation-source';
import { PRESENTATION_SHARD_BYTE_BUDGET, stagedPresentation } from '../../tools/presentation-shards';
import { presentation, presentationCatalog, servedPresentation } from '../support/presentation-fixture';

const CARDS = Array.from({ length: 120 }, (_unused, index) =>
  index % 10 === 0
    ? presentation(
        index + 1,
        `Left ${String(index)} // Right ${String(index)}`,
        [`Left ${String(index)}`, `Right ${String(index)}`],
        [`Left ${String(index)}`],
      )
    : presentation(index + 1, `Probe ${String(index)}`),
);
const ONE_CARD_BYTES = Buffer.byteLength(JSON.stringify(CARDS[1]));
const sha256 = (body: string): string => createHash('sha256').update(body).digest('hex');

describe('staged presentation shards', () => {
  it('keeps one shard when the whole catalog fits the budget', () => {
    const staged = stagedPresentation(presentationCatalog(CARDS), 'formats/probe');
    expect(staged.shardCount).toBe(1);
    expect(staged.files).toHaveLength(2);
    expect(Buffer.byteLength(staged.files[1]!.body)).toBeLessThanOrEqual(PRESENTATION_SHARD_BYTE_BUDGET);
  });

  it('doubles the shard count until every shard is within the budget', () => {
    const byteBudget = ONE_CARD_BYTES * 12;
    const staged = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', byteBudget);
    expect(staged.shardCount).toBeGreaterThan(8);
    expect(Math.log2(staged.shardCount) % 1).toBe(0);
    expect(staged.files).toHaveLength(staged.shardCount + 1);
    for (const file of staged.files.slice(1)) {
      expect(Buffer.byteLength(file.body)).toBeLessThanOrEqual(byteBudget);
    }
    const halved = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', byteBudget * 64);
    expect(halved.shardCount).toBeLessThan(staged.shardCount);
  });

  it('names the index and every shard after the bytes it holds', () => {
    const staged = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', ONE_CARD_BYTES * 12);
    const [indexFile, ...shardFiles] = staged.files;
    expect(staged.indexUrl).toBe(indexFile!.url);
    expect(indexFile!.url).toBe(`formats/probe/presentation-index-${sha256(indexFile!.body)}.json`);
    const index = parsePrintedPresentationIndex(JSON.parse(indexFile!.body));
    expect(index.cardCount).toBe(CARDS.length);
    expect(index.shards).toHaveLength(staged.shardCount);
    shardFiles.forEach((file, shard) => {
      expect(file.url).toBe(`formats/probe/presentation-shard-${String(shard)}-${sha256(file.body)}.json`);
      expect(index.shards[shard]).toEqual({
        sha256: sha256(file.body),
        cardCount: parsePrintedPresentationShard(JSON.parse(file.body)).cards.length,
      });
    });
    expect(new Set(staged.files.map((file) => file.url)).size).toBe(staged.files.length);
  });

  it('stages the same bytes for the same catalog, and a new index name when one card changes', () => {
    const first = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', ONE_CARD_BYTES * 12);
    const again = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', ONE_CARD_BYTES * 12);
    expect(again).toEqual(first);
    const changed = stagedPresentation(
      presentationCatalog([...CARDS.slice(0, -1), presentation(120, 'Probe renamed')]),
      'formats/probe',
      ONE_CARD_BYTES * 12,
    );
    expect(changed.indexUrl).not.toBe(first.indexUrl);
  });

  it('holds every card where each of its lookup names is read from', () => {
    const staged = stagedPresentation(presentationCatalog(CARDS), 'formats/probe', ONE_CARD_BYTES * 12);
    const shards = staged.files
      .slice(1)
      .map((file) => parsePrintedPresentationShard(JSON.parse(file.body)).cards);
    for (const card of CARDS) {
      for (const name of presentationLookupNames(card)) {
        const held = shards[presentationShardOf(name, staged.shardCount)]!;
        expect(held.some((entry) => entry.physicalId === card.physicalId)).toBe(true);
      }
    }
  });

  it('reads back, through the page loader, exactly the catalog it was given', async () => {
    const served = servedPresentation(CARDS, ONE_CARD_BYTES * 12);
    const source = await loadPrintedPresentationSource(served.staged.indexUrl, served.fetchJson);
    expect(source.shardCount).toBe(served.staged.shardCount);
    expect(await everyPresentation(source)).toEqual(CARDS);
  });

  it('refuses a budget no split can meet instead of staging an oversized shard', () => {
    expect(() => stagedPresentation(presentationCatalog(CARDS), 'formats/probe', 64)).toThrow(
      /No split into 4096 presentation shards or fewer keeps every shard within 64 bytes/,
    );
  });
});
