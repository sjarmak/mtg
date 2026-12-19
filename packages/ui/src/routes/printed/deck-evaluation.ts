/** Apply authored judgments without weakening the physical-copy deck contract. */
import {
  evaluatePrintedCard,
  evaluateStructuralPrintedCard,
  hasPrintedEvaluation,
  planLimitedPool,
  allocateLimitedMana,
} from '@mtg/draft-export';
import type { PrintedBoosterPayload } from '@mtg/draft-export';
import { suggestLimitedDeckWithReport, validateLimitedDeck } from '@mtg/limited';
import type { LimitedDeck } from '@mtg/limited';
import { evaluateRankedPrintedCard, type PrintedDraftRatings } from '../../lab/printed-draft-ratings';

type PrintedDeck = LimitedDeck<PrintedBoosterPayload>;
const supported = (deck: PrintedDeck): boolean =>
  deck.minimumDeckSize === 40 && deck.pool.every((c) => hasPrintedEvaluation(c.payload.printing));
const evaluate = (deck: PrintedDeck) =>
  deck.pool.map((c) => evaluatePrintedCard(c.payload.printing, c.physicalId));

export function suggestPrintedDeck(
  deck: PrintedDeck,
  ratings?: PrintedDraftRatings,
  refusedCardNames: readonly string[] = [],
): PrintedDeck {
  const eligible = {
    ...deck,
    pool: deck.pool.filter((copy) => !refusedCardNames.includes(copy.payload.printing.correctedName)),
  };
  const suggested = supported(eligible)
    ? suggestAuthoredPrintedDeck(eligible)
    : ratings !== undefined
      ? suggestRankedPrintedDeck(eligible, ratings)
      : suggestLimitedDeckWithReport(eligible, { policy: 'deck-conditioned/v1' }).deck;
  return { ...suggested, pool: deck.pool };
}

/** The staged Forge ranking's deck, even when authored judgments cover the pool. */
export function suggestRankedPrintedDeck(deck: PrintedDeck, ratings: PrintedDraftRatings): PrintedDeck {
  const plan = planLimitedPool(
    deck.pool.map((copy) => evaluateRankedPrintedCard(ratings, copy.payload.printing, copy.physicalId)),
  );
  const next = { ...deck, selectedPhysicalIds: plan.selectedIds, basics: plan.basics };
  if (!validateLimitedDeck(next).legal)
    throw new Error('Ranked printed deck plan failed physical validation');
  return next;
}

/** The authored judgments' deck; a pool they do not cover is refused. */
export function suggestAuthoredPrintedDeck(deck: PrintedDeck): PrintedDeck {
  if (!supported(deck)) throw new Error('Authored printed evaluations do not cover this pool');
  const plan = planLimitedPool(evaluate(deck));
  const next = { ...deck, selectedPhysicalIds: plan.selectedIds, basics: plan.basics };
  if (!validateLimitedDeck(next).legal) throw new Error('Printed deck plan failed physical validation');
  return next;
}

export function printedDeckCalibrationNote(deck: PrintedDeck, ratings?: PrintedDraftRatings): string {
  if (supported(deck)) return 'Deck suggestions use authored set evaluations.';
  if (ratings !== undefined) return 'Deck suggestions use staged Forge set rankings.';
  return 'Deck suggestions are not format-calibrated.';
}

export function suggestPrintedBasics(deck: PrintedDeck, ratings?: PrintedDraftRatings): PrintedDeck {
  const evaluated = supported(deck)
    ? evaluate(deck)
    : ratings !== undefined
      ? deck.pool.map((c) => evaluateRankedPrintedCard(ratings, c.payload.printing, c.physicalId))
      : deck.pool.map((c) => evaluateStructuralPrintedCard(c.payload.printing, c.physicalId));
  const selected = evaluated.filter((c) => deck.selectedPhysicalIds.includes(c.id));
  const lands = selected.filter((c) => c.type === 'nonbasic-land');
  const spells = selected.filter((c) => c.type !== 'nonbasic-land');
  const total = Math.max(deck.suggestedBasicLands, deck.minimumDeckSize - spells.length) - lands.length;
  return { ...deck, basics: allocateLimitedMana(spells, lands, Math.max(0, total)) };
}
