import { BASIC_LAND_TYPES, basicLand, CardSchema, cardManaValue } from '@mtg/dsl';
import { z } from 'zod';

export const CURATED_MOMIR_STEM = 'curated-momir';
export const CURATED_MOMIR_NAME = 'Curated Momir';
export const CURATED_MOMIR_FILE = 'curated-momir.json';

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const row = z.object({
  oracleId: z.string().uuid(),
  source: z.enum(['M11', 'M13', 'RTR', 'native-promotion']),
  sourceFingerprint: sha256,
  manaValue: z.number().int().nonnegative(),
  card: CardSchema,
});

export const CuratedMomirSchema = z
  .object({
    version: z.literal(1),
    contentCode: z.string().regex(/^momir-[a-f0-9]{64}$/),
    entries: z.array(row).min(1),
  })
  .refine(
    ({ entries }) =>
      entries.every(
        (entry, index) =>
          entry.card.kind === 'creature' &&
          cardManaValue(entry.card) === entry.manaValue &&
          (index === 0 || entries[index - 1]!.oracleId < entry.oracleId),
      ),
    'Expected covered creatures in unique Oracle ID order with exact mana values',
  );

export type CuratedMomir = z.infer<typeof CuratedMomirSchema>;

export const MOMIR_BASICS = BASIC_LAND_TYPES.map((type, index) => basicLand(type, 'MOM', index + 1));
export const MOMIR_DECK = MOMIR_BASICS.flatMap((card) => Array.from({ length: 12 }, () => card));
