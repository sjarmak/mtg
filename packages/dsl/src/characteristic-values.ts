/** Typed characteristic-defining power/toughness expressions (CR 604.3). */
import { z } from 'zod';
import { FilteredCountSchema } from './amount';

export const TokenCharacteristicPowerToughnessSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('creaturesYouControl') }),
  z.strictObject({ kind: z.literal('controllerLifeTotal') }),
  z.strictObject({ kind: z.literal('controlledSubtype'), subtype: z.string().min(1) }),
]);

export const CharacteristicPowerToughnessSchema = z.discriminatedUnion('kind', [
  ...TokenCharacteristicPowerToughnessSchema.options,
  z.strictObject({
    kind: z.literal('countedStats'),
    axes: z.enum(['power', 'toughness', 'both']),
    count: FilteredCountSchema,
  }),
  z.strictObject({
    kind: z.literal('summedCountedStats'),
    axes: z.enum(['both']),
    counts: z.tuple([FilteredCountSchema, FilteredCountSchema]),
  }),
  z.strictObject({
    kind: z.literal('sumOfCountedStats'),
    axes: z.enum(['power', 'toughness', 'both']),
    counts: z.array(FilteredCountSchema).min(2).max(4),
  }),
  z.strictObject({ kind: z.literal('linkedExileTotalStats') }),
  z.strictObject({ kind: z.literal('halfHighestOpponentLifeRoundedUp') }),
  z.strictObject({ kind: z.literal('twiceCreaturesYouControl') }),
]);

export type CharacteristicPowerToughness = z.infer<typeof CharacteristicPowerToughnessSchema>;
