/**
 * Pack Wars (Mini-Master) backend-neutral deck construction.
 *
 * One 15-card booster plus three of each basic land (15 basics) forms a
 * ready-to-play 30-card Limited deck with no deckbuilding step. Stays strictly
 * below both card representations, matching `./physical-deck.ts`.
 */
import {
  CANONICAL_BASIC_NAMES,
  LimitedDeckError,
  prepareLimitedDeck,
  validateLimitedDeck,
} from './physical-deck';
import type {
  CanonicalBasicName,
  LimitedDeck,
  LimitedFactsResolver,
  PhysicalPoolCard,
} from './physical-deck';

export const PACK_WARS_BOOSTER_SIZE = 15;
export const PACK_WARS_BASICS_PER_COLOR = 3;
export const PACK_WARS_TOTAL_BASICS = PACK_WARS_BASICS_PER_COLOR * CANONICAL_BASIC_NAMES.length;
export const PACK_WARS_DECK_SIZE = PACK_WARS_BOOSTER_SIZE + PACK_WARS_TOTAL_BASICS;

export const PACK_WARS_BASICS: Readonly<Record<CanonicalBasicName, number>> = {
  Plains: PACK_WARS_BASICS_PER_COLOR,
  Island: PACK_WARS_BASICS_PER_COLOR,
  Swamp: PACK_WARS_BASICS_PER_COLOR,
  Mountain: PACK_WARS_BASICS_PER_COLOR,
  Forest: PACK_WARS_BASICS_PER_COLOR,
};

/**
 * Prepares a legal 30-card Pack Wars Limited deck from one 15-card booster
 * plus 3 of each basic land, with every booster card selected.
 */
export function preparePackWarsDeck<Payload>(
  boosterCards: readonly PhysicalPoolCard<Payload>[],
  factsFor: LimitedFactsResolver<Payload>,
): LimitedDeck<Payload> {
  if (boosterCards.length !== PACK_WARS_BOOSTER_SIZE) {
    throw new LimitedDeckError(
      'insufficient-pool',
      `Pack Wars requires exactly ${String(PACK_WARS_BOOSTER_SIZE)} booster cards, got ${String(boosterCards.length)}`,
    );
  }
  const base = prepareLimitedDeck(boosterCards, factsFor, {
    minimumDeckSize: PACK_WARS_DECK_SIZE,
    suggestedBasicLands: PACK_WARS_TOTAL_BASICS,
  });
  const deck: LimitedDeck<Payload> = {
    ...base,
    selectedPhysicalIds: base.pool.map((card) => card.physicalId),
    basics: { ...PACK_WARS_BASICS },
  };
  const report = validateLimitedDeck(deck);
  if (!report.legal) {
    throw new LimitedDeckError(
      'short-deck',
      `Pack Wars deck has ${String(report.cards)} cards; expected ${String(PACK_WARS_DECK_SIZE)}`,
    );
  }
  return deck;
}
