/**
 * The after-draft review (`../routes/draft/DraftReview.ts`) and the pick
 * clock's countdown (`../routes/draft/pick-clock.ts`).
 *
 * The review is a list that scrolls inside the screen, so the head strip and
 * the way back stay put while 45 picks go by under them. Every line wraps
 * rather than truncates: a card's name is the thing being reviewed, and a
 * 390px column cut to an ellipsis would hide exactly that.
 */
export const DRAFT_REVIEW_CSS = `
.mtg-review__title { margin: 0; font-size: var(--mtg-text-base); }
.mtg-review__list {
  flex: 1 1 auto; min-block-size: 0;
  overflow: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: var(--mtg-space-1);
}
.mtg-review__pick {
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-raised);
}
.mtg-review__summary {
  display: flex; flex-wrap: wrap; align-items: baseline;
  gap: var(--mtg-space-1) var(--mtg-space-3);
  padding: var(--mtg-space-2);
  cursor: pointer;
  min-block-size: 44px; box-sizing: border-box;
}
.mtg-review__where { font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted); min-inline-size: 8.5em; }
.mtg-review__taken { font-weight: 600; overflow-wrap: anywhere; }
.mtg-review__rating { font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted); }
.mtg-review__passed { font-size: var(--mtg-text-sm); color: var(--mtg-ink-faint); }
.mtg-review__others {
  list-style: none; margin: 0;
  padding: 0 var(--mtg-space-2) var(--mtg-space-2) var(--mtg-space-4);
  display: flex; flex-direction: column; gap: var(--mtg-space-1);
}
.mtg-review__card { display: flex; flex-wrap: wrap; gap: 0 var(--mtg-space-3); }
.mtg-review__name { overflow-wrap: anywhere; }
.mtg-review__empty {
  margin: 0; padding: 0 var(--mtg-space-2) var(--mtg-space-2) var(--mtg-space-4);
  font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted);
}
.mtg-review__entry { margin: 0; }
.mtg-draft__clock { font-variant-numeric: tabular-nums; }
.mtg-draft__clock[data-warning='true'] { color: var(--mtg-negative); font-weight: 600; }
`;
