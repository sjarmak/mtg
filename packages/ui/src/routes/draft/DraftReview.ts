/**
 * The finished draft, read back: one row per pick, each opening to the rest of
 * the pack it came from.
 *
 * Read-only. It takes rows from `./review.ts` and a presentation for names, and
 * it has no `onPick`, no session and no route params of its own to write, so
 * nothing pressed here can change the draft it describes. `onClose` is the only
 * action, and it goes back to the builder.
 *
 * A row is a disclosure rather than a grid of faces, for the phone: 45 picks of
 * up to fifteen faces each is a page nobody scrolls, while a list of names with
 * their ratings fits a 390px column and still says what the choice was. The
 * summary line carries the pick and the card taken, so the closed list is
 * already the whole draft in order.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import type { DraftCardPresentation } from './DraftPack';
import { ratingText } from './DraftPack';
import type { ReviewCard, ReviewRow } from './review';

export const DRAFT_REVIEW_TITLE = 'Draft review';
export const REVIEW_PICKS_LABEL = 'Review picks';
export const BACK_TO_BUILD_LABEL = 'Back to deckbuilding';

/** The pick's place in the draft, said the way the pack strip says it. */
export function pickLabel(row: { readonly round: number; readonly pickNumber: number }): string {
  return `Pack ${String(row.round)} · Pick ${String(row.pickNumber)}`;
}

/** A count, stated as a fact about the ratings and nothing more (`./review.ts`). */
export function passedHigherText(count: number): string | null {
  if (count === 0) return null;
  return `${String(count)} rated higher passed`;
}

function ratingNote<CardType>(card: ReviewCard<CardType>, rated: boolean): string | null {
  return rated ? ratingText(card.rating) : null;
}

function cardLine<CardType>(
  card: ReviewCard<CardType>,
  presentation: DraftCardPresentation<CardType>,
  rated: boolean,
): ReactElement {
  const note = ratingNote(card, rated);
  return createElement(
    'li',
    { key: `${String(card.index)}/${presentation.keyOf(card.card)}`, className: 'mtg-review__card' },
    createElement('span', { className: 'mtg-review__name' }, presentation.nameOf(card.card)),
    note === null ? null : createElement('span', { className: 'mtg-review__rating' }, note),
  );
}

function reviewRow<CardType>(
  row: ReviewRow<CardType>,
  presentation: DraftCardPresentation<CardType>,
  rated: boolean,
): ReactElement {
  const passed = rated ? passedHigherText(row.passedHigher) : null;
  const takenNote = ratingNote(row.taken, rated);
  return createElement(
    'details',
    { key: `${String(row.round)}/${String(row.pickNumber)}`, className: 'mtg-review__pick' },
    createElement(
      'summary',
      { className: 'mtg-review__summary' },
      createElement('span', { className: 'mtg-review__where' }, pickLabel(row)),
      createElement('span', { className: 'mtg-review__taken' }, presentation.nameOf(row.taken.card)),
      takenNote === null ? null : createElement('span', { className: 'mtg-review__rating' }, takenNote),
      passed === null ? null : createElement('span', { className: 'mtg-review__passed' }, passed),
    ),
    row.others.length === 0
      ? createElement('p', { className: 'mtg-review__empty' }, 'The last card in the pack.')
      : createElement(
          'ul',
          { className: 'mtg-review__others', 'aria-label': `Also in ${pickLabel(row)}` },
          ...row.others.map((card) => cardLine(card, presentation, rated)),
        ),
  );
}

export interface DraftReviewProps<CardType> {
  readonly rows: readonly ReviewRow<CardType>[];
  readonly presentation: DraftCardPresentation<CardType>;
  readonly onClose: () => void;
}

export function DraftReview<CardType>(props: DraftReviewProps<CardType>): ReactElement {
  // Rated means the format states a source at all. Without one the cards are
  // listed with no numbers, and the head says so once rather than every row.
  const rated = props.presentation.ratingOf !== undefined;
  return createElement(
    'div',
    { className: 'mtg-screen' },
    createElement(
      'div',
      { className: 'mtg-strip' },
      createElement('h1', { className: 'mtg-strip__title mtg-review__title' }, DRAFT_REVIEW_TITLE),
      createElement('span', { className: 'mtg-strip__note' }, `${String(props.rows.length)} picks`),
      rated ? null : createElement('span', { className: 'mtg-strip__note' }, 'No ranking for this set.'),
      createElement('span', { className: 'mtg-strip__spacer' }),
      createElement(
        'button',
        { type: 'button', className: 'mtg-btn', onClick: props.onClose },
        BACK_TO_BUILD_LABEL,
      ),
    ),
    createElement(
      'section',
      { className: 'mtg-review__list', 'aria-label': 'Picks in order' },
      ...props.rows.map((row) => reviewRow(row, props.presentation, rated)),
    ),
  );
}
