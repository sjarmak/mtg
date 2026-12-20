import { READING_FACE_WIDTH_REM } from '@mtg/card-geometry';
import { TABLE } from './geometry';
import { TOUCH_TARGET_PX } from '../touch';
import { cssNumber } from '@mtg/render-spec';

/**
 * The space-economy pair shared by phone and desktop: the hand's fold
 * (`../../routes/play/hand-collapse.ts`) and a card's full view
 * (`../../routes/play/full-view.ts`).
 *
 * The fold keeps a strip of the hand's own height, so the table still shows
 * where the hand went. The toggle sits in the side rail's head
 * (`../../routes/play/PlaySurface.ts`) rather than on the table: pinned to the
 * near side's corner it covered a full held row's last card and a command card
 * beside the hand (page-overlap, board-4 at 1440x900), and a gutter reserved
 * for it in the row took width from the row that sizes a held card (hand 113.7
 * against board 124 at 1440x900, under battlefield-geometry's 0.98 floor). A
 * shut rail keeps only its caret.
 *
 * The full view's scrim takes the press that closes it, so a click away from
 * the card dismisses the view without also acting on the board beneath it.
 * The card is the largest whole face the viewport holds, capped at a reading
 * size, and never cropped: its width follows the shorter axis.
 */
export const FULLVIEW_CSS = `
.mtg-hand-toggle {
  min-height: 0; padding: 0 var(--mtg-space-1);
  font-size: var(--mtg-text-xs); line-height: 1.6; white-space: nowrap;
}
${TABLE} .mtg-board[data-rail='shut'] .mtg-hand-toggle > :last-child { display: none; }
/* A shut rail's two heads share a row where the rail is a strip, as on a phone
   in portrait, so the Hand head does not add a second row to a rail that is
   meant to cost one; where the shut rail is a narrow column they wrap. */
${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail:has(> .mtg-rail__head[data-head='hand']) {
  flex-flow: row wrap; align-content: flex-start; align-items: stretch;
}
${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head:not([data-head]) { flex: 1 1 auto; }
@media (pointer: coarse) {
  ${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail:has(> .mtg-rail__head[data-head='hand']) {
    padding-inline: 0;
  }
  ${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    padding-inline: 0;
  }
  ${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head > button {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px; min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}
.mtg-play[data-hand='shut'] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
  flex: none; min-height: 1.75rem; height: 1.75rem; padding-block: 0;
}
.mtg-play[data-hand='shut'] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body,
.mtg-play[data-hand='shut'] .mtg-board__side[data-seat='you'] > .mtg-split { display: none; }
.mtg-play .mtg-slot > .mtg-card[data-interactive='false'] { cursor: pointer; }
.mtg-fullview {
  position: fixed; inset: 0; z-index: 60;
  display: grid; place-items: center;
  background: color-mix(in oklab, var(--mtg-ink) 35%, transparent);
}
.mtg-fullview[aria-modal='true'] { background: var(--mtg-surface-rail); }
.mtg-fullview__card {
  --fullview-w: min(${cssNumber(READING_FACE_WIDTH_REM)}rem, 92vw, calc(88dvh * 63 / 88));
  inline-size: var(--fullview-w);
}
.mtg-fullview__card > .mtg-card { --card-w: var(--fullview-w); inline-size: 100%; }
.mtg-fullview__card .mtg-card__name { white-space: normal; }
@media (min-height: 450px) {
  .mtg-fullview__card .mtg-card__name { line-height: 1.28; }
}
.mtg-fullview__card:has(> .mtg-faceflip),
.mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)) {
  --fullview-w: min(${cssNumber(READING_FACE_WIDTH_REM)}rem, 92vw, calc((94dvh - 52px) * 63 / 88));
  display: grid; justify-items: center; gap: var(--mtg-space-1);
}
.mtg-fullview__card > .mtg-faceflip,
.mtg-fullview__card > .mtg-btn:not(.mtg-fullview__close) { min-block-size: 40px; max-inline-size: 100%; }
@media (pointer: coarse) {
  .mtg-fullview__card > .mtg-faceflip,
  .mtg-fullview__card > .mtg-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
    padding-inline: var(--mtg-space-3);
  }
}
`;
