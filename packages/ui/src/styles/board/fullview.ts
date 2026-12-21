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
  box-sizing: border-box;
  display: grid; place-items: safe center;
  background: color-mix(in oklab, var(--mtg-ink) 35%, transparent);
}
.mtg-fullview[aria-modal='true'] { background: var(--mtg-surface-rail); }
.mtg-fullview:has(.mtg-fullview__close) {
  padding-block: calc(max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) + ${String(TOUCH_TARGET_PX)}px + var(--mtg-space-2))
    max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px));
  padding-inline: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px)))
    max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  overflow-y: auto;
}
.mtg-fullview__close {
  position: absolute; z-index: 2;
  inset: max(var(--mtg-space-2), env(safe-area-inset-top, 0px))
    max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px))) auto auto;
  min-block-size: ${String(TOUCH_TARGET_PX)}px;
}
.mtg-fullview__card {
  --fullview-w: min(${cssNumber(READING_FACE_WIDTH_REM)}rem, 92vw, calc(88dvh * 63 / 88));
  inline-size: var(--fullview-w);
}
.mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card {
  --fullview-w: min(
    ${cssNumber(READING_FACE_WIDTH_REM)}rem,
    92vw,
    calc(
      (84dvh - ${String(TOUCH_TARGET_PX)}px - 2 * var(--mtg-space-2) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) * 63 / 88
    )
  );
}
.mtg-fullview__card > .mtg-card { --card-w: var(--fullview-w); inline-size: 100%; }
.mtg-fullview > .mtg-fullview__card > .mtg-card[data-size='full'] > .mtg-card__stats:has(> .mtg-card__pt),
.mtg-hand-scrub > .mtg-hand-scrub__card > .mtg-card[data-size='full'] > .mtg-card__stats:has(> .mtg-card__pt) {
  inset-block-end: max(4px, var(--pad));
}
.mtg-fullview__card .mtg-card__name { white-space: normal; }
@media (min-height: 450px) {
  .mtg-fullview__card .mtg-card__name { line-height: 1.28; }
}
.mtg-fullview__card:has(> .mtg-faceflip),
.mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)) {
  --fullview-w: min(${cssNumber(READING_FACE_WIDTH_REM)}rem, 92vw, calc((94dvh - 52px) * 63 / 88));
  display: grid; justify-items: center; gap: var(--mtg-space-1);
}
.mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-faceflip),
.mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)) {
  --fullview-w: min(
    ${cssNumber(READING_FACE_WIDTH_REM)}rem,
    92vw,
    calc(
      (88dvh - 52px - ${String(TOUCH_TARGET_PX)}px - 2 * var(--mtg-space-2) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) * 63 / 88
    )
  );
}
@media (max-height: 34rem) {
  .mtg-fullview:has(.mtg-fullview__close) {
    padding-block: max(var(--mtg-space-2), env(safe-area-inset-top, 0px))
      max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px));
  }
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card {
    --fullview-w: min(
      ${cssNumber(READING_FACE_WIDTH_REM)}rem,
      92vw,
      calc(
        (
          100dvh - max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) -
            max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px)) - 16px
        ) * 63 / 88
      )
    );
  }
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-faceflip),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-builder-touch__fullview-controls),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__rating),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__card-details) {
    --fullview-w: min(
      ${cssNumber(READING_FACE_WIDTH_REM)}rem,
      92vw,
      calc(
        (
          100dvh - max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) -
            max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px)) - 84px
        ) * 63 / 88
      )
    );
  }
}
@media (max-height: 34rem) and (min-width: 34rem) {
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-faceflip),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-builder-touch__fullview-controls),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__rating),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__card-details) {
    --fullview-w: min(
      ${cssNumber(READING_FACE_WIDTH_REM)}rem,
      58vw,
      calc(
        (
          100dvh - max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) -
            max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px)) - 16px
        ) * 63 / 88
      )
    );
    grid-template-columns: var(--fullview-w) minmax(10rem, 15rem);
    column-gap: var(--mtg-space-3);
    row-gap: var(--mtg-space-2);
    align-items: center;
    justify-items: stretch;
    inline-size: auto;
  }
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-faceflip) > .mtg-card,
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)) > .mtg-card,
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-builder-touch__fullview-controls) > .mtg-card,
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__rating) > .mtg-card,
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__card-details) > .mtg-card {
    grid-column: 1;
    grid-row: 1 / span 6;
    inline-size: var(--fullview-w);
  }
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-faceflip) > :not(.mtg-card, .mtg-fullview__close),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-btn:not(.mtg-fullview__close)) > :not(.mtg-card, .mtg-fullview__close),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-builder-touch__fullview-controls) > :not(.mtg-card, .mtg-fullview__close),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__rating) > :not(.mtg-card, .mtg-fullview__close),
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card:has(> .mtg-draft__card-details) > :not(.mtg-card, .mtg-fullview__close) {
    grid-column: 2;
    align-self: center;
  }
  .mtg-fullview:has(.mtg-fullview__close) > .mtg-fullview__card .mtg-draft__card-details {
    max-block-size: calc(
      100dvh - max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) -
        max(var(--mtg-space-2), env(safe-area-inset-bottom, 0px)) - 64px
    );
    overflow-y: auto;
  }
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
.mtg-hand-scrub {
  position: fixed;
  inset-inline: max(var(--mtg-space-2), env(safe-area-inset-left, 0px)) max(var(--mtg-space-2), env(safe-area-inset-right, 0px));
  inset-block-end: var(--hand-scrub-bottom, calc(env(safe-area-inset-bottom, 0px) + 9rem));
  z-index: 65;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.mtg-hand-scrub__card {
  --scrub-w: min(
    ${cssNumber(READING_FACE_WIDTH_REM)}rem,
    78vw,
    calc((var(--hand-scrub-space, 68dvh) - var(--mtg-space-2)) * 63 / 88),
    calc(
      (
        100dvh - env(safe-area-inset-top, 0px) -
          var(--hand-scrub-bottom, calc(env(safe-area-inset-bottom, 0px) + 9rem)) - 12px
      ) * 63 / 88
    )
  );
  inline-size: var(--scrub-w);
}
.mtg-hand-scrub__card > .mtg-card {
  --card-w: var(--scrub-w);
  inline-size: 100%;
  box-shadow: var(--mtg-shadow-table);
}
.mtg-hand-scrub__card .mtg-card__name { white-space: normal; }
.mtg-hand-scrub__card > .mtg-faceflip { display: none; }
.mtg-hand-lift-cue {
  position: fixed;
  inset-inline-start: 50%;
  transform: translateX(-50%);
  inset-block-end: var(--hand-lift-cue-bottom, calc(env(safe-area-inset-bottom, 0px) + 9rem));
  z-index: 85;
  max-inline-size: calc(100vw - 24px);
  padding: var(--mtg-space-1) var(--mtg-space-3);
  border-radius: var(--mtg-radius-md);
  border: 1px solid var(--mtg-line-strong);
  background: var(--mtg-surface-rail);
  color: var(--mtg-ink-muted);
  font-size: var(--mtg-text-sm);
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: var(--mtg-shadow-card);
  pointer-events: none;
}
.mtg-hand-lift-cue[data-ready='true'] {
  border-color: var(--mtg-ready);
  background: color-mix(in oklch, var(--mtg-ready) 22%, var(--mtg-surface-raised));
  color: var(--mtg-ink);
  box-shadow:
    0 0 0 2px color-mix(in oklch, var(--mtg-ready) 40%, transparent),
    var(--mtg-shadow-raised);
}
`;
