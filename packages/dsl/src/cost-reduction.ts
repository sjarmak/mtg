/**
 * A permanent's printed cost-reduction rule (CR 601.2f, CR 118.9): while this
 * permanent is on the battlefield, spells of the named class cost less to
 * cast.
 *
 * ## Why this is a field on `Card`, not a `StaticModification`
 *
 * Every `StaticModification` becomes exactly one CR 613 `ContinuousEffect`
 * (`@mtg/kernel`'s `effectForModification`), and five files across four
 * packages narrow on `StaticModification['kind']` with an `assertNever`
 * default: `deckbuild/evaluate.ts`, `sim/evaluate.ts`,
 * `forge-export/ability-script.ts`, `dsl/validate/abilities.ts` and
 * `dsl/oracle.ts`. Cost modification is not a CR 613 layer — it changes what a
 * spell costs before the spell is ever an object the layer walk can see — so
 * folding it into that union would either corrupt `effectForModification`'s
 * one-modification-one-effect invariant or force a `case` into five files
 * whose real subject is a permanent's *characteristics*, not what a player
 * owes to cast something. A card-level field says the same thing a static
 * ability would, without asking either question.
 *
 * `@mtg/kernel`'s `cost.ts` is the seam that reads this field and turns it
 * into a registered, expiring effect the way `abilities.ts` does for
 * `StaticModification` — same registration/lookup shape, parallel array,
 * different bucket.
 */
import { z } from 'zod';
import { CardKindSchema, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema } from './vocabulary';

const ReductionAmountSchema = z.int().positive();

const MultipleCardKindsSchema = z
  .array(CardKindSchema)
  .min(2)
  .superRefine((kinds, context) => {
    const duplicate = kinds.find((kind, index) => kinds.indexOf(kind) !== index);
    if (duplicate !== undefined) {
      context.addIssue({
        code: 'custom',
        message: `cardTypes repeats ${duplicate}`,
      });
    }
  });

export const CostReductionSchema = z.union([
  z
    .strictObject({
      amount: ReductionAmountSchema,
      cardType: CardKindSchema.nullable(),
      withKeyword: KeywordSchema.optional(),
      colorless: z.literal(true).optional(),
      minManaValue: z.int().min(1).max(20).optional(),
      /** CR 700.6: reduce historic spells (artifacts, legendaries, and Sagas). */
      historic: z.literal(true).optional(),
      subtype: z.string().min(1).optional(),
      color: ColorSchema.optional(),
      subtypes: z.array(z.string().min(1)).min(2).optional(),
      colors: z.array(ColorSchema).min(2).optional(),
      printedSharedNoun: z.literal(true).optional(),
      whose: z.literal('each').optional(),
      reducesColored: z.array(ColorSchema).min(1).optional(),
      perSourceCounter: z.literal('plusOnePlusOne').optional(),
    })
    .superRefine((reduction, context) => {
      if (
        reduction.reducesColored !== undefined &&
        (reduction.subtype === undefined ||
          reduction.amount !== reduction.reducesColored.length ||
          new Set(reduction.reducesColored).size !== reduction.reducesColored.length)
      ) {
        context.addIssue({
          code: 'custom',
          message:
            'a colored-only reduction names one subtype, distinct colors, and an amount equal to their count',
        });
      }
      const filters = [reduction.subtype, reduction.color, reduction.subtypes, reduction.colors].filter(
        (filter) => filter !== undefined,
      ).length;
      const colorWithCreature =
        filters === 1 && reduction.color !== undefined && reduction.cardType === 'creature';
      const colorlessWithSubtype =
        filters === 1 &&
        reduction.subtype !== undefined &&
        reduction.colorless === true &&
        reduction.cardType === null;
      if (
        filters > 0 &&
        ((reduction.cardType !== null && !colorWithCreature) ||
          (reduction.colorless === true && !colorlessWithSubtype) ||
          reduction.historic === true ||
          reduction.withKeyword !== undefined ||
          filters > 1)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'a subtype or color spell reduction names that one filter and nothing else',
        });
      }
      if (
        reduction.historic === true &&
        (reduction.cardType !== null || reduction.colorless === true || reduction.withKeyword !== undefined)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'historic spell reduction names only historic and no type, colorless, or keyword filter',
        });
      }
      if (
        reduction.colorless === true &&
        ((reduction.amount !== 2 && reduction.minManaValue === undefined) ||
          reduction.cardType !== null ||
          reduction.withKeyword !== undefined)
      ) {
        context.addIssue({
          code: 'custom',
          message:
            'colorless spell reduction requires two generic mana (or a minManaValue bound) and no type or keyword filter',
        });
      }
    }),
  z.strictObject({
    amount: ReductionAmountSchema,
    /** A disjunction of two or more exact spell types. */
    cardTypes: MultipleCardKindsSchema,
    withKeyword: KeywordSchema.optional(),
    whose: z.literal('each').optional(),
  }),
  z.strictObject({
    amount: ReductionAmountSchema,
    /** CR 607.2a: spells you cast that share a card type with the card exiled with this permanent. */
    sharesCardTypeWithLinkedExile: z.literal(true),
  }),
]);

export type CostReduction = z.infer<typeof CostReductionSchema>;
export type CostReductionInput = z.input<typeof CostReductionSchema>;

const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' } as const;

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function listSpellTypes(cardTypes: readonly string[]): string {
  const [first, ...rest] = cardTypes;
  if (first === undefined) throw new Error('a cost reduction has no spell types');
  if (rest.length === 0) return capitalize(first);
  if (rest.length === 1) return `${capitalize(first)} and ${rest[0] ?? ''}`;
  return `${capitalize(first)}, ${rest.slice(0, -1).join(', ')}, and ${rest.at(-1) ?? ''}`;
}

/**
 * `Spells you cast cost {1} less to cast.` or, scoped to a card type,
 * `Creature spells you cast cost {2} less to cast.`
 */
export function describeCostReduction(reduction: CostReduction): string {
  if ('sharesCardTypeWithLinkedExile' in reduction) {
    return `Spells you cast that share a card type with the exiled card cost {${String(reduction.amount)}} less to cast.`;
  }
  const subject =
    'historic' in reduction && reduction.historic === true
      ? 'Historic spells'
      : 'colorless' in reduction && reduction.colorless === true
        ? reduction.subtype !== undefined
          ? `Colorless ${reduction.subtype} spells`
          : 'Colorless spells'
        : 'cardTypes' in reduction
          ? `${listSpellTypes(reduction.cardTypes)} spells`
          : reduction.subtypes !== undefined
            ? reduction.printedSharedNoun === true
              ? `${reduction.subtypes.join(' and ')} spells`
              : reduction.subtypes.map((subtype) => `${subtype} spells`).join(' and ')
            : reduction.colors !== undefined
              ? reduction.colors
                  .map(
                    (color, index) =>
                      `${index === 0 ? COLOR_NAMES[color] : COLOR_NAMES[color].toLowerCase()} spells`,
                  )
                  .join(' and ')
              : reduction.subtype !== undefined
                ? `${reduction.subtype} spells`
                : reduction.color !== undefined
                  ? reduction.cardType !== null
                    ? `${COLOR_NAMES[reduction.color]} ${reduction.cardType} spells`
                    : `${COLOR_NAMES[reduction.color]} spells`
                  : reduction.cardType === null
                    ? 'Spells'
                    : `${capitalize(reduction.cardType)} spells`;
  if ('reducesColored' in reduction && reduction.reducesColored !== undefined) {
    const symbols = reduction.reducesColored.map((color) => `{${color}}`).join('');
    return `${subject} you cast cost ${symbols} less to cast. This effect reduces only the amount of colored mana you pay. (For example, if you cast a ${reduction.subtype ?? ''} spell with mana cost {2}{${reduction.reducesColored.at(-1) ?? ''}}, it costs {2} to cast.)`;
  }
  const condition =
    reduction.withKeyword === undefined ? '' : ` with ${KEYWORD_PRINT_NAMES[reduction.withKeyword]}`;
  const mvBound =
    'minManaValue' in reduction && reduction.minManaValue !== undefined
      ? ` with mana value ${String(reduction.minManaValue)} or greater`
      : '';
  const perCounter =
    'perSourceCounter' in reduction && reduction.perSourceCounter === 'plusOnePlusOne'
      ? ' for each +1/+1 counter on this creature'
      : '';
  return `${subject}${condition} ${reduction.whose === 'each' ? '' : 'you cast '}${mvBound ? `${mvBound.trimStart()} ` : ''}cost {${reduction.amount}} less to cast${perCounter}.`;
}
