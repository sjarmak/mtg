import { z } from 'zod';
import { PrintedCardPresentationSchema, PrintedPresentationSelectionSchema } from './presentation-catalog';
import type { PrintedCardPresentation } from './presentation-catalog';

export const PRINTED_PRESENTATION_SHARD_KEY = 'fnv1a32-xor-folded-of-trimmed-lowercased-name';

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const PrintedPresentationIndexSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('printed-presentation-index'),
  selection: PrintedPresentationSelectionSchema,
  shardKey: z.literal(PRINTED_PRESENTATION_SHARD_KEY),
  cardCount: z.number().int().positive(),
  shards: z.array(z.strictObject({ sha256: Sha256, cardCount: z.number().int().nonnegative() })).min(1),
});

export const PrintedPresentationShardSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    kind: z.literal('printed-presentation-shard'),
    shard: z.number().int().nonnegative(),
    shardCount: z.number().int().positive(),
    cards: z.array(PrintedCardPresentationSchema),
  })
  .refine((value) => value.shard < value.shardCount, 'shard must be below shardCount');

export type PrintedPresentationIndex = z.infer<typeof PrintedPresentationIndexSchema>;
export type PrintedPresentationShard = z.infer<typeof PrintedPresentationShardSchema>;

type NamedPresentation = Pick<PrintedCardPresentation, 'name' | 'faces' | 'observedNames'>;

export function presentationShardOf(name: string, shardCount: number): number {
  if (!Number.isInteger(shardCount) || shardCount <= 0) {
    throw new RangeError(`A presentation shard count must be a positive integer, got ${String(shardCount)}`);
  }
  const key = name.trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  return (hash >>> 0) % shardCount;
}

export function presentationLookupNames(card: NamedPresentation): readonly string[] {
  return [...new Set([card.name, ...card.faces.map((face) => face.name), ...card.observedNames])];
}

export function presentationShardsOf(card: NamedPresentation, shardCount: number): readonly number[] {
  return [
    ...new Set(presentationLookupNames(card).map((name) => presentationShardOf(name, shardCount))),
  ].sort((left, right) => left - right);
}

export function partitionPresentations(
  cards: readonly PrintedCardPresentation[],
  shardCount: number,
): readonly (readonly PrintedCardPresentation[])[] {
  const shards: PrintedCardPresentation[][] = Array.from({ length: shardCount }, () => []);
  for (const card of cards) {
    for (const shard of presentationShardsOf(card, shardCount)) shards[shard]!.push(card);
  }
  return shards;
}

export function parsePrintedPresentationIndex(input: unknown): PrintedPresentationIndex {
  return PrintedPresentationIndexSchema.parse(input);
}

export function parsePrintedPresentationShard(input: unknown): PrintedPresentationShard {
  return PrintedPresentationShardSchema.parse(input);
}
