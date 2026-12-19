/**
 * Printed-characteristic filters for cards outside the battlefield.
 *
 * This shape lives below both effects and activation costs. Keeping it out of
 * `effects.ts` preserves the package's one-way schema graph: an effect may own
 * an activated ability through a token, while an activation cost may now own a
 * filter, so either high-level module owning the shared schema would close a
 * cycle. The leaf imports only vocabulary and is safe for both callers.
 */
import { z } from 'zod';
import { CardKindSchema, ColorSchema, GrantableKeywordSchema, SupertypeSchema } from './vocabulary';

/** Largest literal mana-value ceiling admitted by printed-card and target filters. */
export const MAX_FILTER_MANA_VALUE = 16;

export const MAX_FILTER_POWER = 16;

const CARD_FILTER_FIELDS = {
  cardTypes: z.array(CardKindSchema).min(1).optional(),
  excludeCardTypes: z.array(CardKindSchema).min(1).optional(),
  subtypes: z.array(z.string().min(1)).min(1).optional(),
  supertypes: z.array(SupertypeSchema).min(1).optional(),
  excludeSupertypes: z.array(SupertypeSchema).min(1).optional(),
  colors: z.array(ColorSchema).min(1).optional(),
  colorless: z.literal(true).optional(),
  historic: z.literal(true).optional(),
  /** Matches a card printing an embalm or eternalize ability (CR 702.128 / 702.129). */
  hasEmbalmOrEternalize: z.literal(true).optional(),
  /** Matches a card printing any listed parameterless keyword. */
  keywords: z.array(GrantableKeywordSchema).min(1).optional(),
  names: z.array(z.string().min(1)).min(1).optional(),
  /** Matches CR 202.3's exact mana value. */
  manaValue: z.number().int().min(0).max(MAX_FILTER_MANA_VALUE).optional(),
  maxManaValue: z.number().int().min(0).max(MAX_FILTER_MANA_VALUE).optional(),
  minManaValue: z.number().int().min(1).max(MAX_FILTER_MANA_VALUE).optional(),
  maxPower: z.number().int().min(0).max(MAX_FILTER_POWER).optional(),
} as const;

/** One nonempty printed quality inside a whole-filter OR. */
export const CardFilterAlternativeSchema = z
  .strictObject(CARD_FILTER_FIELDS)
  .refine((filter) => filter.colorless === undefined || filter.colors === undefined, {
    message: 'a colorless card filter cannot require a color',
  })
  .refine((filter) => Object.values(filter).some((value) => value !== undefined), {
    message: 'a card-filter alternative must state a printed quality',
  })
  .refine(
    (filter) =>
      [filter.manaValue, filter.minManaValue, filter.maxManaValue].filter((bound) => bound !== undefined)
        .length <= 1,
    { message: 'a card-filter alternative states one mana-value bound' },
  );

/** A predicate over the characteristics printed on a card in a hidden zone. */
export const CardFilterSchema = z
  .strictObject({
    ...CARD_FILTER_FIELDS,
    /** Matches any one of these complete printed-quality predicates. */
    anyOf: z.array(CardFilterAlternativeSchema).min(2).optional(),
  })
  .refine((filter) => filter.colorless === undefined || filter.colors === undefined, {
    message: 'a colorless card filter cannot require a color',
  })
  .refine(
    (filter) =>
      filter.anyOf === undefined ||
      Object.entries(filter).every(([field, value]) => field === 'anyOf' || value === undefined),
    { message: 'a card-filter anyOf is the whole predicate and cannot carry sibling constraints' },
  )
  .refine(
    (filter) =>
      [filter.manaValue, filter.minManaValue, filter.maxManaValue].filter((bound) => bound !== undefined)
        .length <= 1,
    { message: 'a card filter states one mana-value bound' },
  );

export type CardFilter = z.infer<typeof CardFilterSchema>;
export type CardFilterAlternative = z.infer<typeof CardFilterAlternativeSchema>;
