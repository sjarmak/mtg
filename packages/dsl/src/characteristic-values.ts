/** Typed characteristic-defining power/toughness expressions (CR 604.3). */
import { z } from 'zod';
import { CountCharacteristicsSchema, FilteredCountSchema } from './amount';
import { ColorSchema, SUBTYPE_PATTERN } from './vocabulary';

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
    multiplier: z.literal(2).optional(),
    powerOffset: z.int().min(0).max(5).optional(),
    toughnessOffset: z.int().min(0).max(5).optional(),
    printedStarPlus: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('splitCountedStats'),
    power: FilteredCountSchema,
    toughness: FilteredCountSchema,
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
  z.strictObject({
    kind: z.literal('domain'),
    axes: z.enum(['power', 'toughness', 'both']),
    multiplier: z.literal(2).optional(),
  }),
  z.strictObject({
    kind: z.literal('devotion'),
    axes: z.enum(['power', 'toughness', 'both']),
    color: ColorSchema,
    zone: z.enum(['battlefield', 'graveyard']).optional(),
    printedAbilityWord: z.literal('Chroma').optional(),
  }),
  z.strictObject({
    kind: z.literal('distinctLandNames'),
    axes: z.enum(['power', 'toughness', 'both']),
    printedAbilityWord: z.literal('Strange new worlds').optional(),
  }),
  z.strictObject({
    kind: z.literal('colorsAmongControlled'),
    axes: z.enum(['power', 'toughness', 'both']),
    printedAbilityWord: z.literal('Vivid').optional(),
  }),
  z.strictObject({
    kind: z.literal('greatestManaValueControlled'),
    axes: z.enum(['power', 'toughness', 'both']),
    filter: CountCharacteristicsSchema,
    printedAbilityWord: z.literal('Top of the Food Chain').optional(),
  }),
  z.strictObject({ kind: z.literal('totalManaValueOfOtherControlledCreatures') }),
  z.strictObject({
    kind: z.literal('graveyardCardTypes'),
    axes: z.enum(['power', 'toughness', 'both']),
    whose: z.enum(['you', 'opponent', 'each']),
    powerOffset: z.int().min(0).max(5).optional(),
    toughnessOffset: z.int().min(0).max(5).optional(),
    printedStarPlus: z.literal(true).optional(),
  }),
  z.strictObject({ kind: z.literal('maxOpponentHandSize') }),
  z.strictObject({
    kind: z.literal('cardsDrawnThisTurn'),
    axes: z.enum(['power', 'toughness', 'both']),
  }),
  z.strictObject({
    kind: z.literal('controlledPlusOneCounters'),
    axes: z.enum(['power', 'toughness', 'both']),
  }),
  z.strictObject({
    kind: z.literal('playerSpeed'),
    axes: z.enum(['power', 'toughness', 'both']),
  }),
  z.strictObject({ kind: z.literal('linkedExileTotalStats') }),
  z.strictObject({ kind: z.literal('halfHighestOpponentLifeRoundedUp') }),
  z.strictObject({ kind: z.literal('twiceCreaturesYouControl') }),
  z.strictObject({
    kind: z.literal('controlledSubtypePlusGraveyardSubtype'),
    subtype: z.string().regex(SUBTYPE_PATTERN),
  }),
]);

export type CharacteristicPowerToughness = z.infer<typeof CharacteristicPowerToughnessSchema>;

/** Which P/T axes a CDA defines as variable (`*`). */
export function characteristicPowerToughnessAxes(definition: CharacteristicPowerToughness): {
  readonly powerStar: boolean;
  readonly toughnessStar: boolean;
} {
  if ('axes' in definition) {
    return {
      powerStar: definition.axes !== 'toughness',
      toughnessStar: definition.axes !== 'power',
    };
  }
  return { powerStar: true, toughnessStar: true };
}
