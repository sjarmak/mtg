/**
 * Offline compiled historical Standard & Modern tournament deck bundle contract.
 *
 * Keeps compiled, complete, and playable decks strictly separate from partial or
 * archive-only cohorts: no missing card is ever substituted or silently dropped,
 * and only decks with `completeFull === true` carry executable `cardIds`.
 */
import { CardSchema, ColorSchema, type Card } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { z } from 'zod';

export const COMPILED_HISTORICAL_DECKS_FILE = 'compiled-historical-decks.json';
export const HISTORICAL_SOURCE_PREFIX = 'historical:';

export const HistoricalFormatKindSchema = z.enum(['standard', 'modern']);
export type HistoricalFormatKind = z.infer<typeof HistoricalFormatKindSchema>;

export const CompiledHistoricalCardSlotSchema = z.strictObject({
  name: z.string().min(1),
  count: z.number().int().positive(),
});
export type CompiledHistoricalCardSlot = Readonly<z.infer<typeof CompiledHistoricalCardSlotSchema>>;

export const CompiledHistoricalMissingCardSchema = z.strictObject({
  name: z.string().min(1),
  count: z.number().int().positive(),
  zone: z.enum(['mainboard', 'sideboard']),
  reason: z.enum(['uncompiled', 'absent-from-catalog']),
  blockers: z.array(z.string().min(1)).readonly(),
});
export type CompiledHistoricalMissingCard = Readonly<z.infer<typeof CompiledHistoricalMissingCardSchema>>;

export const CompiledHistoricalTopMissingSchema = z.strictObject({
  name: z.string().min(1),
  decksBlocked: z.number().int().positive(),
  totalCopies: z.number().int().positive(),
  reason: z.enum(['uncompiled', 'absent-from-catalog']),
  blockers: z.array(z.string().min(1)).readonly(),
});
export type CompiledHistoricalTopMissing = Readonly<z.infer<typeof CompiledHistoricalTopMissingSchema>>;

export const CompiledHistoricalDeckSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    archetype: z.string().min(1),
    player: z.string().min(1),
    placement: z.string().min(1),
    eventId: z.string().min(1),
    eventDate: z.string().min(1),
    sourceUrl: z.string().min(1),
    colors: z.array(ColorSchema).readonly(),
    mainboard: z.array(CompiledHistoricalCardSlotSchema).min(1).readonly(),
    sideboard: z.array(CompiledHistoricalCardSlotSchema).readonly(),
    compiledMain: z.number().int().nonnegative(),
    totalMain: z.number().int().positive(),
    compiledSideboard: z.number().int().nonnegative(),
    totalSideboard: z.number().int().nonnegative(),
    completeMain: z.boolean(),
    completeFull: z.boolean(),
    missingCards: z.array(CompiledHistoricalMissingCardSchema).readonly(),
    cardIds: z.array(z.string().min(1)).readonly(),
    sideboardCardIds: z.array(z.string().min(1)).readonly(),
  })
  .superRefine((deck, ctx) => {
    if (deck.completeFull) {
      if (deck.cardIds.length !== deck.totalMain) {
        ctx.addIssue({
          code: 'custom',
          message: `Complete deck ${deck.id} must supply ${String(deck.totalMain)} mainboard cardIds`,
        });
      }
      if (deck.sideboardCardIds.length !== deck.totalSideboard) {
        ctx.addIssue({
          code: 'custom',
          message: `Complete deck ${deck.id} must supply ${String(deck.totalSideboard)} sideboard cardIds`,
        });
      }
      if (deck.missingCards.length !== 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Complete deck ${deck.id} cannot report missingCards`,
        });
      }
    } else if (deck.cardIds.length !== 0 || deck.sideboardCardIds.length !== 0) {
      ctx.addIssue({
        code: 'custom',
        message: `Incomplete deck ${deck.id} must not expose launchable cardIds`,
      });
    }
  });
export type CompiledHistoricalDeck = Readonly<z.infer<typeof CompiledHistoricalDeckSchema>>;

export const CompiledHistoricalCohortSchema = z.strictObject({
  id: z.string().min(1),
  format: HistoricalFormatKindSchema,
  name: z.string().min(1),
  eraLabel: z.string().min(1),
  sets: z.array(z.string().min(1)).min(1).readonly(),
  banlistNotes: z.string().min(1),
  sourceUrl: z.string().min(1),
  eventDate: z.string().min(1),
  totalDecks: z.number().int().positive(),
  completeMainDecks: z.number().int().nonnegative(),
  completeFullDecks: z.number().int().nonnegative(),
  topMissingCards: z.array(CompiledHistoricalTopMissingSchema).readonly(),
  decks: z.array(CompiledHistoricalDeckSchema).min(1).readonly(),
});
export type CompiledHistoricalCohort = Readonly<z.infer<typeof CompiledHistoricalCohortSchema>>;

export const CompiledHistoricalDecksSchema = z.strictObject({
  version: z.literal(1),
  contentCode: z.string().regex(/^historical-decks-[a-f0-9]{64}$/),
  cohorts: z.array(CompiledHistoricalCohortSchema).min(1).readonly(),
  cards: z.array(CardSchema).readonly(),
  art: z.record(z.string(), z.string().min(1)).optional(),
  backArt: z.record(z.string(), z.string().min(1)).optional(),
});
export type CompiledHistoricalDecks = Readonly<z.infer<typeof CompiledHistoricalDecksSchema>>;

export function isHistoricalDeckPlayable(deck: CompiledHistoricalDeck): boolean {
  return deck.completeFull && deck.cardIds.length === deck.totalMain && deck.missingCards.length === 0;
}

export function isHistoricalCohortPlayable(cohort: CompiledHistoricalCohort): boolean {
  return cohort.decks.filter(isHistoricalDeckPlayable).length >= 2;
}

export function historicalCohortById(
  bundle: CompiledHistoricalDecks | null | undefined,
  cohortId: string,
): CompiledHistoricalCohort | undefined {
  return bundle?.cohorts.find((cohort) => cohort.id === cohortId);
}

export function historicalDeckById(
  bundle: CompiledHistoricalDecks | null | undefined,
  deckId: string,
): { readonly cohort: CompiledHistoricalCohort; readonly deck: CompiledHistoricalDeck } | undefined {
  if (bundle === null || bundle === undefined) return undefined;
  for (const cohort of bundle.cohorts) {
    const deck = cohort.decks.find((candidate) => candidate.id === deckId);
    if (deck !== undefined) return { cohort, deck };
  }
  return undefined;
}

export function historicalDeckDisplayName(deck: CompiledHistoricalDeck): string {
  return `${deck.player} — ${deck.archetype} (#${deck.placement})`;
}

/**
 * Resolves a complete historical deck from an offline bundle into a playable `DeckList`
 * without ever substituting missing cards.
 */
export function resolveHistoricalDeckList(
  bundle: CompiledHistoricalDecks,
  deckId: string,
): {
  readonly cohort: CompiledHistoricalCohort;
  readonly deck: CompiledHistoricalDeck;
  readonly list: DeckList;
} {
  const found = historicalDeckById(bundle, deckId);
  if (found === undefined) {
    throw new Error(`Unknown historical tournament deck "${deckId}".`);
  }
  if (!isHistoricalDeckPlayable(found.deck)) {
    throw new Error(
      `Historical tournament deck "${found.deck.name}" is incomplete (${String(found.deck.compiledMain)}/${String(found.deck.totalMain)} main, ${String(found.deck.compiledSideboard)}/${String(found.deck.totalSideboard)} sideboard) and cannot be launched.`,
    );
  }
  const byId = new Map<string, Card>(bundle.cards.map((card) => [card.id, card]));
  const cards = found.deck.cardIds.map((cardId) => {
    const card = byId.get(cardId);
    if (card === undefined) {
      throw new Error(
        `Historical tournament bundle is missing compiled card "${cardId}" for ${found.deck.id}.`,
      );
    }
    return card;
  });
  return {
    cohort: found.cohort,
    deck: found.deck,
    list: {
      name: historicalDeckDisplayName(found.deck),
      cards,
    },
  };
}
