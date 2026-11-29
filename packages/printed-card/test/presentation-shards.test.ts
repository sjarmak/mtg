import { describe, expect, it } from 'vitest';
import {
  PRINTED_PRESENTATION_SHARD_KEY,
  parsePrintedPresentationIndex,
  parsePrintedPresentationShard,
  partitionPresentations,
  presentationLookupNames,
  presentationShardOf,
  presentationShardsOf,
} from '@mtg/printed-card';
import type { PrintedCardPresentation } from '@mtg/printed-card';

const UUID = '00000000-0000-0000-0000-000000000001';
const SHA = 'a'.repeat(64);
const SELECTION = 'oldest-english-image-printing-per-oracle-creature-paper-before-digital-plus-named-avatar';

function face(name: string): PrintedCardPresentation['faces'][number] {
  return {
    name,
    manaCost: '{1}{G}',
    typeLine: 'Creature — Probe',
    oracleText: null,
    power: '2',
    toughness: '2',
    loyalty: null,
    colors: ['G'],
  };
}

function presentation(
  position: number,
  name: string,
  faceNames: readonly string[] = [name],
  observedNames: readonly string[] = [name],
): PrintedCardPresentation {
  return {
    physicalId: `probe:${String(position)}`,
    position,
    name,
    oracleId: UUID,
    scryfallId: UUID,
    manaCost: '{1}{G}',
    manaValue: 2,
    typeLine: 'Creature — Probe',
    oracleText: null,
    power: '2',
    toughness: '2',
    loyalty: null,
    colors: ['G'],
    colorIdentity: ['G'],
    faces: faceNames.map(face),
    art: {
      status: 'available',
      source: 'scryfall',
      scryfallId: UUID,
      images: [{ face: null, uris: { art_crop: 'https://cards.example/probe.jpg' } }],
    },
    observedNames: [...observedNames],
    setCode: 'PRB',
    rarity: 'common',
  };
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const LETTERS = "abcdefghijklmnopqrstuvwxyzÀÉÎÕÜ ,'-/";

function randomName(next: () => number): string {
  const length = 1 + Math.floor(next() * 28);
  let name = '';
  for (let index = 0; index < length; index += 1) {
    name += LETTERS[Math.floor(next() * LETTERS.length)]!;
  }
  return name.trim() === '' ? `probe ${name.length}` : name;
}

describe('presentation shard key', () => {
  it('keeps the shard of a name fixed, because a staged file is found by it', () => {
    const shards = (name: string): readonly number[] =>
      [1, 2, 128, 4096].map((count) => presentationShardOf(name, count));
    expect(shards('Shard Probe')).toEqual([0, 0, 84, 2900]);
    expect(shards('Shard Probe, the Second')).toEqual([0, 0, 72, 72]);
    expect(shards('Ünïcode Probe')).toEqual([0, 1, 21, 1813]);
    expect(shards('Left Half // Right Half')).toEqual([0, 0, 100, 3044]);
  });

  it('lands every name inside the shard list, whatever its case and surrounding space', () => {
    const next = seeded(20261010);
    for (let round = 0; round < 2000; round += 1) {
      const name = randomName(next);
      const shardCount = 1 + Math.floor(next() * 300);
      const shard = presentationShardOf(name, shardCount);
      expect(Number.isInteger(shard)).toBe(true);
      expect(shard).toBeGreaterThanOrEqual(0);
      expect(shard).toBeLessThan(shardCount);
      expect(presentationShardOf(`  ${name.toUpperCase()}\t`, shardCount)).toBe(shard);
      expect(presentationShardOf(name.toLowerCase(), shardCount)).toBe(shard);
    }
  });

  it('spreads names over the shards instead of piling them into a few', () => {
    const next = seeded(7);
    const shardCount = 64;
    const filled = new Array<number>(shardCount).fill(0);
    for (let round = 0; round < 6400; round += 1) {
      filled[presentationShardOf(randomName(next), shardCount)]! += 1;
    }
    expect(Math.min(...filled)).toBeGreaterThan(50);
    expect(Math.max(...filled)).toBeLessThan(160);
  });

  it('refuses a shard count that is not a positive integer', () => {
    for (const shardCount of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => presentationShardOf('Shard Probe', shardCount)).toThrow(RangeError);
    }
  });
});

describe('presentation shard partition', () => {
  it('reads a card by its name, each face name and each observed name', () => {
    const card = presentation(
      1,
      'Left Half // Right Half',
      ['Left Half', 'Right Half'],
      ['Left Half', 'Left Half // Right Half'],
    );
    expect(presentationLookupNames(card)).toEqual(['Left Half // Right Half', 'Left Half', 'Right Half']);
    const shards = presentationShardsOf(card, 128);
    expect(shards).toEqual([...shards].sort((left, right) => left - right));
    expect(new Set(shards).size).toBe(shards.length);
    for (const name of presentationLookupNames(card)) {
      expect(shards).toContain(presentationShardOf(name, 128));
    }
  });

  it('puts every card in the shard of each name it is looked up by and nowhere else', () => {
    const next = seeded(4242);
    for (let round = 0; round < 40; round += 1) {
      const shardCount = 1 + Math.floor(next() * 40);
      const cards = Array.from({ length: 1 + Math.floor(next() * 60) }, (_unused, index) => {
        const name = randomName(next);
        const faces = next() < 0.3 ? [randomName(next), randomName(next)] : [name];
        const observed = next() < 0.3 ? [name, randomName(next)] : [name];
        return presentation(index + 1, name, faces, observed);
      });
      const shards = partitionPresentations(cards, shardCount);
      expect(shards).toHaveLength(shardCount);
      for (const card of cards) {
        const expected = new Set(
          presentationLookupNames(card).map((name) => presentationShardOf(name, shardCount)),
        );
        shards.forEach((held, shard) => {
          expect(held.filter((entry) => entry.physicalId === card.physicalId)).toHaveLength(
            expected.has(shard) ? 1 : 0,
          );
        });
      }
      expect(new Set(shards.flat().map((card) => card.physicalId)).size).toBe(cards.length);
    }
  });

  it('keeps the catalog order inside a shard', () => {
    const cards = Array.from({ length: 30 }, (_unused, index) =>
      presentation(index + 1, `Probe ${String(index + 1)}`),
    );
    for (const held of partitionPresentations(cards, 4)) {
      const positions = held.map((card) => card.position);
      expect(positions).toEqual([...positions].sort((left, right) => left - right));
    }
  });
});

describe('presentation shard files', () => {
  const index = {
    schemaVersion: 1,
    kind: 'printed-presentation-index',
    selection: SELECTION,
    shardKey: PRINTED_PRESENTATION_SHARD_KEY,
    cardCount: 1,
    shards: [
      { sha256: SHA, cardCount: 1 },
      { sha256: SHA, cardCount: 0 },
    ],
  };
  const shard = {
    schemaVersion: 1,
    kind: 'printed-presentation-shard',
    shard: 0,
    shardCount: 2,
    cards: [presentation(1, 'Shard Probe')],
  };

  it('accepts an index and a shard, including a shard no name lands in', () => {
    expect(parsePrintedPresentationIndex(index).shards).toHaveLength(2);
    expect(parsePrintedPresentationShard(shard).cards[0]?.name).toBe('Shard Probe');
    expect(parsePrintedPresentationShard({ ...shard, shard: 1, cards: [] }).cards).toEqual([]);
  });

  it('refuses an index keyed by a function this page does not compute', () => {
    expect(() => parsePrintedPresentationIndex({ ...index, shardKey: 'sha256-of-name' })).toThrow();
  });

  it('refuses an index with no shards, no cards, or a malformed digest', () => {
    expect(() => parsePrintedPresentationIndex({ ...index, shards: [] })).toThrow();
    expect(() => parsePrintedPresentationIndex({ ...index, cardCount: 0 })).toThrow();
    expect(() =>
      parsePrintedPresentationIndex({ ...index, shards: [{ sha256: 'abc', cardCount: 1 }] }),
    ).toThrow();
  });

  it('refuses a shard numbered outside its own count, and a card that is not a presentation', () => {
    expect(() => parsePrintedPresentationShard({ ...shard, shard: 2 })).toThrow(
      /shard must be below shardCount/,
    );
    expect(() => parsePrintedPresentationShard({ ...shard, cards: [{ name: 'Shard Probe' }] })).toThrow();
  });
});
