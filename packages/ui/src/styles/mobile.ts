/**
 * The played table on a phone, in both orientations.
 *
 * # Portrait
 *
 * The desktop table deliberately spends width on a prompt column and a history
 * rail. At 430px those fixed tracks leave 12px for both battlefield lanes, and
 * at 390px they leave none. A phone therefore spends the other axis: the same
 * three regions form one document column inside the shell's existing scroller.
 * Nothing is hidden or replaced, so the prompt, both seats, the stack, log and
 * zone browsers keep their existing keyboard and screen-reader paths.
 *
 * This sheet is joined after the ordinary touch floor. It is narrower than the
 * 810px tablet portrait contract and only refines controls whose full width is
 * available through a local horizontal scroller.
 *
 * # Landscape
 *
 * A landscape phone is the opposite shape and matched neither tier until
 * `mtg-l4w0`: 844 to 932 CSS px wide is past the block above, and 390 to 430
 * tall is half the height `./board/hand.ts`'s short table was fitted to. It fell
 * through to the laptop layout, and what a laptop layout does with a third of the
 * height is spend it on furniture. Measured at 844x390 with four permanents a
 * side, the shell bar and the step bar took 147px of 390 before a card was
 * drawn, both battlefield rows sat at `./board/fit.ts`'s 72px floor, and the
 * player's own hand was 10.6px past the bottom of a table that does not scroll.
 *
 * So the landscape tier is a *height* tier and it has nothing to say about
 * width: `./board/geometry.ts`'s `SHORT_VIEWPORT_QUERY` is the whole condition,
 * the three columns stay three columns, and the rail's own default answers the
 * width question one file over.
 */
import { CARD_TRIM_MM } from '../card/anatomy';
import { SPOKEN_NOT_DRAWN } from './base';
import { cssNumber } from '@mtg/render-spec';
import { FLYOUT_MAX_PERCENT } from './board/ask-flyout';
import { TRAY_BLOCK_CHROME_PX } from './board/attach';
import { BEAT_SEAM_CLEARANCE_REM } from './board/beat';
import { SHORT_COMMAND_FACE_MIN_REM } from './board/command';
import {
  PHONE_MAX_REM,
  PLAY,
  playedPlace,
  playedSlot,
  SHORT_VIEWPORT_MAX_HEIGHT_REM,
  SHORT_VIEWPORT_QUERY,
  TABLE,
} from './board/geometry';
import { SHORT_TABLE_SPELLS_MIN_REM } from './board/fit';
import { BOARD_FACE_MAX_SHARE, COMBAT_HAND_FACE_MAX_REM, CROWDED_HAND_FACE_MAX_REM } from './board/hand';
import { SHORT_TABLE_LAND_TILE_REM } from './board/lands';
import { TRANSPORT_CLASS } from './replay';
import { RAIL_WIDTH_VAR, SHORT_TABLE_ASK_SHUT_REM, SHORT_TABLE_RAIL_SHUT_PX } from './board/rail';
import { TAPPED_FACE_INSET } from './board/slot';
import { ZOOM_FACE_WIDTH_REM } from './card';
import { SCREEN_QUERY } from './panel';
import { TOUCH_TARGET_PX, WCAG_TARGET_PX } from './touch';

export { PHONE_MAX_REM };

/**
 * The most of a seat's well the mana base may take, side by side, as a percent.
 *
 * `mtg-aqxi.6`. The band is `flex: 0 1 auto`, so at every ordinary board size it
 * asks for exactly the width its tiles need and this number decides nothing:
 * measured at 844x390 with six lands a side, two of them tapped, it asks for
 * 373px of a 724px well, and the three creatures beside it take the other 347.
 *
 * The cap is what happens past that. A seat with a dozen lands out keeps asking,
 * and because the row beside it is the child carrying `flex-shrink`, the
 * permanents you are deciding with are what would pay for the mana base. Over
 * the cap the band scrolls inside itself instead, which is what it already did
 * on the height axis.
 *
 * Not half. Half reads fairest and is the number that bites first: this very
 * position, six lands and three creatures, is over it by 11px, so the cap would
 * have fired on a board nobody would call crowded — and fired by clipping the
 * sixth land, because a `max-width` that cuts a flex line does not hand it a
 * scrollbar. The row's own share is defended by its slot floor
 * (`./board/fit.ts`'s `MIN_SLOT_WIDTH_REM`) rather than by this number, which is
 * what lets this one be the backstop it is named for.
 */
export const SHORT_TABLE_BAND_MAX_SHARE = 60;

/**
 * How much of the step bar's row the turn may take on a phone (`mtg-rgc.13`,
 * mtg-lab issue 186).
 *
 * It was 3.5rem, which left the label 28px of the 70 that `Turn 12: You` wants,
 * so an upright phone drew `Tu…` at every turn. The cap was that small because
 * the head and the steps sat side by side: the steps wrapped inside a box of
 * their own, so every pixel the head took came off every wrapped line, and a
 * little more head cost a whole line of steps.
 *
 * On a phone tall enough that the steps wrap, the block under the phone block
 * now dissolves the steps' box, so the head is the first item of the one
 * wrapping row and takes its width off line one alone. Measured in
 * chrome-headless-shell as a coarse-pointer phone over
 * `../../test/play/phone-turn-label.browser.test.ts`'s page at turn 12, bar
 * height in px with the seat named `You`, then `Opponent`:
 *
 *   viewport   3.5rem, beside   8.5rem, beside   8.5rem, wrapping (this)
 *   360x780    136 / 136        182 / 182        136 / 136
 *   375x667    136 / 136        136 / 182        136 / 136
 *   390x844    136 / 136        136 / 182        136 / 136
 *   430x932    136 / 136        136 / 136        136 / 136
 *
 * A 182px bar is 23px off the opponent's battlefield (265 to 242). Wrapping,
 * every cap from 3.5rem to 12rem measured the same 136, and a fine pointer in a
 * window this narrow agreed (105.8 at 390x844, 131.8 at 360x780, against
 * 141.8 for 4rem beside the steps) — so the cap no longer prices a line, and
 * the head can take the width of its words. 8.5rem is 136px, which clears
 * `Turn 12: Opponent` (133.9px, the app's own longest ordinary turn text and
 * the line `./views.ts`'s desktop cap is fitted to). A longer seat name loses
 * its tail to the ellipsis, never the number: `Turn 100:` is 48.8px.
 *
 * On a short phone (375x553, 320x568) the steps are a sideways scroller rather
 * than a wrapping row, so the head's width comes off the scroller's view of the
 * steps and the bar stays one 30.6px line whatever the cap.
 *
 * The head is not hidden here instead, which would be the cheaper rule and is
 * the wrong one: the disclosure on it is the only way to reach the auto-pass
 * settings now that the strip above the table is gone, so hiding it on a phone
 * would take the setting away rather than shorten it.
 */
export const PHONE_HEAD_MAX_REM = 8.5;

export const BOTTOM_NAV_REM = 2.8125;

/**
 * What the page has to leave clear at its foot. A string rather than a custom
 * property: `./tokens.ts` owns the `--mtg-` vocabulary and every name in it is
 * a design token, and this is a layout measurement with two uses in one media
 * block.
 */
const BOTTOM_NAV_SPACE = `calc(${String(BOTTOM_NAV_REM)}rem + env(safe-area-inset-bottom))`;

const SHORT_COMMAND_FACE_HEIGHT = `calc(${cssNumber(SHORT_COMMAND_FACE_MIN_REM)}rem * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)})`;

const TALL_VIEWPORT_QUERY = `(min-height: ${cssNumber(SHORT_VIEWPORT_MAX_HEIGHT_REM + 1 / 16)}rem)`;

const SHORT_RAIL_TABLE_QUERY = `${SHORT_VIEWPORT_QUERY} and (min-width: ${cssNumber(PHONE_MAX_REM + 1 / 16)}rem)`;

const PHONE_MINIATURE = `:is(.mtg-slot[data-slot='hand'], .mtg-lands > .mtg-slot[data-slot='play'], :is(.mtg-board__spells, .mtg-combat__entry) > .mtg-attach > .mtg-slot[data-slot='play']) > .mtg-card[data-size='board']`;

const SHORT_TABLE_STEPS_AND_HAND_REM = 8.5625;

const SHORT_TABLE_FLYOUT_MAX_PERCENT = 60;
/**
 * The ask flyout's cap on a portrait phone, as a share of the screen.
 *
 * There the lanes are taller than the screen (736px at 390x844), so the 46% cap
 * is a share of a board nobody sees whole. It clipped the fifth option of a
 * five-option mana payment inside the box, at 338px against the 386px it needs
 * (mtg-lab issue 352). Half the screen is 422px, and the box then ends above the
 * viewer's own permanents. The step bar and hand under the lanes measured 192px
 * at 390x844, which is the 12rem the cap may never reach.
 */
const PORTRAIT_FLYOUT_MAX_DVH = 50;
/** The ask flyout's width on a landscape phone, and the narrowest a move in it may be. */
const SHORT_TABLE_FLYOUT_WIDTH_REM = 44;
const SHORT_TABLE_FLYOUT_MOVE_REM = 10;
const PORTRAIT_STEPS_AND_HAND_REM = 12;
const THUMB_TABLE = `${PLAY} .mtg-board[data-has-steps='true']:not([data-pod]):not([data-has-library-top='true'])`;

export const MOBILE_CSS = `
@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  /* The five destinations move to the bottom of the screen (\`mtg-tewc.3\`).

     One nav, moved rather than duplicated: the same \`.mtg-modes\` element the
     desktop bar draws, re-laid-out here. A second bottom bar in the markup would
     be a second tab row in the accessibility tree and two lists to keep in step,
     and the standing instruction on this lane is that the two breakpoints do not
     get different information architecture.

     Bottom because of where a thumb is. The top of a 844px-tall phone held in
     one hand is the part of the screen a thumb does not reach, and the tab row
     is the control a person uses most and reaches for without looking.

     Every rule that hides the whole bar still hides this: the nav is inside
     \`.mtg-shell__bar\`, so \`display: none\` on the bar takes its fixed child
     with it. That is what keeps a board and a draft screen free of it, which is
     the measured requirement this repository already holds — "I want the table
     to basically take up the full landscape screen". */
  .mtg-modes {
    position: fixed; inset-inline: 0; bottom: 0; z-index: 3;
    display: flex; justify-content: space-around; gap: 0;
    max-width: 100%; overflow-x: auto; overscroll-behavior-inline: contain; scrollbar-width: none;
    padding: 0; padding-block-end: env(safe-area-inset-bottom);
    padding-inline-start: env(safe-area-inset-left);
    padding-inline-end: env(safe-area-inset-right);
    border: 0; border-radius: 0; border-top: 1px solid var(--mtg-line);
    background: var(--mtg-surface-rail);
  }
  .mtg-modes::-webkit-scrollbar { display: none; }
  .mtg-modes__item {
    flex: 1 0 auto; min-width: 0; white-space: nowrap;
    display: flex; align-items: center; justify-content: center;
    border: 0; border-radius: 0;
    padding-inline: var(--mtg-space-2);
    font-size: var(--mtg-text-xs); font-weight: 500;
  }
  /* The pressed key reads as a lit tab here rather than as a raised one: a
     shadow under a control sitting on the edge of the glass has nothing to cast
     onto, and the desktop's \`--mtg-shadow-raised\` drew a gray smear. */
  .mtg-modes__item[aria-current='page'] {
    background: color-mix(in oklch, var(--mtg-accent-soft) 55%, transparent);
    border-color: transparent;
    box-shadow: inset 0 2px 0 0 var(--mtg-accent);
    font-weight: 600;
  }
  /* Ensure every route header clears the notch / Dynamic Island on portrait phones. */
  .mtg-shell__bar {
    padding-block-start: max(var(--mtg-space-2), env(safe-area-inset-top));
    padding-block-end: var(--mtg-space-2);
    padding-inline-start: max(var(--mtg-space-3), env(safe-area-inset-left));
    padding-inline-end: max(var(--mtg-space-3), env(safe-area-inset-right));
  }
  .mtg-shell__notice {
    padding-inline-start: max(var(--mtg-space-3), env(safe-area-inset-left));
    padding-inline-end: max(var(--mtg-space-3), env(safe-area-inset-right));
  }
  /* And the page ends above it rather than under it. */
  .mtg-shell__main {
    padding-inline-start: max(var(--mtg-space-3), env(safe-area-inset-left));
    padding-inline-end: max(var(--mtg-space-3), env(safe-area-inset-right));
    padding-block-end: ${BOTTOM_NAV_SPACE};
  }
  @media (orientation: portrait) {
    .mtg-shell__main:has(.mtg-roster) {
      margin-block-end: ${BOTTOM_NAV_SPACE}; padding-block-end: var(--mtg-space-1);
    }
    .mtg-roster__matchup { order: 0; border-block-start: 1px solid var(--mtg-line); border-block-end: 0; }
    .mtg-roster__pair, .mtg-roster__matchup > .mtg-roster__actions { inline-size: 100%; }
    .mtg-roster__matchup [data-variant='primary'] { flex: 1; }
    .mtg-roster__main { grid-template-columns: minmax(0, 1fr); }
    .mtg-roster__sort { display: flex; gap: var(--mtg-space-1); }
    .mtg-roster :is(.mtg-btn, .mtg-roster__inspect) { min-block-size: 44px; }
    .mtg-roster .mtg-btn { min-inline-size: 44px; }
    .mtg-roster :is(.mtg-roster__inspector, .mtg-roster__search, .mtg-roster__set, .mtg-roster__identity, .mtg-roster__seats, thead) {
      display: none;
    }
    .mtg-roster .mtg-roster__detail-row { display: table-row; cursor: auto; }
    .mtg-roster__detail-row td { padding: 0; }
    .mtg-roster .mtg-roster__expanded > .mtg-card {
      --card-w: min(100%, 260px); --rules-type: var(--mtg-text-sm);
    }
    .mtg-roster__meter { inline-size: 20px; }
  }
  /* The section row stays at the top as a clean underline tab strip and keeps
     natural widths so 7 Play sections scroll horizontally rather than shrinking
     narrower than their labels (never "Se..."). */
  .mtg-subs {
    padding-inline: max(var(--mtg-space-2), env(safe-area-inset-left)) max(var(--mtg-space-2), env(safe-area-inset-right));
    gap: 0;
    scroll-padding-inline: max(var(--mtg-space-2), env(safe-area-inset-left)) max(var(--mtg-space-2), env(safe-area-inset-right));
  }
  .mtg-subs__item {
    flex: 0 0 auto; text-align: center;
    padding-inline: var(--mtg-space-3); font-size: var(--mtg-text-xs);
  }
  /* The reflow itself is scoped to \`TABLE\` rather than to \`PLAY\`, which is
     where \`mtg-dcxg.1\` found it.

     Every rule from here to the phase bar answers one question — what a board
     laid out as three fixed tracks does on a 390px screen — and the answer has
     nothing to do with whether anybody is taking a turn on it. \`PLAY\` is play
     and draft; the replay viewer is the third route on \`./board/geometry.ts\`'s
     \`FITTED_MODES\` and it kept the desktop tracks. Measured at 390x844 in
     chrome-headless-shell over \`../../test/replay/support/log-fixture.ts\` at
     seq 0: \`grid-template-columns\` read \`88px 0px 272px\`. The pods had 88, the
     rail took 272 and ran 7px past the right edge of the screen, and the lanes —
     both battlefields, both hands, every card in the game being watched — were a
     column zero pixels wide whose children painted over the two beside it.

     So the split is by what the rule is about. The one-column reflow, the
     scroller the main region takes over, and the prompt that grows with its
     content are about a fitted board on a phone; the far seat's face-down track,
     the phase bar and the priority buttons are about playing, and stay where
     they were. \`./replay-mobile.ts\` carries what is left over that is
     the replay's own, and carries it in a later sheet so it can re-answer these
     rules rather than tie with them. */
  .mtg-shell${TABLE} { overflow: hidden; }
  .mtg-shell${TABLE} .mtg-shell__bar {
    min-width: 0;
    padding-block-start: max(var(--mtg-space-2), env(safe-area-inset-top));
    padding-block-end: var(--mtg-space-2);
    padding-inline-start: max(var(--mtg-space-3), env(safe-area-inset-left));
    padding-inline-end: max(var(--mtg-space-3), env(safe-area-inset-right));
  }
  .mtg-shell${TABLE} .mtg-modes {
    max-width: 100%; overflow-x: auto; overscroll-behavior-inline: contain;
  }
  .mtg-shell${TABLE}:has(.mtg-board) > .mtg-subs,
  .mtg-shell${TABLE}:has(.mtg-screen) > .mtg-subs { display: none; }
  ${TABLE} .mtg-shell__main {
    position: relative;
    overflow-x: hidden; overflow-y: auto;
    padding-inline-start: max(var(--mtg-space-1), env(safe-area-inset-left));
    padding-inline-end: max(var(--mtg-space-1), env(safe-area-inset-right));
    padding-block-end: ${BOTTOM_NAV_SPACE};
  }
  /* Reserve the dock outside Play's scroller: overflowing flex descendants
     can extend past its end padding, but not past the scrollport edge. The
     fitted draft screen already reserves space for both its fixed action and nav. */
  ${PLAY} .mtg-shell__main:not(:has(.mtg-screen)) {
    margin-block-end: ${BOTTOM_NAV_SPACE};
    padding-block-end: var(--mtg-space-1);
  }
  ${PLAY} .mtg-play, ${PLAY} .mtg-play__table { flex: none; min-height: auto; }
  ${TABLE} .mtg-board {
    flex: none; height: auto; min-height: 0; width: 100%;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto auto;
    align-items: stretch; overflow: visible;
  }
  ${TABLE} .mtg-board__pods,
  ${TABLE} .mtg-board__lanes,
  ${TABLE} .mtg-board__rail { width: 100%; min-width: 0; }
  ${TABLE} .mtg-board__pods {
    min-height: 16rem; max-height: none;
  }
  /* The desktop rail clips a bounded prompt and scrolls its move list. On a
     one-column phone the main region owns that axis, so the prompt grows with
     its choices instead of asking for a second vertical gesture inside it. */
  ${TABLE} .mtg-board__pods > .mtg-prompt {
    flex: none; min-height: 0; overflow: visible;
  }
  ${TABLE} .mtg-board__pods > .mtg-prompt .mtg-panel__body {
    flex: none; min-height: 0; overflow-y: visible;
    scrollbar-width: auto; background: none;
  }
  ${PLAY} .mtg-board__lanes { min-height: 46rem; }
  ${TABLE} .mtg-board__side { min-height: 0; }
  /* A portrait-phone hand is a labeled thumbnail rail by decision, not a
     full-size card row that happened to lose a sizing contest. Seven 100px
     faces cannot fit a 390px viewport; the fixed zoom is the reading surface,
     and the rail stays at the 48px slot floor at every width in this tier. */
  ${TABLE} .mtg-board { --hand-face-cap: ${cssNumber(CROWDED_HAND_FACE_MAX_REM)}rem; }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    position: relative;
  }
  /* Keep all seven opening thumbnails in view at 390px without shrinking them.
     A larger hand or narrower phone still uses the rail's sideways scroll. */
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    padding-inline: var(--mtg-space-1);
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    column-gap: var(--mtg-space-1);
  }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
    display: flex;
    position: absolute; inset-block-start: 0; inset-inline-start: var(--mtg-space-2);
    translate: 0 -50%; z-index: 1;
    padding-inline: var(--mtg-space-1);
    background: var(--mtg-surface-rail);
    font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board__side[data-seat='opponent'] {
    display: flex; flex-direction: column;
  }
  ${PLAY} .mtg-board__side[data-seat='opponent'] > .mtg-zone[data-tone='rail'] {
    flex: none;
  }
  ${PLAY} .mtg-phasebar { width: 100%; min-width: 0; }
  ${PLAY} .mtg-phasebar > .mtg-turnstops .mtg-turnstops__head,
  ${PLAY} .mtg-phasebar > .mtg-badge { max-width: ${cssNumber(PHONE_HEAD_MAX_REM)}rem; }
  ${PLAY} .mtg-phasebar__steps { overscroll-behavior-inline: contain; }
  ${TABLE} .mtg-board__rail {
    min-height: 28rem; max-height: none; overflow: visible;
  }
  ${TABLE} .mtg-board[data-rail='shut'] > .mtg-board__rail { min-height: 0; }
  ${TABLE} .mtg-board__rail > .mtg-zone { max-height: none; }
  .mtg-zoom,
  ${TABLE} .mtg-zoom {
    inset-block-end: calc(var(--bottom-nav-space, 48px) + env(safe-area-inset-bottom, 0px) + var(--mtg-space-2));
    inset-inline-start: max(var(--mtg-space-2), env(safe-area-inset-left, 0px));
    inset-inline-end: max(var(--mtg-space-2), env(safe-area-inset-right, 0px));
    max-inline-size: calc(100vw - 16px);
    max-width: calc(100vw - 16px);
  }
  .mtg-cardpeek {
    max-inline-size: calc(100vw - 16px);
  }
  .mtg-zoom > .mtg-card,
  .mtg-cardpeek > .mtg-card {
    --card-w: min(${cssNumber(ZOOM_FACE_WIDTH_REM)}rem, calc(100vw - 16px), calc((100dvh - ${BOTTOM_NAV_SPACE} - 4rem) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
  }
}
/* The turn wraps with the steps rather than beside them (mtg-lab issue 186).

   \`display: contents\` on the steps makes the head, the thirteen nodes and
   the bar's two controls one flex row, so the head's width comes off the
   first line only; the gap is the steps' own, so the lines stack exactly as
   they did inside their box. The steps element carries no role, so dissolving
   its box removes nothing from the accessibility tree. A short phone keeps the
   steps' box, because there it is the sideways scroller. \`PHONE_HEAD_MAX_REM\`
   carries the measurements. */
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} {
  ${PLAY} .mtg-phasebar { flex-wrap: wrap; gap: 0.125rem; }
  ${PLAY} .mtg-phasebar__steps { display: contents; }
  ${TABLE} .mtg-ask-flyout {
    max-block-size: max(
      ${cssNumber(FLYOUT_MAX_PERCENT)}%,
      min(${cssNumber(PORTRAIT_FLYOUT_MAX_DVH)}dvh, calc(100% - ${cssNumber(PORTRAIT_STEPS_AND_HAND_REM)}rem))
    );
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} and (pointer: coarse) {
  /* Let the lanes grow with their contents, without reserving 736px for a sparse board. */
  ${PLAY} .mtg-board__lanes {
    min-height: clamp(37rem, 64dvh, 46rem);
  }
  /* On a sparse board, keep the choice controls next to the hand. */
  ${PLAY} .mtg-board__lanes:has(> .mtg-hand-choice) { min-height: 0; }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} and (orientation: portrait) and (pointer: coarse) {
  .mtg-shell${PLAY}:has(.mtg-board) > :is(.mtg-shell__bar, .mtg-subs, .mtg-shell__notice) {
    display: none;
  }
  .mtg-shell${PLAY}:has(.mtg-board) > .mtg-shell__home-fab { display: inline-flex; }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail {
    --play-rail-fab-clearance: 48px;
  }
  ${PLAY} .mtg-shell__main:has(.mtg-board) :is(.mtg-page-title, .mtg-page-note, .mtg-toolbar:not(.mtg-prompt__actions)) {
    display: none;
  }
  ${PLAY} .mtg-shell__main:has(.mtg-board) {
    margin-block-end: 0;
    padding-block: max(var(--mtg-space-1), env(safe-area-inset-top)) max(var(--mtg-space-1), env(safe-area-inset-bottom));
  }
  /* Give a played table the shell's remaining height. Details and battlefield
     contents can scroll, but they must not take that height from the hand. */
  ${PLAY} :is(.mtg-play, .mtg-play__table):has(.mtg-phasebar) { flex: 1; min-height: 0; }
  ${PLAY} .mtg-board[data-has-steps='true']:is([data-pod], [data-has-side-panel='true']) {
    flex: 1; position: relative; grid-template-rows: minmax(0, 1fr) auto auto;
  }
  ${PLAY} .mtg-board[data-has-steps='true']:is([data-pod], [data-has-side-panel='true']) > .mtg-board__pods {
    grid-row: 2; min-height: 0; max-height: 30dvh;
  }
  ${PLAY} .mtg-board[data-has-steps='true']:is([data-pod], [data-has-side-panel='true']) > .mtg-board__lanes {
    grid-row: 1; min-height: 0;
  }
  ${THUMB_TABLE} {
    flex: 1; position: relative;
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    grid-template-rows: auto minmax(0, 1fr) auto minmax(0, 1fr) auto auto auto auto auto;
    gap: var(--mtg-space-1);
  }
  ${THUMB_TABLE} > :is(.mtg-board__pods, .mtg-board__lanes),
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] { display: contents; }
  ${THUMB_TABLE} .mtg-board__side[data-seat='opponent'] {
    grid-area: 2 / 1 / 3 / -1; min-height: 0; overflow: auto;
  }
  ${THUMB_TABLE} .mtg-board__divider { grid-area: 3 / 1 / 4 / -1; }
  ${THUMB_TABLE} .mtg-stack-seam { --stack-thumb-height: min(92px, 14dvh); }
  ${THUMB_TABLE} .mtg-zone__body[data-layout='board'][data-lands-toggle='true'] {
    grid-template-rows: minmax(4.5rem, 1fr) auto;
  }
  ${THUMB_TABLE} .mtg-zone__body[data-layout='board'][data-spells-empty='true'][data-lands-toggle='true'] {
    grid-template-rows: auto auto;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='sunken'] {
    grid-area: 4 / 1 / 5 / -1; min-height: 0; overflow: auto;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'][data-command-zone='true'] > .mtg-zone[data-tone='sunken'] {
    inline-size: calc(100% - 9.5rem - var(--mtg-space-1));
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-command {
    grid-area: 4 / 1 / 5 / -1; justify-self: end;
    inline-size: 9.5rem; min-height: 0; overflow: auto;
  }
  .mtg-play[data-command='shut'] .mtg-board[data-has-steps='true']:not([data-pod]):not([data-has-library-top='true']) .mtg-board__side[data-seat='you'][data-command-zone='true'] > .mtg-zone[data-tone='sunken'] {
    inline-size: calc(100% - 2.75rem - var(--mtg-space-1));
  }
  .mtg-play[data-command='shut'] .mtg-board[data-has-steps='true']:not([data-pod]):not([data-has-library-top='true']) .mtg-board__side[data-seat='you'] > .mtg-command {
    inline-size: 2.75rem; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-phasebar {
    grid-area: 5 / 1 / 6 / -1; margin: 0;
    padding: 2px 6px; row-gap: 1px; column-gap: var(--mtg-space-1);
    align-items: center;
  }
  ${THUMB_TABLE} .mtg-phasebar__nodes {
    display: flex; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden;
    overscroll-behavior-inline: contain; scrollbar-width: none;
  }
  ${THUMB_TABLE} .mtg-phasebar__nodes::-webkit-scrollbar { display: none; }
  ${THUMB_TABLE} .mtg-phasebar :is(.mtg-turnstops__head, .mtg-badge) {
    min-height: ${String(WCAG_TARGET_PX)}px;
    padding-block: 0; padding-inline: 6px; line-height: 1.1;
  }
  ${THUMB_TABLE} .mtg-phasebar__controls { padding-inline-start: 0; gap: 3px; }
  ${THUMB_TABLE} .mtg-phasebar :is(.mtg-phasebar__beats, .mtg-phasebar__pace) {
    min-width: 28px; min-height: ${String(WCAG_TARGET_PX)}px; padding: 0 4px;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'][data-has-avatar-action='true'] > .mtg-zone[data-tone='rail'] {
    padding-inline-end: 4px;
  }
  ${THUMB_TABLE} .mtg-avatar-action {
    position: static; grid-area: 5 / 2 / 6 / -1; justify-self: end; align-self: start;
    z-index: 3; min-inline-size: 0; min-block-size: 28px;
    padding: 3px 10px; font-size: var(--mtg-text-xs);
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    grid-area: 7 / 1 / 8 / -1; min-height: 0; height: auto; margin: 0;
    padding: 4px; --hand-face-cap: 72px;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    container-type: normal; align-items: end; overflow-x: auto; flex-wrap: nowrap;
    gap: 4px; padding-block: 0;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body[data-hand-six='true'] {
    -webkit-mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 92%, transparent 100%);
    mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 92%, transparent 100%);
    padding-inline-end: var(--mtg-space-4);
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body > .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    inline-size: 72px; min-inline-size: 72px; flex: none;
  }
  ${THUMB_TABLE}:has(.mtg-target-bar[data-avatar-picker]) .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    grid-column: 1 / -1; --hand-face-cap: 52px;
  }
  ${THUMB_TABLE}:has(.mtg-target-bar[data-avatar-picker]) .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    inline-size: 52px; min-inline-size: 52px;
  }
  ${THUMB_TABLE} .mtg-board__side[data-seat='you'] > .mtg-split { display: none; }
  ${THUMB_TABLE} :is(.mtg-hand-cast, .mtg-target-bar) { grid-area: 8 / 1 / 9 / -1; }
  ${THUMB_TABLE}:has(.mtg-land-station[data-seat='you']) {
    grid-template-rows: auto minmax(0, 1fr) auto minmax(0, 1fr) auto auto auto auto auto auto;
  }
  ${THUMB_TABLE} .mtg-land-station--compact[data-seat='opponent'] {
    display: none;
  }
  ${THUMB_TABLE} .mtg-land-station[data-seat='you'] {
    grid-area: 7 / 1 / 8 / -1; min-width: 0; width: 100%; overflow: hidden;
  }
  ${THUMB_TABLE}:has(.mtg-land-station[data-seat='you']) .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    grid-area: 8 / 1 / 9 / -1;
  }
  ${THUMB_TABLE}:has(.mtg-land-station[data-seat='you']) :is(.mtg-hand-cast, .mtg-target-bar) {
    grid-area: 9 / 1 / 10 / -1;
  }
  ${THUMB_TABLE}:has(.mtg-land-station[data-seat='you']) :is(.mtg-ask__head, .mtg-ask-alert, .mtg-board__pods > .mtg-priority),
  ${THUMB_TABLE}[data-rail='shut']:has(.mtg-land-station[data-seat='you']) > .mtg-board__rail {
    grid-row: 10 / 11;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] {
    grid-area: 1 / 1 / 2 / 3; flex-flow: row nowrap; justify-content: start;
    gap: 6px; min-height: 40px; min-width: 0; width: auto; padding: 3px 6px; overflow: hidden;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__chips {
    display: flex; flex-flow: row nowrap; align-items: center; flex: 0 0 auto; width: auto; gap: 5px; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__chip {
    flex: 0 0 auto; align-items: center; gap: 2px; white-space: nowrap; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__chip-icon,
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__chip-icon {
    display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--mtg-ink-faint);
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__chip:has(> .mtg-pod__chip-icon) > .mtg-pod__chip-label,
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__chip:has(> .mtg-pod__chip-icon) > .mtg-pod__chip-label {
    ${SPOKEN_NOT_DRAWN}
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] :is(.mtg-pod__chip-label, .mtg-pod__chip-value) { font-size: var(--mtg-text-xs); }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__name {
    order: -1; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--mtg-text-xs); font-weight: 600;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__vitals,
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__vitals {
    order: 2; flex: 0 0 auto; margin-inline-start: auto;
    display: flex; flex-direction: row; align-items: baseline; gap: 3px;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='opponent'] .mtg-pod__life,
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__life {
    margin-inline-start: 0; font-size: var(--mtg-text-base);
  }
  ${THUMB_TABLE} .mtg-pod .mtg-status__mana {
    order: 3; width: auto; padding-block-start: 0; padding-inline-start: 4px;
    border-block-start: 0; border-inline-start: 1px solid var(--mtg-line);
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] {
    grid-area: 6 / 1 / 7 / 3; align-self: center;
    display: flex; flex-flow: row nowrap; align-items: center; justify-content: start;
    gap: 6px; min-height: 40px; min-width: 0; width: auto; padding: 3px 6px; overflow: hidden;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__name {
    order: -1; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--mtg-text-xs); font-weight: 600;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__chips {
    display: flex; flex-direction: row; align-items: center; flex: 0 0 auto; width: auto; gap: 5px; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__chip {
    flex: 0 0 auto; align-items: center; gap: 2px; white-space: nowrap; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] :is(.mtg-pod__chip-label, .mtg-pod__chip-value) { font-size: var(--mtg-text-xs); }
  ${THUMB_TABLE} .mtg-pod[data-seat='you'] .mtg-pod__tags { display: none; }
  ${THUMB_TABLE} .mtg-board__pods > .mtg-priority {
    grid-area: 9 / 3 / 10 / -1; align-self: center;
    display: grid; grid-template-columns: auto auto auto;
    justify-content: end; align-items: center;
    gap: 4px 6px; min-height: 4.5rem; width: auto; margin: 0;
  }
  ${THUMB_TABLE} .mtg-priority > .mtg-priority__dock {
    grid-column: 1 / -1; grid-row: 1;
    flex-flow: row wrap; justify-content: flex-end; align-items: center;
    gap: 2px 6px; min-height: 1.5rem; padding: 2px 6px;
    font-size: 0.6875rem; line-height: 1.15;
  }
  ${THUMB_TABLE} .mtg-priority > .mtg-priority__note-slot {
    grid-column: 1 / -1; grid-row: 2;
    min-height: 0.875rem; align-items: flex-end; text-align: end;
  }
  ${THUMB_TABLE} .mtg-priority > .mtg-priority__note-slot[data-empty='true'] { min-height: 0; }
  ${THUMB_TABLE} .mtg-priority > :is(.mtg-pass, .mtg-btn) {
    flex: none; width: auto; grid-row: 3;
  }
  ${THUMB_TABLE} .mtg-priority > :is(.mtg-pass, .mtg-play__pass) {
    grid-column: 3; grid-row: 3;
  }
  ${THUMB_TABLE} .mtg-priority .mtg-play__pass {
    min-height: 44px; min-inline-size: 74px; padding-inline: 12px; font-weight: 700;
  }
  ${THUMB_TABLE} .mtg-priority .mtg-play__pass-turn {
    grid-column: 2; grid-row: 3;
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; min-inline-size: 46px; padding: 2px 6px;
    white-space: normal; line-height: 1.1; font-size: var(--mtg-text-xs); text-align: center;
  }
  ${THUMB_TABLE} .mtg-priority > .mtg-undo {
    grid-column: 1; grid-row: 3;
    width: ${cssNumber(TOUCH_TARGET_PX)}px; min-height: ${cssNumber(TOUCH_TARGET_PX)}px; padding: 0;
  }
  ${THUMB_TABLE} .mtg-priority > .mtg-priority__key-note {
    grid-column: 1 / -1; grid-row: 4;
  }
  /* Keep Graveyard and Exile cleanly side-by-side (never overlapping) in portrait mobile. */
  ${THUMB_TABLE} .mtg-board__pods > .mtg-browser,
  ${THUMB_TABLE}[data-ask='shut'] .mtg-board__pods > .mtg-browser[data-zone='graveyard'] {
    display: block; grid-column: 3 / -1; align-self: stretch;
    min-height: 0; min-width: 0; width: auto; padding: 0; margin: 0;
  }
  ${THUMB_TABLE} .mtg-browser[data-seat='opponent'] { grid-row: 1; }
  ${THUMB_TABLE} .mtg-browser[data-seat='you'] { grid-row: 6; }
  ${THUMB_TABLE}[data-has-opp-exile='true'] .mtg-browser[data-seat='opponent'][data-zone='graveyard'] {
    grid-column: 3 / 4;
  }
  ${THUMB_TABLE} .mtg-browser[data-seat='opponent'][data-zone='exile'] {
    grid-column: 4 / 5;
  }
  ${THUMB_TABLE}[data-has-you-exile='true'] .mtg-browser[data-seat='you'][data-zone='graveyard'] {
    grid-column: 3 / 4;
  }
  ${THUMB_TABLE} .mtg-browser[data-seat='you'][data-zone='exile'] {
    grid-column: 4 / 5;
  }
  ${THUMB_TABLE} .mtg-browser .mtg-browser__head {
    min-height: 40px; padding: 2px 6px;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 1px; line-height: 1.1;
  }
  ${THUMB_TABLE} .mtg-browser :is(.mtg-browser__newest, .mtg-zone__empty) { display: none; }
  ${THUMB_TABLE} .mtg-browser .mtg-zone__label { font-size: 9px; letter-spacing: 0.03em; }
  ${THUMB_TABLE} .mtg-browser .mtg-zone__count { font-size: 12px; font-weight: 700; color: var(--mtg-ink); }
  ${THUMB_TABLE} .mtg-browser .mtg-zone__count[data-zero='true'] { display: inline; color: var(--mtg-ink-muted); }
  ${THUMB_TABLE} .mtg-ask__head {
    grid-area: 9 / 1 / 10 / 2; justify-self: start; align-self: center; z-index: 1;
  }
  ${THUMB_TABLE}:has(.mtg-ask-alert) .mtg-ask__head { display: none; }
  ${THUMB_TABLE} .mtg-ask-alert {
    grid-area: 9 / 1 / 10 / 2; align-self: center;
    margin: 0; padding: 0; min-width: 0; min-height: 44px; max-inline-size: none; width: 100%; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-ask-alert__button {
    width: 100%; min-width: 0; min-height: 44px; padding: 4px 5px; gap: 2px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: visible;
  }
  ${THUMB_TABLE} .mtg-ask-alert :is(.mtg-ask-alert__eyebrow, .mtg-ask-alert__detail) {
    max-width: 100%; white-space: normal; overflow: visible; text-overflow: clip;
    word-break: normal; overflow-wrap: break-word; text-align: center;
    font-size: 0.65rem; line-height: 1.15;
  }
  ${THUMB_TABLE} .mtg-board__pods > .mtg-prompt {
    position: absolute; inset: 48px 4px auto; z-index: 30;
    max-height: 45dvh; overflow: auto;
  }
  ${THUMB_TABLE}:is(.mtg-play[data-opening-hand='true'] .mtg-board) :is(.mtg-board__pods > .mtg-prompt, .mtg-ask-flyout) {
    position: static; grid-area: 5 / 1 / 6 / -1; inset: auto; width: auto;
    margin: 0; max-block-size: 45dvh;
    box-shadow: var(--mtg-shadow-card);
  }
  ${THUMB_TABLE}:is(.mtg-play[data-opening-hand='true'] .mtg-board) .mtg-phasebar {
    display: none;
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods {
    flex-flow: row wrap; align-items: center; gap: var(--mtg-space-1);
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods > .mtg-priority {
    margin-inline-start: auto; flex: none;
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods > .mtg-priority .mtg-play__pass {
    min-height: 48px; padding-inline: var(--mtg-space-2); font-weight: 600;
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods > .mtg-priority > .mtg-play__pass[data-continue] {
    flex: none; min-inline-size: max-content; padding-inline: var(--mtg-space-2);
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods > .mtg-priority:has(> .mtg-play__pass[data-continue]) > .mtg-undo {
    flex: none; inline-size: 44px; min-height: 44px; padding-inline: 0;
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods > .mtg-pod {
    flex: none; width: auto; padding: 2px;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__life { font-size: var(--mtg-text-lg); }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__name { font-size: var(--mtg-text-xs); }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__tags { display: none; }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail {
    grid-row: 3; flex-flow: row nowrap; justify-content: flex-end; align-items: center;
  }
  ${THUMB_TABLE}[data-rail='shut'] > .mtg-board__rail {
    grid-area: 9 / 2 / 10 / 3; align-self: center; gap: 4px;
  }
  ${THUMB_TABLE}[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head:first-child { order: 1; }
  ${THUMB_TABLE}[data-rail='shut'] .mtg-hand-toggle { display: none; }
  ${THUMB_TABLE}[data-rail='shut'] .mtg-rail__toggle { width: auto; min-inline-size: 38px; padding-inline: 6px; }
  ${THUMB_TABLE}[data-rail='shut'] .mtg-rail__toggle .mtg-rail__chevron { display: none; }
  ${THUMB_TABLE}[data-rail='shut'] .mtg-rail__toggle::after {
    content: 'Log'; font-size: var(--mtg-text-xs); font-weight: 500;
  }
  ${THUMB_TABLE}[data-rail='shut'] .mtg-play-menu { padding-inline: 6px; }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head { padding: 0; }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head:not([data-head]) { flex: none; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle { width: 44px; }
  ${PLAY} .mtg-board .mtg-rail__head[data-head='hand'] { margin-inline-start: auto; }
  /* An empty spell row does not need the desktop floor. Reserve a complete
     compact mana strip instead, without shrinking occupied spell rows. Details
     scroll sooner to leave both seats that floor: 36px art + 4px band padding
     + 8px gap + 8px body padding + 10px zone chrome. */
  ${TABLE} .mtg-zone[data-only-lands='true'] { min-height: 4.125rem; }
  ${TABLE} .mtg-zone__body[data-layout='board'][data-spells-empty='true'] {
    display: grid; grid-template-rows: minmax(0, 1fr) auto;
  }
  ${TABLE} .mtg-board__spells:empty { min-height: 0; }
  ${TABLE} .mtg-zone__body[data-layout='board'][data-spells-empty='true'] > .mtg-lands { max-height: none; }
  ${TABLE} .mtg-zone__body[data-layout='board'][data-spells-empty='true'] > .mtg-lands > .mtg-slot[data-slot='play'] {
    height: ${cssNumber(SHORT_TABLE_LAND_TILE_REM)}rem; max-height: none;
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods {
    justify-content: start;
    scrollbar-width: thin;
    scrollbar-color: var(--mtg-ink-muted) transparent;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-ask__head { order: -2; flex-shrink: 0; }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt { order: -1; }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-priority { order: -1; }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-pod {
    flex-flow: row wrap;
    justify-content: center;
    padding-block: var(--mtg-space-1);
  }
  ${PLAY} .mtg-board[data-rail='open'][data-has-steps='true'] > .mtg-board__rail {
    /* Overlay the fitted table without moving it or requiring a page scroll.
       The bounded height also gives the full-card reader a real size budget. */
    position: absolute; inset: var(--mtg-space-1); z-index: 40;
    width: auto; display: grid; grid-template-columns: 1fr auto;
    grid-template-rows: auto minmax(0, 1fr); align-content: stretch;
    min-height: 0; max-height: calc(100% - 2 * var(--mtg-space-1)); overflow: hidden;
    background: var(--mtg-surface-rail);
  }
  ${PLAY} .mtg-board[data-rail='open'][data-has-steps='true'] > .mtg-board__rail[data-has-avatars='true'] {
    grid-template-rows: auto auto minmax(0, 1fr);
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-play-menu { display: none; }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__head { padding: 0; }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail > .mtg-rail__head[data-head='hand'] {
    display: none;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail--play { grid-column: 1 / -1; min-height: 0; height: 100%; }
  ${TABLE} .mtg-ask-flyout {
    /* The fitted hand and phase row use the compact table's reserve. */
    max-block-size: min(${cssNumber(PORTRAIT_FLYOUT_MAX_DVH)}dvh, calc(100% - ${cssNumber(SHORT_TABLE_STEPS_AND_HAND_REM)}rem));
  }
  /* A picker opened inside the flyout belongs to its scrolling prompt body,
     not to the viewport where it can cover the separate Side panel control. */
  ${PLAY} .mtg-ask-flyout .mtg-picker {
    position: static; width: auto; max-height: none;
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and (pointer: coarse) {
  ${PLAY} .mtg-phasebar__text { white-space: normal; text-align: center; line-height: 1; }
  ${PLAY} .mtg-phasebar__beats,
  ${PLAY} .mtg-phasebar__pace { min-width: 44px; min-height: 44px; justify-content: center; }
  ${PLAY} .mtg-priority .mtg-btn { min-height: 44px; }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} and (pointer: coarse) {
  ${PLAY} .mtg-phasebar > .mtg-turnstops .mtg-turnstops__head,
  ${PLAY} .mtg-phasebar > .mtg-badge { max-width: min(${cssNumber(PHONE_HEAD_MAX_REM)}rem, 35vw); }
  ${PLAY} .mtg-board__side > .mtg-phasebar { margin-block-end: var(--mtg-space-1); }
  /* Keep the label in flow, above the cards rather than beside them.
     At large text, fit five thumbnails if their touch floor allows it. */
  ${PLAY} .mtg-board[data-ask][data-rail] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    flex-direction: column; align-items: stretch;
    --hand-face-cap: min(${cssNumber(CROWDED_HAND_FACE_MAX_REM)}rem,
      max(${cssNumber(TOUCH_TARGET_PX)}px, calc((100% - 4 * var(--mtg-space-1)) / 5)));
  }
  ${PLAY} .mtg-board[data-ask][data-rail] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
    position: static; translate: none;
    align-self: flex-start; inline-size: auto; max-inline-size: none;
  }
  /* The rem-based slot minimum otherwise overrides the five-card fit at large text. */
  ${PLAY} .mtg-board__side[data-seat='you']:not([data-seam='true']) .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    min-inline-size: var(--hand-face-cap);
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${SHORT_VIEWPORT_QUERY} {
  ${PLAY} .mtg-board__lanes { min-height: 0; }
}
@media (pointer: coarse) and (max-width: ${String(PHONE_MAX_REM)}rem),
       (pointer: coarse) and ${SHORT_VIEWPORT_QUERY} {
  /* The hand zone already has an accessible name. Leave its rail to the cards. */
  ${TABLE} .mtg-board > .mtg-board__lanes > .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'][aria-label] > .mtg-zone__head {
    display: none;
  }
}
@media ${SHORT_VIEWPORT_QUERY} and (orientation: landscape) and (pointer: coarse) {
  .mtg-shell {
    --camera-depth: max(env(safe-area-inset-left), env(safe-area-inset-right), env(safe-area-inset-top));
    --shell-camera-inset: var(--camera-depth);
    --shell-safe-top: env(safe-area-inset-top, 0px);
    --shell-safe-left: var(--shell-camera-inset);
    --shell-safe-right: var(--shell-camera-inset);
    --shell-safe-bottom: env(safe-area-inset-bottom, 0px);
    --popover-safe-top: env(safe-area-inset-top, 0px);
    --popover-safe-left: max(env(safe-area-inset-left, 0px), var(--camera-depth));
    --popover-safe-right: max(env(safe-area-inset-right, 0px), var(--camera-depth));
    --popover-safe-bottom: env(safe-area-inset-bottom, 0px);
  }
  :root[data-camera-edge='left'] .mtg-shell {
    --shell-safe-left: var(--shell-camera-inset);
    --shell-safe-right: max(min(24px, var(--camera-depth)), calc(env(safe-area-inset-right) - env(safe-area-inset-left)));
    --popover-safe-left: max(env(safe-area-inset-left, 0px), var(--camera-depth));
    --popover-safe-right: max(env(safe-area-inset-right, 0px), 24px);
  }
  :root[data-camera-edge='right'] .mtg-shell {
    --shell-safe-left: max(min(24px, var(--camera-depth)), calc(env(safe-area-inset-left) - env(safe-area-inset-right)));
    --shell-safe-right: var(--shell-camera-inset);
    --popover-safe-left: max(env(safe-area-inset-left, 0px), 24px);
    --popover-safe-right: max(env(safe-area-inset-right, 0px), var(--camera-depth));
  }
  /* Extend surfaces edge-to-edge while keeping controls clear of the camera side and curved far edge. */
  .mtg-shell:not(:has(.mtg-board)) {
    padding: max(6px, env(safe-area-inset-top)) 0 env(safe-area-inset-bottom) 0;
  }
  .mtg-shell:not(:has(.mtg-board)) > :is(.mtg-shell__bar, .mtg-subs, .mtg-shell__notice, .mtg-shell__main) {
    padding-inline-start: max(var(--mtg-space-3), var(--shell-safe-left));
    padding-inline-end: max(var(--mtg-space-3), var(--shell-safe-right));
  }
  .mtg-shell:not(:has(.mtg-board)) > .mtg-shell__bar {
    padding-block-start: var(--mtg-space-1);
  }
  .mtg-prompt__warning,
  .mtg-board-cap-note {
    margin-inline: var(--shell-safe-left) var(--shell-safe-right);
  }
}

@media (pointer: coarse) and (max-width: ${String(PHONE_MAX_REM)}rem),
       (pointer: coarse) and ${SHORT_VIEWPORT_QUERY} {
  ${TABLE} ${PHONE_MINIATURE} .mtg-card__name {
    font-size: clamp(0.45rem, 15cqw, 0.625rem);
  }
  /* On a short table the combat flex row can be shorter than the generic
     slot floor. Let the existing tap/trim guards size the face to the row. */
  ${TABLE} .mtg-combat__entry > .mtg-attach > .mtg-slot[data-slot='play'] {
    min-height: 0;
  }
  /* Leave the upper and lower corners to mana and stats. */
  ${TABLE} .mtg-slot[data-slot='hand'] > .mtg-card[data-size='board']:not([data-phone-face]) .mtg-art__pending-label {
    display: block; margin: 0; padding: 1px;
    border: 0; border-radius: 2px;
    font-size: 0.375rem; line-height: 1;
    white-space: nowrap;
  }
}

@media ${SHORT_VIEWPORT_QUERY} {
  /* The bar keeps the two controls and drops the two labels, on every route.

     \`mtg-aqxi.11\`. Measured at 844x390 with four sets staged, on a route with
     no board: the bar is 100.38px of a 390px screen. It does not wrap — nothing
     tells it to above 720px — so that height is the set name and the subtitle
     breaking onto three lines each inside a flex item the mode switch and the
     picker have squeezed to nothing. What the 100px buys is the phrase
     "Magic 2011 (reduced)" and the phrase "2,700 games analyzed", one of which
     the picker beside it already draws.

     So the mark and the aside go to the readers and the bar stands at the
     height of the tallest control in it. Spoken and not drawn, the way
     \`.mtg-page-title\` above is and for the same reason: neither is focusable,
     so hiding them outright would cost the accessibility tree two facts and buy
     nothing back.

     What stays is the mode switch and the set picker, which is the answer to
     the second half of what the playtester asked for here — a phone in landscape on
     any route that is not a board or a pack can still see which set it is
     showing and choose another one. \`../app/SetPicker.ts\` is that control; it
     draws a \`<select>\` as soon as the launcher has staged more than one set,
     and the reason it is in the bar at all is that every tab reads the staged
     set.

     Amended for \`mtg-aqxi.17\`: the mark stays. It used to be the set's name,
     which is what the paragraph above is measuring and what the picker beside it
     already draws; it is now the word \`MTG Lab\` and a link to Play. It used to
     carry a subtitle and the bar used to carry a statistic beside it, and both
     were taken off every viewport rather than hidden on this one — a header that
     says \`PLAY, ANALYZE, REPLAY\` and \`XMP · 2,700 games analyzed\` is a header
     describing the application to somebody already inside it. The row is
     therefore two controls and a mark on a phone the same way it is on a desk.
     A control cannot be spoken-and-not-drawn — that is the focus-visible defect
     WCAG 2.4.7 names — so nothing here hides one. */
  /* The row is padded like a strip rather than like a page header, which is
     the same trade \`./base.ts\` already makes on the play route and
     \`./panel.ts\` makes on a screen. 12px above and below a 48px control is 24
     of a 390px viewport spent on air; 4px is 8. Measured: 100.38 -> 73 from the
     two labels, 73 -> 57 from this. */
  .mtg-shell__bar {
    padding-block-start: max(var(--mtg-space-1), var(--shell-safe-top));
    padding-block-end: var(--mtg-space-1);
  }
  /* And the picker is a finger-sized target rather than a 30px one.

     \`./touch.ts\`'s \`COARSE_TARGETS\` floors the controls a table draws and
     this control is not one of them, so it kept the desktop select's 30px on a
     phone — under both floors, on the one control that changes what every tab
     is showing. Height only: the width is whatever the bar has left after the
     mode switch, and a 105px select holding a 60-character option label is a
     truncated label rather than a missed tap. */
  .mtg-setpick__select { min-block-size: ${String(TOUCH_TARGET_PX)}px; }
  ${TABLE} .mtg-phasebar__steps { flex-wrap: nowrap; overflow: visible; }
  ${TABLE} .mtg-phasebar__nodes {
    display: grid; flex: 1 1 0; min-width: 0; gap: 0.125rem;
    grid-template-columns: repeat(13, minmax(0, 1fr));
    overflow: visible;
  }
  ${TABLE} .mtg-phasebar > .mtg-turnstops .mtg-turnstops__head {
    max-width: ${cssNumber(PHONE_HEAD_MAX_REM)}rem;
  }
  ${TABLE} .mtg-phasebar__node { flex: 0 0 auto; }
  /* And the bar stands at the height its content asks for, not at a finger's.

     \`mtg-aqxi.8\`, and it is the playtester's sentence from a phone: the phase bar can
     be a lot thinner, it shouldn't take up so much space. Measured at 844x390 it
     was 44px tall and so was every one of its thirteen nodes, which is
     \`../touch.ts\`'s coarse-pointer floor exactly — the content wants 33.9. The
     bar sits between the two battlefields, so those ten pixels are ten pixels of
     board.

     \`WCAG_TARGET_PX\` and not zero: this is a lowering of a floor to the
     conformance minimum (2.5.8, 24px) rather than the removal of one. The 44 it
     replaces is Apple's HIG, which is a good default and not a requirement, and
     the step bar is level-2 information under the brief's hierarchy — you read
     it every turn and press it rarely, and the press it takes is setting a stop,
     which is undoable by pressing again. Nothing else on the table gives up its
     44.

     The name line is tightened with it, because the node is three lines and the
     middle one is the only one carrying type: at the sheet's default leading a
     12px word occupies about 18px, and the two pip rows either side of it are 8
     apiece. That is where the last few pixels are, and 1.15 keeps the descenders
     of a word like \`UPKEEP\` inside the box.

     **The turn badge is in the list because it is the thing that was pinning
     the bar**, which the first version of this rule got wrong: the nodes were
     lowered, the bar stayed at 44, and the nodes went on measuring 44 because a
     flex row is as tall as its tallest child and \`align-items: stretch\` hands
     that height back down. The tallest child is the turn disclosure at the
     left-hand end, floored to 44 by \`../touch.ts\` over 19px of content. A bar
     is one control strip; either the whole strip stands at the conformance
     minimum here or none of it does. */
  ${TABLE} .mtg-phasebar__node,
  ${TABLE} .mtg-phasebar__beats,
  ${TABLE} .mtg-phasebar__pace,
  ${TABLE} .mtg-phasebar > .mtg-turnstops .mtg-turnstops__head,
  ${TABLE} .mtg-phasebar > .mtg-badge { min-height: ${String(WCAG_TARGET_PX)}px; }
  ${TABLE} .mtg-phasebar__name { line-height: 1.15; }
  @media (pointer: coarse) {
    ${PLAY} .mtg-phasebar__beats,
    ${PLAY} .mtg-phasebar__pace { min-width: ${String(WCAG_TARGET_PX)}px; justify-content: center; }
    ${PLAY} .mtg-emblem-hud__pill { font-size: 0.625rem; padding: 1px 4px; }
    .mtg-quick-emblems__pill { min-block-size: ${String(WCAG_TARGET_PX)}px; }
  }
  /* Your hand is capped at the size combat already caps it to, for the same
     reason and permanently.

     \`./board/hand.ts\`'s \`COMBAT_HAND_FACE_MAX_REM\` says it in one line —
     combat spends the vertical budget on permanents, not held options — and a
     landscape phone is in that condition on every step of every turn. Measured
     at 932x430 with four permanents a side, the hand row was 157.7px of a 430px
     viewport and the battlefield you play out of was 30.7px: 5.1 times the room
     for the cards you have not committed to. That is the inversion
     \`./board/band.ts\` quotes the playtester on and \`mtg-d6s\` spent a bead
     removing, arriving down a third road. At this cap the row is 96.2px.

     It binds only where the width has not already bound it. At 844x390 the hand
     slot is a seventh of a 628px row and the face lands at 49px on its own, so
     this rule moves nothing there; it is the wider landscape phones and the
     stubby desktop window that were drawing a 100px card in hand over a 61px
     card on the table. */
  ${TABLE} .mtg-board { --hand-face-cap: ${cssNumber(COMBAT_HAND_FACE_MAX_REM)}rem; }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
    flex: none; align-self: center;
    position: static; translate: none;
    inline-size: 5.5rem; row-gap: 2px;
    padding-inline: var(--mtg-space-1);
    background: var(--mtg-surface-rail);
    font-size: var(--mtg-text-xs); line-height: 1;
    flex-wrap: wrap;
  }
  @media (pointer: coarse) {
    ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
      display: flex;
    }
  }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    position: relative; flex-direction: row; align-items: center;
  }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    flex: 1 1 auto; min-inline-size: 0;
  }
  ${TABLE} .mtg-board[data-ask][data-rail] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
    max-inline-size: 3.5rem; column-gap: 0.25rem;
  }
  ${TABLE} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] .mtg-zone__note { display: none; }
  /* A crowded phone takes the narrower of the two approved thumbnail modes:
     48px for crowding rather than combat's 56px. The row publishes crowding
     from represented permanents before exact-state copies collapse, so neither
     a pile nor an attachment can make this decision disappear from the DOM. */
  ${TABLE} .mtg-board[data-crowded='true'] {
    --hand-face-cap: ${cssNumber(CROWDED_HAND_FACE_MAX_REM)}rem;
  }
  /* And the word over the tab you pressed to get here goes to the screen
     readers only.

     \`./views.ts\` already calls it the least load-bearing text on the screen and
     already shrank it to \`--mtg-text-sm\` for the same reason. On a phone in
     landscape the argument finishes itself: measured at 844x390 the mat gets
     194px of a 390px screen, and the heading plus the column gap it opens is 27
     of the 196 that furniture takes — 14% of the table, spent on a word the
     player is looking at the tab for.

     Hidden the way \`./base.ts\` hides a live region rather than with
     \`display: none\`, so the heading stays in the accessibility tree and a reader
     navigating by headings still finds the route it is on.

     \`[data-live]\` is the exception the argument above names without meaning to:
     all of it turns on the title being the word over a tab that is on screen
     saying it already. The replay caption wears the same class and is the frame
     you are looking at — \`Turn 7 · main 1 · Wield the Obliterator\`, different
     every step and on no tab anywhere. Hidden, its band drew the note alone, and
     an opening frame's note is an em dash: measured at 844x390, 19px of table
     spent on one character. Marked at the element
     (\`../routes/replay/ReplayViewer.ts\`) rather than scoped to the replay mode
     here, because what earns the exception is what the text *is*, not which
     route drew it. */
  ${TABLE} .mtg-page-title:not([data-live='true']) { ${SPOKEN_NOT_DRAWN} }
  /* And the seat you act from outgrows the seat you only read.

     \`./board/fit.ts\` gives both bands \`flex: 1 1 auto\` and argues that an
     equal share of the *free* space lands both rows on the same height. It does,
     while there is free space. On a short table there is none, and then the
     equal share is a deficit split against two unequal content bases: the near
     band carries the step bar and the hand as fixed blocks, neither of which can
     give, so the whole of its shrink lands on the one child that can — the
     battlefield you are playing out of. Measured at 844x390, your row came out
     59.6px against the opponent's 104.8, and at 932x430 it was 30.7 against
     102.7. Your own board was 29% of theirs on a phone.

     The factors are \`./board/band.ts\`'s \`NEAR_GROW_IN_COMBAT\` restated for a
     second condition rather than a new idea: two, so the near band takes
     two-thirds of what is going and the far band gives up two-thirds of what is
     lost. Measured with the cap above in place, 844x390 lands at 85.1 yours to
     79.3 theirs and 932x430 at 98.7 to 96.1 — both seats a row of readable cards,
     and the one you are deciding from is the larger of the two, which is the
     order \`./board/hand.ts\` states for the whole table.

     Scoped to \`PLAY\` rather than \`TABLE\` for the reason band.ts scopes its
     own pair there: on a replay there is no seat you act from. */
  ${PLAY} .mtg-board__side[data-seat='you'] { flex-grow: 2; }
  ${PLAY} .mtg-board__side[data-seat='opponent'] { flex-shrink: 2; }
  @media (pointer: coarse) {
    /* Keep the hand at the bottom even before you play your first permanent. */
    ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='sunken'][data-empty='true'] {
      flex-grow: 1;
    }
  }
  /* And once a board is on the screen, everything above it stops being drawn:
     the shell's own bar, the set-completeness notice under it, and the route's
     control strip.

     the playtester, 2026-08-21, after playing a reduced M11 in landscape: "I want the
     table to basically take up the full landscape screen, you should need to
     return to portrait mode if you want to click any of the tabs at the top".
     Measured at 844x390 on the reduced build she was playing, the three bands
     are 57px of shell bar, 35.84px of notice and 44px of dealer strip — 136.84
     of 390, 35% of the screen, above a mat that got 227.16. None of the three is
     a thing a player uses while a turn is in progress: the bar is the route
     switcher, the notice is a sentence about which positions the set kept, and
     the strip is the seed and the reshuffle.

     Turning the phone is the way back to all of it, and it is a better way than
     a control would be: this tier is a \`max-height\` query, so portrait *is*
     the gesture that reveals the navigation, on every phone, with nothing to
     find and nothing to learn.

     \`display: none\` rather than \`./base.ts\`'s \`SPOKEN_NOT_DRAWN\`, and the
     difference matters here where it did not for the heading above. These bands
     hold six tab buttons, a set picker and up to three dealer buttons, and a
     control that is focusable but not drawn is the focus-visible defect WCAG
     2.4.7 names — a keyboard or switch user tabbing through a table would land
     on eight invisible stops. Out of the drawing means out of the tree.

     What that costs, stated rather than discovered later: the notice carries
     \`role="status"\`, so a landscape player is not told the set is a reduced
     build. That is the trade she asked for by name.

     Gated on \`:has(.mtg-board)\` rather than on the route, because the shut
     state has to be a state the table is in and not a state the *tab* is in.
     The precon picker and the sealed builder are on this route with no board and
     keep their strip, and \`../routes/play/LiveGame.ts\`'s handoff card — "Pass
     the device to X", whose only control is the button that takes the turn —
     draws a \`.mtg-toolbar\` and no board, so it keeps the one press that gets
     the game going again.

     And the replay transport is exempt by name (\`mtg-aqxi.18\`). \`TABLE\` is
     play, draft *and* replay, and on replay the toolbar is not chrome around the
     game — it is First, Prev, Play, Next, Last and the two selects, the whole of
     how a watcher moves through one. Taking it left a landscape phone holding a
     replay it could not advance. \`./replay.ts\` owns the class and the
     argument; the head band above it still goes.

     And \`mtg-aqxi.17\` stops at the edge of this rule rather than crossing it.
     That lane put the mark and the set picker back into a band two other tiers
     had emptied — \`./base.ts\`'s \`barCollapsedToMark\`, which
     \`./panel.ts\` interpolates over a draft screen — because the playtester asked
     for both by name. A board is the one surface where it does not follow: the
     sentence that produced this rule is "I want the table to basically take up
     the full landscape screen", and it is measured, at 95% of the viewport in
     \`../../test/play/landscape-phone.browser.test.ts\`. A 45px band on a
     390px screen is 11.5% of it, spent on a picker nobody uses mid-game and a
     way out of a game in progress. Turning the phone is still that way out, and
     on a table it is the only one.

     The section row goes with the bar. \`mtg-a982g.1\` put a second band under
     it, and the phone-width block above takes that band out beside a board at
     40rem and under; a landscape phone is 844px wide, so the only block it
     reaches is this one, and the row stayed in the drawing at 29.84px while
     the bar above it went. \`../../../slice/test/ui-phone-scroll.browser.test.ts\`
     lists everything drawn above the mat at 844x390 and expects nothing. */
  .mtg-shell${TABLE}:has(.mtg-board) > .mtg-shell__bar,
  .mtg-shell${TABLE}:has(.mtg-board) > .mtg-subs,
  .mtg-shell${TABLE}:has(.mtg-board) > .mtg-shell__notice,
  ${TABLE} .mtg-shell__main:has(.mtg-board) .mtg-page-note,
  ${TABLE} .mtg-shell__main:has(.mtg-board) .mtg-toolbar:not(.${TRANSPORT_CLASS}):not(.mtg-prompt__actions) {
    display: none;
  }
  .mtg-shell${TABLE}:has(.mtg-board) > .mtg-shell__home-fab {
    display: inline-flex;
    inset-block-start: auto;
    inset-block-end: max(8px, var(--shell-safe-bottom, env(safe-area-inset-bottom, 0px)));
    inset-inline-end: max(8px, var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail {
    --play-rail-fab-clearance: 0px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__body {
    padding-block-end: calc(52px + env(safe-area-inset-bottom, 0px));
  }
  /* And the gutter either side of the table is a quarter of what a page gets.

     \`./views.ts\` gives the table route's main a \`--mtg-space-4\` inline
     padding, which is 16px a side and the right number for a page of prose in a
     window. Beside a board it is 32px of an 844px screen — 24 of them more than
     the 4px this leaves — and what it buys is white space between the mat's own
     keyline and the edge of the glass. \`./board/hand.ts\` turns lane width into
     card width directly, so this is the cheapest 24px on the surface. */
  ${TABLE} .mtg-shell__main:has(.mtg-board) { padding-inline: var(--mtg-space-1); }
  @media (orientation: landscape) and (pointer: coarse) {
    /* Reserve the curved edges for black, not game information. */
    .mtg-shell${PLAY}:has(.mtg-board) { padding: 0; }
    ${PLAY} .mtg-shell__main:has(.mtg-board) {
      width: 100%; max-width: none; margin: 0; padding: 0;
    }
    ${PLAY} .mtg-board {
      /* Clear the full Dynamic Island / notch safe-area inset on the camera side,
         and keep curved-corner clearance (18pt side, 12pt top) on the camera-free edge. */
      --camera-depth: max(env(safe-area-inset-left), env(safe-area-inset-right), env(safe-area-inset-top));
      --camera-inset: var(--camera-depth);
      --table-safe-top: max(12px, env(safe-area-inset-top));
      --table-safe-left: var(--camera-inset);
      --table-safe-right: var(--camera-inset);
      border: 0; border-radius: 0; box-shadow: none;
      padding: var(--table-safe-top) var(--table-safe-right)
        max(var(--mtg-space-1), env(safe-area-inset-bottom)) var(--table-safe-left);
    }
    :root[data-camera-edge='left'] ${PLAY} .mtg-board {
      --table-safe-left: var(--camera-inset);
      --table-safe-right: max(min(18px, var(--camera-depth)), calc(env(safe-area-inset-right) - env(safe-area-inset-left)));
    }
    :root[data-camera-edge='right'] ${PLAY} .mtg-board {
      --table-safe-left: max(min(18px, var(--camera-depth)), calc(env(safe-area-inset-left) - env(safe-area-inset-right)));
      --table-safe-right: var(--camera-inset);
    }
    ${PLAY} .mtg-board__side[data-active='true'] {
      position: relative; box-shadow: none;
    }
    ${PLAY} .mtg-board__side[data-active='true']::after {
      content: ''; position: absolute; inset: 0; z-index: 1; pointer-events: none;
      border: 1.5px solid var(--mtg-ready); border-radius: inherit;
    }
  }
  /* And both shut columns narrow to what is actually left standing in them.

     \`./board/rail.ts\`'s \`SHORT_TABLE_RAIL_SHUT_PX\` and \`SHORT_TABLE_ASK_SHUT_REM\`
     carry the measurement and the argument; what is here is that they apply on a
     short table and nowhere else. The rail's strip is a disclosure, so it takes
     \`./touch.ts\`'s WCAG floor on the width axis and keeps the full 44 on the
     height axis, which is the axis nothing is competing for. The ask column
     keeps the life totals and room for the common action labels.

     Restated at the same specificity as the declarations one file over, so this
     wins on order rather than on weight — which is what \`./index.ts\` puts this
     sheet last for. */
  ${TABLE} .mtg-board[data-rail='shut'] { ${RAIL_WIDTH_VAR}: ${cssNumber(SHORT_TABLE_RAIL_SHUT_PX)}px; }
  ${TABLE} .mtg-board[data-ask='shut'] { --ask-w: ${cssNumber(SHORT_TABLE_ASK_SHUT_REM)}rem; }
  ${TABLE} .mtg-board[data-ask='shut']:has(.mtg-play__pass[data-continue]) { --ask-w: 3.75rem; }
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-pod__life { font-size: var(--mtg-text-base); }
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-play__pass[data-continue] {
    font-size: 0.625rem; padding-inline: 6px;
  }
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-undo__label,
  ${TABLE} .mtg-ask-alert[data-slot='decision'] .mtg-ask-alert__eyebrow,
  ${TABLE} .mtg-ask-alert[data-slot='decision'] .mtg-ask-alert__detail { display: none; }
  ${TABLE} .mtg-ask-alert[data-slot='decision'] { padding-inline: 0; }
  ${TABLE} .mtg-ask-alert[data-slot='decision'] .mtg-ask-alert__button::before { content: '…' / ''; }
  ${TABLE} .mtg-ask-alert[data-slot='decision'] .mtg-ask-alert__button,
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-undo:not([data-armed='true']) { font-size: var(--mtg-text-lg); }
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-undo[data-armed='true'] {
    font-size: 0.6875rem; padding-inline: 2px;
  }
  ${TABLE} .mtg-board[data-ask='shut'] .mtg-priority__mana { display: none; }
  /* And a pause's alert on that strip says one word rather than two.

     \`./board/ask-flyout.ts\` draws the alert as two stacked words, and a pause's
     second word under a finger is \`Continue\`: 47px at \`--mtg-text-xs\`, which
     is the type floor, on a 48px strip. Measured at 844x390 it ran 3.5px past
     both edges of a 40px button. No padding fits it, so the strip says
     \`Paused\` (39.8px) and the flyout beside it, which opens itself for a pause
     under a finger, carries the sentence and the Continue. The button keeps
     its whole sentence as its name, so nothing is lost to a reader.

     The strip's own padding comes off and the button's goes to 2px, which is
     what gives \`Paused\` a 42px box to sit in. */
  ${TABLE} .mtg-ask-alert[data-slot='halt'] { padding-inline: 0; }
  ${TABLE} .mtg-ask-alert[data-slot='halt'] .mtg-ask-alert__button { padding-inline: 2px; }
  ${TABLE} .mtg-ask-alert[data-slot='halt'] .mtg-ask-alert__detail { display: none; }
  /* And the mana base stops being a 9px well you scroll to read.

     \`./board/lands.ts\`'s \`SHORT_TABLE_LAND_TILE_REM\` carries the measurement
     and the argument. Two declarations, and both are needed: \`./board/fit.ts\`
     caps the band at whatever the lane has left after the cards in play take
     their floor, which on a short table is single digits, and the tile inside it
     is a stated 3.5rem that the band centers rather than shrinks — so lifting
     the cap without shortening the tile spends 60px on five lands, and
     shortening the band without lifting the cap draws the middle third of each
     of them.

     \`max-height: none\` on the tile as well as on the band, and that one is not
     redundant: \`./board/fit.ts\` caps the tile at \`100%\` of the band, which is
     the circularity its own docblock warns about the moment the band stops
     having a stated height of its own. Left in, chrome-headless-shell settled a
     36px tile at 38 and the band scrolled by 2.

     With the cap off the band is \`flex: none\` and content-driven, so it takes
     the tile plus its 2px of padding and stops; the spells row above it keeps
     the rest and floors at \`./board/fit.ts\`'s \`MIN_SLOT_REM\`, which is what
     makes giving the band a fixed claim safe in this direction only.

     Restated at the same specificity as the declarations one file over, so this
     wins on order rather than on weight. */
  ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-lands { max-height: none; }
  ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'] {
    height: ${cssNumber(SHORT_TABLE_LAND_TILE_REM)}rem; max-height: none;
  }
  /* The crowded-lane padding \`./board/lands.ts\` drops is not this row's
     rule: here the band sits *beside* the spells row (\`flex-direction: row\`
     below) and stretches to the row's own height, so its own 2px of
     block padding costs it nothing the row needed back. Restated at the
     same selector as \`./board/lands.ts\`'s crowded rule, so this wins on
     order rather than on weight. */
  ${TABLE} .mtg-zone__body[data-layout='board'][data-crowded='true'] > .mtg-lands {
    padding-block: 2px;
  }
  @media (orientation: landscape) and (pointer: coarse) {
    ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-lands {
      padding-block: 4px; align-items: center;
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'] {
      --land-face-height: 3rem;
      --land-face-width: calc(var(--land-face-height) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)});
      height: var(--land-face-height);
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'][data-tapped] > .mtg-card[data-size='board'] {
      position: absolute; top: 50%; left: 50%; translate: -50% -50%;
      --card-w: min(var(--land-face-width), calc(100cqh * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
      width: var(--card-w); height: calc(var(--card-w) * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)}); max-height: 100%;
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'][data-tapped='true'] {
      height: 2.5rem;
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'][data-tapped='true'] > .mtg-card[data-size='board'] {
      --card-w: min(100cqh, calc(100cqw * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-slot='play'][data-tapped='true'] > .mtg-card[data-size='board'] .mtg-card__name {
      font-size: max(0.55rem, min(0.625rem, 15cqw));
    }
    ${TABLE} .mtg-lands > .mtg-slot[data-tapped='true'] > .mtg-slot__marks:has(> [data-mark^='targeted-']) {
      inset-block-start: calc(anchor(start) + 0.875rem);
    }
    ${TABLE} .mtg-lands > .mtg-slot:not([data-tapped='true']):has(> .mtg-slot__marks > [data-mark^='targeted-'])::after {
      inset: 50% auto auto 50%; translate: -50% -50%;
      width: calc(var(--land-face-width) + 4px); height: var(--land-face-height);
    }
    ${TABLE} .mtg-lands > .mtg-slot:not([data-tapped='true']) > .mtg-slot__marks:has(> [data-mark^='targeted-'] ~ [data-mark^='targeted-']) {
      column-gap: 0.25px;
    }
    ${TABLE} .mtg-lands > .mtg-slot:not([data-tapped='true']):has(> .mtg-slot__marks > [data-mark^='targeted-'] ~ [data-mark^='targeted-']) .mtg-card__mana {
      inset-inline-end: 1px;
    }
  }

  /* And the mana base moves *beside* the cards in play, not under them.

     \`mtg-aqxi.6\`, and it is the whole of what a landscape phone has that a
     laptop does not: width. Measured at 844x390 on the stated dense position,
     each seat's well was 738 x 106.4 and spent 40 of that height on a row of
     land tiles, leaving the spells row 48px — a 27.5 x 38.4 card, against the
     56 x 78.2 card the same screen drew in that player's hand. The row those
     cards sat in was 728px wide and they spanned 290 of it. So the seat was
     paying in the axis it had none of for something the axis beside it was
     throwing away, and the playtester's report of it was that the board was empty
     and the cards were unreadable, which are the same sentence.

     Side by side the whole of the well's inside height reaches both children:
     the row goes 48 to about 96 and its face roughly doubles on each axis, and
     the band keeps the stated tile it already had, vertically centered instead of
     stacked. Both children keep their own inline scroller, so a crowded seat
     spends width rather than pushing anything off the well.

     The band is \`flex: 0 1 auto\` against the row's \`1 1 auto\`: it asks for the
     width its tiles need and never more, every spare pixel in the well goes to
     the cards you are deciding with, and when the two together do not fit the
     band is the child that gives. The cap is the backstop for that last case —
     a mana base wide enough to reach it scrolls inside itself rather than
     pushing the permanents off the well. Measured at 844x390 with six lands a
     side, two of them tapped: the band asks for 373px of the well's 724 and the
     cap, at 434, does not bind. At half it would have — by 11px, clipping the
     sixth land rather than scrolling to it, which is why the number is not the
     one that reads fairest.

     The sticky bottom this replaces belonged to the column: it glued the band to
     the foot of the scrollport at the sizes where the lane was a few px short,
     so the overflow cost a card's bottom edge rather than the whole mana base
     (the playtester, 2026-08-22, "I'm still not seeing lands once I play them"). Off
     the height axis the band cannot be the thing that goes under the fold, so
     the rule that decided which child paid has nothing left to decide.

     The row's floor stays: \`./board/fit.ts\`'s \`SHORT_TABLE_SPELLS_MIN_REM\` is
     what keeps the row the child that gives on the *height* axis, which is still
     how the well and the lane above it settle.

     Restated at the same specificity as the declarations one file over, so this
     wins on order rather than on weight. */
  ${TABLE} .mtg-board__spells { min-height: ${cssNumber(SHORT_TABLE_SPELLS_MIN_REM)}rem; }
  ${TABLE} .mtg-zone__body[data-layout='board'] {
    display: flex; flex-direction: row; align-items: stretch; gap: var(--mtg-space-2);
  }
  ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-board__spells {
    flex: 1 1 auto; min-width: 0;
  }
  /* A second row is taller than a short phone's lane. Keep cards whole and
     let the player swipe sideways to the rest, independently of the lands. */
  @media (pointer: coarse) {
    ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-board__spells {
      flex-wrap: nowrap;
      overflow: auto hidden;
      overscroll-behavior-inline: contain;
      scrollbar-width: none;
      container-type: size;
    }
    ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-lands {
      overflow-y: hidden;
      scrollbar-width: none;
    }
    ${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells[data-crowded='true'] {
      /* Do not reserve the desktop's wrapped rows during combat. The single
         row's actual height, not the desktop legibility floor, bounds a face. */
      flex-basis: 0;
      min-height: 0;
      align-items: center;
      padding-block: 0;
    }
    ${playedPlace(`${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-board__spells[data-crowded='true']`)} {
      margin-block-end: 0;
    }
    ${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells[data-crowded='true'] > .mtg-attach[data-holds='true'] {
      --short-face-height: min(calc(var(--board-face-max) * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)}), max(0px, calc(90cqh - ${cssNumber(TRAY_BLOCK_CHROME_PX)}px)));
      --board-face: min(var(--board-face-max), calc(var(--short-face-height, 90cqh) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
      height: calc(var(--short-face-height) + ${cssNumber(TRAY_BLOCK_CHROME_PX)}px);
      min-height: 0;
      max-height: 100%;
    }
    /* Bound the width from the row height before deriving the card ratio.
       WebKit can draw the desktop floor through a percentage height cap.
       Set --board-face on both .mtg-attach[data-holds='true'] and > .mtg-slot so
       held attachments inside .mtg-attach__held inherit the same face size. */
    ${playedSlot(`${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells`)}:not([data-empty='true']),
    ${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells > .mtg-attach[data-holds='true'] {
      --board-face: min(var(--board-face-max), calc(var(--short-face-height, 90cqh) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
    }
    ${playedSlot(`${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells`)}:not([data-empty='true']) {
      min-width: 0;
      min-height: 0;
      width: var(--board-face);
      max-height: none;
    }
    ${playedSlot(`${TABLE} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells`)}[data-tapped='true']:not([data-empty='true']) {
      width: calc(var(--board-face) * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)});
    }
    ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-board__spells[data-crowded='true'] .mtg-slot[data-tapped='true'] > .mtg-slot__fan-name {
      display: none;
    }
    ${TABLE} .mtg-board__spells .mtg-slot[data-tapped='true']:has(> .mtg-slot__marks > [data-mark^='targeted-'] ~ [data-mark^='targeted-']) > .mtg-slot__marks {
      --target-fit: 1; align-content: flex-start;
    }
    ${TABLE} .mtg-board__spells .mtg-slot[data-tapped='true']:has(> .mtg-slot__marks > [data-mark^='targeted-'] ~ [data-mark^='targeted-']) .mtg-card__stats:has(> .mtg-card__pt) {
      inset: auto 6px 6px auto; translate: 50% 50%; rotate: -90deg;
    }
    ${TABLE} .mtg-board__spells .mtg-slot[data-tapped='true']:has(> .mtg-slot__marks > [data-mark^='targeted-'] ~ [data-mark^='targeted-']) .mtg-card__pt {
      font-size: 8px; line-height: 1; padding: 0 0.5px;
    }
    ${TABLE} .mtg-board__spells .mtg-slot[data-tapped='true']:has(> .mtg-slot__marks > [data-mark^='targeted-'] ~ [data-mark^='targeted-']) .mtg-card__corner {
      inset-block-start: 0;
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) {
      --target-gutter-width: 3.5rem;
      margin-inline-end: calc(var(--target-gutter-width) + var(--status-width, 0px) + var(--status-overhang, 0px) + 12px);
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter])::after { inset-inline: 0; }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) > .mtg-slot__status {
      inset-inline-start: calc(100% + var(--status-overhang) + var(--target-gutter-width) + 10px);
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) .mtg-card__corner {
      inset-inline: 2px auto;
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) .mtg-card__corner:has(.mtg-pip:nth-child(5)) {
      --compact-pip: 6.5px;
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) .mtg-card__corner:has(.mtg-pip:nth-child(5)) .mtg-cost {
      width: calc(2 * var(--compact-pip) + 1px); justify-content: flex-start;
    }
    ${TABLE} .mtg-board__spells .mtg-slot:has(> .mtg-slot__marks[data-target-gutter]) .mtg-card__corner:has(.mtg-pip:nth-child(5)) .mtg-pip {
      width: var(--compact-pip); height: var(--compact-pip); font-size: var(--compact-pip);
    }
    ${TABLE} .mtg-board__spells .mtg-slot > .mtg-slot__marks[data-target-gutter] {
      position-anchor: auto; inset: 50% auto auto calc(100% + var(--status-overhang, 0px) + 6px);
      translate: 0 -50%; width: var(--target-gutter-width, 3.5rem); max-width: none; max-height: 100%;
      padding-block: 2px; column-gap: 3px;
      overflow: auto; scrollbar-width: thin; overscroll-behavior: contain;
    }
    /* Held cards are art markers on the host; inspect them to read the full card. */
    ${TABLE} .mtg-board__spells .mtg-attach__held .mtg-card[data-size='board'] > [data-region='rules'] { display: none; }
  }
  ${TABLE} .mtg-zone__body[data-layout='board'] > .mtg-lands {
    position: static; flex: 0 1 auto; min-width: 0; max-width: ${cssNumber(SHORT_TABLE_BAND_MAX_SHARE)}%;
  }

  /* The ask column stops scrolling, because everything in it that was said
     twice stops being drawn.

     the playtester, 2026-08-22: "the life totals seem cut off and you shouldn't have
     to scroll on the left side to see available life totals and actions".
     Measured at 844x390 with the column open, it held 550px of content in 372:
     178px of scroll, with your own life number 47.63px under the bottom edge and
     the prompt squeezed to 50px of the 123 it wanted. \`./board/rail.ts\` makes
     the prompt the one flexible block in here and every other block \`flex:
     none\`, which is right, and it is why the deficit lands where it does: the
     fixed blocks came to 470px on their own, so the prompt was paying a debt it
     could not cover and the column scrolled for the rest.

     So the cut is made against the fixed blocks, and every one of these is a
     fact this column prints in two places rather than a fact it stops printing.

     \`.mtg-play-meta\` is "0 choices made", a tally of your own past clicks.
     27.84px.

     \`.mtg-pod__tags\` is Active and Priority as two words. \`./board/status.ts\`
     already draws the active seat's pod with an accent keyline
     (\`.mtg-pod[data-active='true']\`), and \`.mtg-priority\` two blocks down says
     whose priority it is in a sentence with the Pass button under it. 39.88px,
     and it is also the 6px this column clipped sideways in its *shut* state,
     where 59.22px of tag was drawn into a 48px strip.

     \`.mtg-pod__name\` is "You" and "Bot". The graveyard head directly under each
     pod is titled "your graveyard" and "Bot's graveyard", so the seat is named
     within 15px of itself either way, and the pod keeps the accessible name
     \`../board/SeatPod.ts\` gives it. 15.59px.

     \`.mtg-pod__chips\` stacks library over hand because the pod is a column you
     read down. Two numbers side by side is the same pair in half the height, and
     the pod is 97px wide here, which is room for both. 15.59px.

     **The dot between them comes off here, and \`flex-wrap\` goes back to
     \`nowrap\`.** \`./board/status.ts\` draws the pair as one centered sentence
     with a middle dot between the chips, which is the right drawing where the
     column is 176px wide; at 97px "hand 7 \u00B7 library 52" wants more row than
     there is and wraps, and the pod went 15.59px to 45.05 and took the whole
     column 35px past its scroller with it. Justified to the two ends of the pod
     the gap between them is the separator, so the dot is a third thing competing
     for the width it was drawn to organize.

     \`.mtg-prompt__explain\` restates \`.mtg-priority\`'s sentence inside the
     panel. It does not shorten the column — the prompt is the flexible block —
     but it is 75.38px of the prompt's own scroller, which is where the moves
     are.

     A pause panel keeps its \`.mtg-prompt__explain\`, because there it restates
     nothing: it is the sentence that says what the game paused on, and the
     panel is otherwise a title and Continue. */
  ${TABLE} .mtg-play-meta,
  ${TABLE} .mtg-board__pods .mtg-pod__tags,
  ${TABLE} .mtg-board__pods .mtg-pod__name,
  ${TABLE} .mtg-board__pods .mtg-prompt:not([data-beat]):not([data-result]) .mtg-prompt__explain { display: none; }
  ${TABLE} .mtg-board__pods .mtg-pod__chips {
    flex-flow: row nowrap; justify-content: space-between; gap: var(--mtg-space-1);
  }
  /* And the two gaps inside the row go with the one between them.

     \`./board/status.ts\` ellipsizes a chip's label so the row can shrink, which
     is the right last resort and a bad first one: an ellipsis eats three
     characters to save one, so a shortfall of a pixel costs a word. Measured on
     the replay board at 844x390, where the pod is 107px and the chips row is
     97.4: the pair wants 99.9px, is 2.5px over, and the 2.5px came out as
     \`Ha… 7\` and \`Libra… 53\` — both labels destroyed to save two and a half
     pixels of air. \`--mtg-space-2\` between the chips and 4px inside each is
     8px of gap on a row with 97 to spend; at \`--mtg-space-1\` and 2px the pair
     lays out at 87.9 and the words finish, with room for a library count that
     reaches three digits. The ellipsis stays, for the seat this does not save. */
  ${TABLE} .mtg-board__pods .mtg-pod__chip { gap: 2px; }
  ${TABLE} .mtg-board__pods .mtg-pod__chip + .mtg-pod__chip::before { content: none; }
  /* And the pod's own top and bottom margin halves, which is the last 6px and
     the only one of these that is not a duplicate.

     \`./board/status.ts\` pads the pod \`--mtg-space-2\` down the block axis and
     \`--mtg-space-1\` across it, which is 16px of a 63px block spent on air above
     and below two lines of type. Halved, the pod is the same two lines with the
     same keyline around them and the column stops scrolling at 844x390 with 10px
     to spare. The inline padding is untouched: that is the axis a 107px column
     is poor in, and the chips row is already using all of it. */
  ${TABLE} .mtg-board__pods > .mtg-pod { padding-block: var(--mtg-space-1); }
  /* And a closed pile is a line rather than a fingertip.

     \`../touch.ts\` floors \`.mtg-browser__head\` at 44px, and the two graveyards
     take 108px of a 372px column between them to say they are empty. The floor
     is spent on the axis the surface is poor in — that file argues exactly this
     when it narrows a strip to WCAG 2.5.8 AA's 24px and keeps the full 44 on the
     other axis. Here the poor axis is height and the head is the full width of
     the column, so the target is 107 x 24 rather than 107 x 44: over the AA
     minimum on both axes, and 40px back into the prompt.

     Only the closed one. An open pile is a list you press rows in
     (\`./board/browser.ts\`), and its rows keep the full floor.

     And an empty one stops saying so twice. \`../board/ZoneBrowser.ts\` draws
     "graveyard is empty" beside the count that is already 0, and in a 107px
     column the sentence takes the second half of the head's width, which pushes
     both it and the zone's own label onto two lines each: 37.69px of head for a
     pile with nothing in it. Spoken rather than removed, the way \`./base.ts\`
     hides a live region, because the sentence is the whole content of an empty
     zone for a reader and the count beside it is a bare numeral. Drawn, the head
     is one line of label and 21.7px shorter. */
  ${TABLE} .mtg-board__pods > .mtg-browser:not(:has(.mtg-browser__list)) .mtg-browser__head {
    min-height: ${cssNumber(WCAG_TARGET_PX)}px;
  }
  ${TABLE} .mtg-board__pods .mtg-zone__empty { ${SPOKEN_NOT_DRAWN} }

  /* And what the four cuts above bought goes to the move list, which is the
     other half of what she asked to stop scrolling for.

     Three declarations, and the first is the one that matters. \`./board/rail.ts\`
     makes the prompt the column's only flexible block, so it is the block every
     pixel freed above lands in: 50px at 844x390 before any of this, 60 after the
     cuts, 80 with the disclosure below, against a panel that wants 123.

     The disclosure takes \`../touch.ts\`'s WCAG floor on the axis this table is
     poor in, which is the trade that file already makes for a narrowed strip and
     the one \`./board/rail.ts\` makes for the shut rail. Open, the toggle is the
     full 107px width of the column, so 107 x 24 clears 2.5.8 AA on both axes and
     hands 20px to the moves. Shut, it is a 48px strip and the column has room to
     spare, so it keeps the full 44.

     The panel's head goes from a stack to a line: "Priority" over "10 legal" is
     42.88px of a 390px screen for six words, and side by side it is 26.9. And
     \`../views.ts\` floors the panel's body at 5rem, which on a panel this short
     is 80px of content inside 53px of box — the floor was written for a window
     with room and here it only moves the clipping from the scroller's bottom to
     the panel's. Zeroed, the body is exactly the panel less its head and the
     moves scroll inside it, which is what the scroller is for.

     What that leaves at the smallest phone: a panel that is 75px and wants 75,
     so nothing in it is cut off, over a scroller 46.97px deep — room for a whole
     44px move, with the other nine a scroll of the panel away rather than a
     scroll of the whole column. At 932x430 the scroller is 86.97. That is the
     criterion \`./board/rail.ts\` states for the opened-pile floor one file
     over, arrived at from the other side. */
  ${TABLE} .mtg-board[data-ask='open'] .mtg-ask__toggle {
    min-height: ${cssNumber(WCAG_TARGET_PX)}px;
  }
  ${TABLE} .mtg-board__pods > .mtg-prompt > .mtg-panel__head {
    flex-direction: row; align-items: baseline; justify-content: space-between;
    gap: var(--mtg-space-2); padding-inline: var(--mtg-space-2);
  }
  ${TABLE} .mtg-board__pods > .mtg-prompt > .mtg-panel__head > .mtg-panel__note {
    flex: none; white-space: nowrap;
  }
  ${TABLE} .mtg-board__pods > .mtg-prompt > .mtg-panel__head > .mtg-panel__title {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  /* A pause panel's title has no note beside it to make room for, so it wraps
     rather than ellipsizing: at 844x390 the 132px column cut "Attackers
     declared" after its fifth letter of the second word. */
  ${TABLE} .mtg-board__pods > .mtg-prompt[data-beat] > .mtg-panel__head > .mtg-panel__title {
    white-space: normal;
  }
  ${TABLE} .mtg-board__pods > .mtg-prompt > .mtg-panel__body { min-height: 0; }

  @media (orientation: landscape) and (pointer: coarse) {
    /* Keep a full touch target and one complete move by taking the extra
       height from the gaps and prompt heading, not from either control. */
    ${PLAY} .mtg-board[data-ask='open'] .mtg-ask__toggle {
      min-height: ${cssNumber(TOUCH_TARGET_PX)}px;
    }
    ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods { row-gap: 2px; }
    ${PLAY} .mtg-board__pods > .mtg-prompt:not([data-beat]) > .mtg-panel__head { padding-block: 1px; }
  }

  /* The zoom panel, sized to the screen it is drawn on rather than to a number.

     the playtester, 2026-08-22: "when you click a card you should be able to see the
     full version of its card text". \`../card.ts\` gives the tap its trigger back;
     this is the other half, because on this table the panel it opens did not fit.
     \`ZOOM_FACE_WIDTH_REM\` is 20rem, and a card face is trimmed
     ${cssNumber(CARD_TRIM_MM.width)} by ${cssNumber(CARD_TRIM_MM.height)}, so the
     face is 320 x 447px on a viewport 390px tall: the rules box, which is the
     whole reason the panel exists, was the part under the fold.

     Derived from the viewport rather than tiered, so it is right at 390, at 430
     and at whatever the next phone is, and \`min()\` so it only ever shrinks —
     a tall narrow window is still a 20rem face. The inset is counted twice
     because the panel is pinned one \`--mtg-space-4\` off the bottom and the same
     margin above it is what keeps it from reading as clipped. At 844x390 that
     settles a 256px face, which is a third of the width it is drawn over and
     the first time the whole card has been on the screen.

     **20rem was derived, so shrinking it has to answer the derivation.**
     \`../card.ts\` picks it as the width at which the zoom's rules box, set at
     step 0, holds what a 15.25rem face holds at the fit ladder's floor. Measured
     at 844x390 the capped face's box is 236.28 x 113.45px at 13px, which is 6.02
     lines of 37.9 characters, or 228; the floor case it has to cover is 196 x
     82.9px at 10.1px, 5.65 lines of 40.5, or 229. So the smallest phone this
     runs on meets the requirement to within a character, and every larger one
     clears it — 932x430 settles a 262.92 x 133.95px box, which is 300. The
     panel got smaller and the text in it did not, because what was actually
     lost at 20rem was the bottom 73px of the card.

     No \`${'$'}{TABLE}\` on it, unlike everything above: a zoom panel is a card face
     wherever it is drawn, and a window this short cannot hold a 447px one on
     any route. That leaves it at the same weight as the declaration in
     \`../card.ts\`, so it wins on this file being last in \`./index.ts\` rather
     than on specificity, which is the same bargain the rest of this block
     makes. */
  .mtg-zoom > .mtg-card {
    --card-w: min(
      ${cssNumber(ZOOM_FACE_WIDTH_REM)}rem,
      calc(
        (
          100dvh - 2 * var(--mtg-space-4) - env(safe-area-inset-top, 0px) -
            env(safe-area-inset-bottom, 0px)
        ) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}
      )
    );
  }
}
@media ${SHORT_VIEWPORT_QUERY}, (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} and (orientation: portrait) and (pointer: coarse) {
  ${TABLE} .mtg-board__side[data-side-panel='true'] > .mtg-command:not([data-collapsed='true']) {
    min-height: calc(${SHORT_COMMAND_FACE_HEIGHT} + 2 * var(--mtg-space-2));
  }
  ${TABLE} .mtg-board__side[data-side-panel='true'] > .mtg-command[data-collapsed='true'] {
    min-height: 0;
  }
  ${TABLE} .mtg-command:not([data-collapsed='true']) > .mtg-zone {
    min-height: calc(${SHORT_COMMAND_FACE_HEIGHT} + 2 * var(--mtg-space-2));
  }
  ${TABLE} .mtg-command .mtg-zone:not([data-empty='true']) > .mtg-zone__head {
    position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
  ${TABLE} .mtg-command .mtg-zone__body { flex-direction: row; flex-wrap: wrap; align-items: center; overflow-x: hidden; overflow-y: auto; }
  ${TABLE} .mtg-command__entry { flex-direction: row; align-items: center; min-width: 0; max-width: 100%; }
  ${TABLE} .mtg-command__ledger { flex: 1 1 0; min-width: 0; align-items: flex-start; text-align: start; }
  ${TABLE} .mtg-command__casts, ${TABLE} .mtg-command__cost { white-space: normal; overflow-wrap: anywhere; }
  ${TABLE} .mtg-command .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    flex: none; min-width: 0; min-height: 0; aspect-ratio: auto;
    width: ${cssNumber(SHORT_COMMAND_FACE_MIN_REM)}rem;
    height: ${SHORT_COMMAND_FACE_HEIGHT};
    max-width: none; max-height: none;
  }
}
@media ${SHORT_VIEWPORT_QUERY} and (pointer: coarse),
       (max-width: ${String(PHONE_MAX_REM)}rem) and (orientation: portrait) and (pointer: coarse) {
  /* An attached group fits the same row cap as its bare neighbors. Keep
     --board-face derived explicitly on the tray so both host and held slots
     inherit non-zero pixel dimensions in WebKit as well as Chromium, with an
     accented keyline so enchanted/equipped hosts read at a glance. */
  ${TABLE} .mtg-board .mtg-board__side[data-seat] .mtg-board__spells > .mtg-attach[data-holds='true'] {
    height: min(
      calc(var(--board-face) * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)} + ${cssNumber(TRAY_BLOCK_CHROME_PX)}px),
      100%
    );
    min-height: 0; max-height: 100%;
    align-self: center; align-items: stretch; gap: 3px;
    padding: 2px;
    border: 1px solid color-mix(in oklab, var(--mtg-ready) 58%, var(--mtg-line-strong));
    border-radius: var(--mtg-radius-md);
    background: color-mix(in oklab, var(--mtg-surface-inset) 88%, transparent);
  }
  ${TABLE} .mtg-board__spells > .mtg-attach[data-holds='true'] > .mtg-attach__link { display: none; }
  ${TABLE} .mtg-board__spells .mtg-attach__held { display: contents; }
  ${TABLE} .mtg-board__spells .mtg-attach__held > .mtg-slot[data-slot='play'] {
    flex: none;
    width: calc(var(--board-face) * 0.78);
    height: min(
      calc(var(--board-face) * 0.78 * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)}),
      86cqh
    );
    max-height: 92%;
    aspect-ratio: ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)};
    min-width: 0; min-height: 0;
    align-self: flex-end;
  }
  ${TABLE} .mtg-board__side[data-seat] .mtg-board__spells > .mtg-attach[data-holds='true'] > .mtg-slot[data-slot='play']:not([data-tapped='true']) {
    flex: none;
    width: var(--board-face);
    height: 100%;
    aspect-ratio: ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)};
    min-width: 0; min-height: 0;
  }
  ${TABLE} .mtg-board__spells > .mtg-attach[data-holds='true'] > .mtg-slot { z-index: 1; }
  ${TABLE} .mtg-board__spells .mtg-attach__held .mtg-card[data-size='board'] > :is([data-region='footer'], [data-region='rules']),
  ${TABLE} .mtg-combat__entry > .mtg-attach[data-holds='true'] .mtg-attach__held .mtg-card[data-size='board'] > :is([data-region='footer'], [data-region='rules']) {
    display: none;
  }
  ${TABLE} .mtg-combat__entry > .mtg-attach[data-holds='true'] {
    height: 100%; min-height: 0; align-items: stretch; gap: 3px; padding: 2px;
    border: 1px solid color-mix(in oklab, var(--mtg-ready) 58%, var(--mtg-line-strong));
    border-radius: var(--mtg-radius-md);
  }
  ${TABLE} .mtg-combat__entry > .mtg-attach[data-holds='true'] > .mtg-attach__link { display: none; }
  ${TABLE} .mtg-combat__entry > .mtg-attach[data-holds='true'] > .mtg-attach__held { display: contents; }
  ${TABLE} .mtg-combat__entry > .mtg-attach[data-holds='true'] .mtg-attach__held > .mtg-slot[data-slot='play'] {
    flex: none; width: auto; height: 78%; min-height: 0; min-width: 2.25rem;
    aspect-ratio: ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)};
    align-self: flex-end;
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and (orientation: portrait) and (pointer: coarse) {
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__head[data-head='hand'] { flex-direction: row; }
  ${PLAY} .mtg-board__spells {
    min-height: ${cssNumber(SHORT_TABLE_SPELLS_MIN_REM)}rem;
    flex-wrap: nowrap; overflow: auto hidden; overscroll-behavior-inline: contain;
  }
  /* The single swiping row does not need the desktop reserve for wrapped fans. */
  ${PLAY} .mtg-board__spells[data-crowded='true'] { padding-block-end: var(--mtg-space-1); }
  ${playedPlace(`${PLAY} .mtg-board__spells[data-crowded='true']`)} { margin-block-end: 0; }
  ${playedSlot(`${PLAY} .mtg-board__spells[data-crowded='true']`)}:not([data-empty='true']) {
    min-height: 0; max-height: ${cssNumber(BOARD_FACE_MAX_SHARE)}%;
  }
  ${PLAY} .mtg-board__spells[data-crowded='true'] .mtg-slot__fan-name { display: none; }
  ${PLAY} .mtg-board__spells .mtg-card[data-size='board'] .mtg-card__name {
    overflow-wrap: normal; -webkit-line-clamp: 2;
  }
}
@media ${SHORT_RAIL_TABLE_QUERY} {
  ${TABLE} .mtg-board__lanes { anchor-scope: --flyout-steps; }
  ${TABLE} .mtg-phasebar { anchor-name: --flyout-steps; }
  ${TABLE} .mtg-ask-flyout {
    position-anchor: --flyout-steps;
    inset-block-end: calc(anchor(top) + 6px);
    max-block-size: ${cssNumber(SHORT_TABLE_FLYOUT_MAX_PERCENT)}%;
  }
  ${PLAY} .mtg-ask-flyout:has(.mtg-prompt__foot) { inset-block-start: auto; }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (pointer: coarse) {
  ${TABLE} .mtg-board[data-rail='open'] {
    position: relative;
    --info-overlap: calc(var(${RAIL_WIDTH_VAR}) - ${cssNumber(SHORT_TABLE_RAIL_SHUT_PX)}px);
    grid-template-columns: var(--ask-w) minmax(0, 1fr) ${cssNumber(SHORT_TABLE_RAIL_SHUT_PX)}px;
  }
  ${TABLE} .mtg-board[data-rail='open'] > .mtg-board__rail {
    position: absolute; z-index: 40; inset-block: var(--mtg-space-1); inset-inline-end: var(--mtg-space-1);
    width: var(${RAIL_WIDTH_VAR}); max-width: 50%; background: var(--mtg-surface-rail);
    border-inline-start: 1px solid var(--mtg-line); box-shadow: var(--mtg-shadow-table);
  }
  ${TABLE} .mtg-board[data-rail='open'] .mtg-beat { inset-inline-end: var(--info-overlap); }
  ${TABLE} .mtg-board[data-rail='open'] .mtg-board__divider[data-combat='false'][data-has-beat='true'] .mtg-stack-seam,
  ${TABLE} .mtg-board[data-rail='open'] .mtg-board__divider[data-combat='true'][data-has-beat='true'] {
    padding-inline-end: calc(${cssNumber(BEAT_SEAM_CLEARANCE_REM)}rem + var(--info-overlap));
  }
  ${TABLE} .mtg-ask-flyout { width: min(${cssNumber(SHORT_TABLE_FLYOUT_WIDTH_REM)}rem, 100%); }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (pointer: coarse),
       (max-width: ${String(PHONE_MAX_REM)}rem) and ${TALL_VIEWPORT_QUERY} and (orientation: portrait) and (pointer: coarse) {
  /* A phone's fitted board gives the prompt less height. Group moves across
     when they fit instead of hiding payment sources down a single column. */
  ${TABLE} .mtg-ask-flyout .mtg-choices__group { flex-direction: row; flex-wrap: wrap; }
  ${TABLE} .mtg-ask-flyout .mtg-choices__group > .mtg-choices__group-title { flex: 1 0 100%; }
  ${TABLE} .mtg-ask-flyout .mtg-choices__group > .mtg-choices__run { flex: 1 1 min(${cssNumber(SHORT_TABLE_FLYOUT_MOVE_REM)}rem, 100%); }
  ${TABLE} .mtg-ask-flyout .mtg-choices--searchable .mtg-choices__group > .mtg-choices__run {
    flex: 1 1 min(9.5rem, 100%);
  }
}
@media ${SHORT_VIEWPORT_QUERY} and (pointer: coarse),
       (max-width: ${String(PHONE_MAX_REM)}rem) and (pointer: coarse) {
  /* Keep at least a full row of touch-sized moves visible without scrolling inside compact flyouts. */
  ${TABLE} .mtg-ask-flyout .mtg-prompt:not([data-beat]):not([data-result]) > .mtg-panel__body > .mtg-prompt__explain {
    display: none;
  }
  ${TABLE} .mtg-ask-flyout .mtg-choices-searchable { gap: var(--mtg-space-1); }
  ${TABLE} .mtg-ask-flyout .mtg-choices__search {
    position: static; padding-bottom: var(--mtg-space-1);
  }
  ${TABLE} .mtg-ask-flyout .mtg-choices__group { gap: var(--mtg-space-1); }
  ${TABLE} .mtg-ask-flyout .mtg-choices__group-title { padding-bottom: 2px; line-height: 1.2; }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (orientation: landscape) {
  ${PLAY} .mtg-phasebar__text:has(+ .mtg-phasebar__compact) { display: none; }
  ${PLAY} .mtg-phasebar__compact { display: inline; }
  ${PLAY} .mtg-phasebar__node { padding-inline: 0; font-size: 0.5625rem; line-height: 1; }
  ${PLAY} .mtg-phasebar__name { line-height: 1; }
  ${PLAY} .mtg-phasebar__beat { display: none; }
  ${PLAY} .mtg-phasebar__name:has(> .mtg-phasebar__beat) {
    text-decoration: underline dotted var(--mtg-pending); text-underline-offset: 2px;
  }
  ${PLAY} .mtg-phasebar__pip { font-size: 0.3125rem; }
}
@media (pointer: coarse) and (orientation: portrait) {
  ${PLAY} .mtg-zone__body[data-layout='board'] > .mtg-lands { padding-block-end: 8px; }
}
@media (orientation: landscape) and (pointer: coarse) {
  ${PLAY} .mtg-board__lanes[data-has-stack='true'] {
    --stack-panel-w: clamp(208px, 28vw, 256px);
    position: relative;
    padding-inline-start: calc(var(--stack-panel-w) + var(--mtg-space-2));
  }
  ${PLAY} .mtg-board__lanes > .mtg-board__divider[data-has-stack='true'],
  ${PLAY} .mtg-board__lanes > .mtg-board__divider[data-combat='true'][data-has-entries='true'][data-has-stack='true'] {
    position: static; container-type: normal; overflow: visible;
  }
  ${PLAY} .mtg-board__lanes > .mtg-board__divider[data-combat] .mtg-stack-seam {
    --stack-thumb-height: min(112px, 30dvh);
    position: absolute; inset-block: 0; inset-inline-start: 0; z-index: 10;
    inline-size: var(--stack-panel-w); max-block-size: 100%; overflow: hidden;
    flex-direction: column; align-items: stretch; justify-content: flex-start;
    gap: 6px; padding: 6px;
    background: var(--mtg-surface-rail);
    border: 1px solid var(--mtg-line-strong);
    border-radius: var(--mtg-radius-md);
  }
  ${PLAY} .mtg-board__lanes .mtg-stack-seam:has(.mtg-stack__resolve) { padding: 6px; }
  ${PLAY} .mtg-board__lanes .mtg-stack {
    flex: 1 1 auto; height: auto; min-height: 0;
    flex-direction: column; overflow-y: auto; overflow-x: hidden;
    gap: 6px; padding: 0;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__entry {
    flex-direction: column; align-items: stretch;
    width: 100%; height: auto; gap: 4px; padding: 6px;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__thumb {
    align-self: center;
    overflow: visible;
    margin-block-end: 4px;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__thumb > .mtg-card {
    height: auto;
    min-height: var(--stack-thumb-height);
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__thumb > .mtg-card[data-size='full'] > .mtg-card__stats:has(> .mtg-card__pt) {
    inset-block-end: max(2px, var(--pad));
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__emblem {
    max-height: none; font-size: var(--mtg-text-xs); line-height: 1.35;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__meta {
    width: 100%; height: auto; min-height: 0; overflow: visible;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__who,
  ${PLAY} .mtg-board__lanes .mtg-stack__mode,
  ${PLAY} .mtg-board__lanes .mtg-stack__target {
    white-space: normal; overflow: visible; text-overflow: clip;
  }
  ${PLAY} .mtg-board__lanes .mtg-stack__resolve {
    position: sticky; inset-block-end: 0; inset-inline: auto; transform: none; z-index: 2;
    flex: none; width: 100%; max-width: none; min-height: 44px;
    font-weight: 700;
  }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (orientation: landscape) and (pointer: coarse) {
  ${PLAY} .mtg-board {
    --play-reading-height: min(280px, calc(100dvh - 10rem));
    --hand-face-cap: 2.75rem;
  }
  ${PLAY} .mtg-board[data-combat='true'] {
    --hand-face-cap: 2.125rem;
  }
  ${PLAY} .mtg-board__divider[data-combat='true']:not([data-has-entries='true']) {
    padding-block: 2px;
  }
  ${PLAY} .mtg-board__divider[data-combat='true'][data-has-entries='true'] {
    height: clamp(3.25rem, 22%, 4.25rem);
  }
  ${PLAY} .mtg-board__divider[data-combat='true'] .mtg-combat__entry[data-state='staged'] {
    height: 86%;
  }
  ${PLAY} .mtg-board__divider[data-combat='true'] .mtg-combat__entry .mtg-slot {
    min-height: 0; min-width: 2.625rem; height: 100%;
  }
  ${PLAY} .mtg-board__divider[data-combat='true'] .mtg-combat__entry .mtg-slot[data-tapped='true'] {
    min-width: 3.5rem;
  }
  ${PLAY} .mtg-board__divider[data-combat='true'] .mtg-combat__button {
    min-height: 36px; padding: 2px 12px; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] {
    padding: 3px 6px;
  }
  ${PLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] > .mtg-zone__body[data-layout='board'] {
    padding-block: 0; height: 100%;
  }
  ${PLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] > .mtg-zone__body[data-layout='board'] > .mtg-board__spells {
    min-height: 0; height: 100%; align-self: stretch; padding-block: 2px;
  }
  ${PLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] > .mtg-zone__body[data-layout='board'] > .mtg-lands > .mtg-slot[data-slot='play'] {
    max-height: calc(100% - 4px);
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] {
    anchor-name: --landscape-hand;
    padding: 2px 4px;
  }
  ${PLAY} .mtg-board__side[data-seat='you'][data-has-avatar-action='true'] > .mtg-zone[data-tone='rail'] {
    padding-inline-end: 8.25rem;
  }
  ${PLAY} .mtg-avatar-action {
    inset-inline-end: 50px; inset-block-end: 10px;
    min-inline-size: 4.75rem; min-block-size: 44px; padding: 6px 10px;
    font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-combat='true'] .mtg-avatar-action[data-ready='false'] {
    display: none;
  }
  ${PLAY} .mtg-board[data-combat='true'] .mtg-avatar-action[data-ready='true'] {
    inset-block-end: 4px; min-block-size: 36px;
  }
  .mtg-play[data-hand='shut'] .mtg-avatar-action[data-ready='true'] {
    inset-block-end: 2px; min-block-size: 24px; padding: 1px 10px; font-size: 0.6875rem;
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-phasebar {
    padding-block: 1px; margin-block: 0;
  }
  /* Let battlefield permanents claim the height freed by the compact hand tray. */
  ${playedSlot(`${PLAY} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells`)}:not([data-empty='true']),
  ${PLAY} .mtg-board > .mtg-board__lanes .mtg-board__side[data-seat] > .mtg-zone > .mtg-zone__body[data-layout='board'] > .mtg-board__spells > .mtg-attach[data-holds='true'] {
    --board-face-max: 5.5rem;
    --board-face: min(var(--board-face-max), calc(90cqh * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)}));
  }
  /* Center a fitting hand without scrolling its first card out of reach on overflow. */
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    justify-content: safe center;
  }
  /* Empty opening-hand slots must not pull the actual cards off center. */
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body:has(> .mtg-slot[data-slot='hand']:not([data-empty='true'])) > .mtg-slot[data-slot='hand'][data-empty='true'] {
    display: none;
  }
  /* Spend the column gap on the battlefield, not on empty space beside the controls. */
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] { column-gap: var(--mtg-space-1); }
  @supports (bottom: anchor(--landscape-hand top)) {
    ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] {
      anchor-scope: --landscape-hand;
    }
    ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] > .mtg-board__lanes {
      grid-column: 2;
    }
    /* Keep controls above the hand and its tray aligned with the battlefield. */
    ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] > .mtg-board__pods {
      position: absolute;
      inset-block-start: var(--table-safe-top, var(--mtg-space-1));
      inset-block-end: calc(anchor(--landscape-hand top, 0px) + var(--mtg-space-1));
      inset-inline-start: var(--table-safe-left);
      inline-size: var(--ask-w);
    }
    ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] > .mtg-board__pods:has(> .mtg-pod-controls) {
      inset-block-end: max(var(--mtg-space-1), env(safe-area-inset-bottom));
    }
  }
  /* The strip is also the width of the Pass and disclosure touch targets. */
  ${PLAY} .mtg-board[data-ask='shut'] { --ask-w: ${cssNumber(TOUCH_TARGET_PX)}px; }
  /* Keep the only way out of a game pause readable at the existing type size. */
  ${PLAY} .mtg-board[data-ask='shut']:has(.mtg-play__pass[data-continue]) {
    --ask-w: 3.75rem;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod { padding-inline: 1px; max-width: 100%; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod:not(button) {
    align-self: center; width: fit-content; padding-inline: var(--mtg-space-2);
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__life { font-size: var(--mtg-text-xs); }
  /* WebKit can extend the read-only life pod below its scrolling column.
     Keep it visible when the column has no extra zones/controls, but always
     contain scrolling once graveyards, exile, counters, mana, or interactive
     pods populate so the left strip never pushes the whole page into a scroll. */
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='shut'] > .mtg-board__pods:not(:has(> button.mtg-pod, .mtg-pod__counters, .mtg-status__mana, > .mtg-browser:has(> button.mtg-browser__head), > .mtg-pod-controls)) {
    overflow: visible;
  }
  /* Keep the touch floor with clear separation between Pass and Undo. */
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority { gap: 8px; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority .mtg-play__pass,
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority .mtg-undo {
    padding-block: 0;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority .mtg-play__pass-turn {
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; padding: 4px 2px;
    white-space: normal; line-height: 1.1; font-size: var(--mtg-text-xs); text-align: center;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-priority:has(> .mtg-undo) {
    display: grid; grid-template-columns: minmax(0, 1fr) ${cssNumber(TOUCH_TARGET_PX)}px;
    grid-auto-flow: dense;
    padding-inline-end: var(--mtg-space-2);
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-priority .mtg-play__pass-turn {
    grid-column: 1 / -1;
    white-space: normal; line-height: 1.1; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-priority:has(.mtg-play__pass[data-continue]) {
    grid-template-columns: minmax(0, 1fr); padding-inline-end: 0;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-priority > :is(p, span, .mtg-priority__dock, .mtg-priority__note-slot) {
    grid-column: 1 / -1;
  }
  ${PLAY} .mtg-board__pods .mtg-prompt__foot .mtg-choice {
    flex: none; block-size: auto;
  }
  ${PLAY} .mtg-prompt__foot .mtg-choice__label {
    flex: none; line-height: 1.4; padding-block: 2px;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask__toggle,
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle {
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px;
    padding: 0; background: transparent; border-color: transparent;
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle {
    background: var(--mtg-surface-rail); border-color: var(--mtg-line);
    padding-inline: 6px; min-width: 44px; width: auto;
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle .mtg-rail__chevron { display: none; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle::after {
    content: 'Log'; font-size: var(--mtg-text-xs); font-weight: 500;
  }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout {
    inset-block-start: auto;
    inset-block-end: calc(anchor(top) + var(--mtg-space-2));
    inset-inline: 0;
    margin-inline: auto;
    width: min(32rem, calc(100% - 2 * var(--mtg-space-2)));
    max-inline-size: min(32rem, calc(100% - 2 * var(--mtg-space-2)));
    block-size: auto;
    min-block-size: 0;
    max-block-size: none;
    box-shadow: var(--mtg-shadow-card);
  }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout > .mtg-prompt {
    flex: none;
    block-size: auto;
    min-block-size: 0;
    grid-template-rows: auto auto auto;
  }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout :is(.mtg-panel__head, .mtg-prompt__head) {
    padding-block: 4px;
  }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout :is(.mtg-panel__body, .mtg-prompt__body) {
    flex: none;
    min-height: 0;
    padding-block: 4px;
    background: none;
  }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout .mtg-prompt__explain { margin-bottom: 0; }
  ${PLAY} .mtg-play[data-opening-hand='true'] .mtg-ask-flyout .mtg-prompt__foot { padding-block: 4px; }
  ${PLAY} .mtg-card[data-phone-face='hand'] .mtg-card__name {
    font-size: 0.625rem; letter-spacing: -0.015em;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask__chevron,
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__chevron { font-size: var(--mtg-text-xs); }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask-alert[data-slot='halt'] .mtg-ask-alert__eyebrow {
    display: none;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask-alert[data-slot='halt'] .mtg-ask-alert__button::before {
    content: 'Ⅱ' / '';
  }
  /* A collapsed disclosure occupies only the upper corner, not a full-height track. */
  ${PLAY} .mtg-board[data-rail='shut'] {
    position: relative;
    grid-template-columns: var(--ask-w) minmax(0, 1fr);
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods {
    gap: 2px; min-height: 0; overflow-y: auto; scrollbar-width: none;
  }
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='open'] .mtg-pod-controls {
    gap: 2px;
  }
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='open'] .mtg-ask-alert__button,
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='open'] .mtg-play__pass[data-continue],
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='open'] .mtg-play-menu,
  ${PLAY} .mtg-board[data-ask='shut'][data-rail='open'] .mtg-pod-controls > .mtg-hand-toggle {
    min-height: 36px;
  }
  ${PLAY} .mtg-board[data-rail='open'] {
    --info-overlap: 0px;
    column-gap: var(--mtg-space-1);
    grid-template-columns: var(--ask-w) minmax(0, 1fr) min(33%, 236px);
  }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail {
    position: relative; width: auto; min-width: 0; max-width: none;
    min-height: 0; max-height: 100%; overflow: hidden;
    box-shadow: none;
  }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail > .mtg-rail__head {
    padding: 0 0 2px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__toggle {
    min-height: 34px; padding-block: 4px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail-avatars {
    gap: 4px; margin-block-end: 2px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-avatar > .mtg-zone {
    padding: 4px; gap: 2px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-avatar[data-compact] .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    height: 3.75rem; max-height: 3.75rem;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail--play {
    min-height: 0; height: 100%;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__tab {
    min-block-size: 30px; padding-block: 4px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail-game {
    padding: 6px; gap: 6px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail-game .mtg-btn {
    min-height: 38px; padding-block: 6px;
  }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail {
    position: absolute; z-index: 2;
    inset-inline-end: var(--table-safe-right);
    inset-block-start: var(--mtg-space-1);
    width: ${cssNumber(TOUCH_TARGET_PX)}px;
  }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head { padding: 0; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-target-bar,
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-combat__controls {
    margin-inline-end: calc(${cssNumber(TOUCH_TARGET_PX)}px + var(--mtg-space-1));
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-board__side[data-seat='opponent']:not([data-command-zone='true']) > .mtg-zone {
    padding-inline-end: calc(var(--mtg-space-2) + ${cssNumber(TOUCH_TARGET_PX)}px);
  }
  .mtg-play:not([data-command='shut']) .mtg-board__side[data-command-zone='true'] {
    --side-panel-width: min(10.75rem, 24vw);
  }
  ${PLAY} .mtg-command:not([data-collapsed='true']) > .mtg-command__toggle {
    min-inline-size: 28px; min-block-size: 28px; padding: 2px 6px;
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-board__side[data-seat='opponent'] > .mtg-command:not([data-collapsed='true']) > .mtg-command__toggle {
    inset-block-start: auto; inset-block-end: 4px; inset-inline-end: 4px;
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-board__side[data-seat='opponent'] > .mtg-command[data-collapsed='true']:has(> .mtg-command__toggle) {
    padding-block-start: calc(${cssNumber(TOUCH_TARGET_PX)}px + var(--mtg-space-1));
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail']:not(:has(.mtg-slot[data-slot='hand']:not([data-empty='true']))) {
    flex: none; min-height: 24px; height: 24px;
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail']:not(:has(.mtg-slot[data-slot='hand']:not([data-empty='true']))) > .mtg-zone__body {
    display: none;
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and ${SHORT_VIEWPORT_QUERY} and (orientation: portrait) and (pointer: coarse) {
  /* Landscape puts the label beside the hand. In portrait that costs a card. */
  ${TABLE} .mtg-board[data-ask][data-rail] .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__head {
    position: absolute; inset-block-start: 0; inset-inline-start: var(--mtg-space-2);
    translate: 0 -50%; z-index: 1;
    inline-size: auto; max-inline-size: none;
  }
}
@media (max-width: 48rem) {
  ${PLAY} .mtg-board .mtg-phasebar {
    display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0;
  }
  ${PLAY} .mtg-board .mtg-phasebar__steps { display: contents; }
  ${PLAY} .mtg-board .mtg-phasebar__nodes {
    display: flex; grid-column: 1 / -1; grid-row: 2;
    flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 0;
    overscroll-behavior-inline: contain; scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 95%, transparent 100%);
    mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 95%, transparent 100%);
    padding-inline-end: 16px;
  }
  ${PLAY} .mtg-board .mtg-phasebar__nodes::-webkit-scrollbar { display: none; }
  ${PLAY} .mtg-board .mtg-phasebar__controls { grid-column: 2; grid-row: 1; justify-self: end; }
  ${PLAY} .mtg-board .mtg-phasebar__node {
    display: flex; flex-direction: column;
    flex: 0 0 auto; max-inline-size: 3.125rem; min-width: ${String(WCAG_TARGET_PX)}px; min-height: ${String(WCAG_TARGET_PX)}px; padding: 0 2px; font-size: 0.5625rem; line-height: 1; text-align: center;
  }
  ${PLAY} .mtg-board .mtg-phasebar__pip { font-size: 0.3125rem; }
  ${PLAY} .mtg-board .mtg-phasebar__beat { display: none; }
  ${PLAY} .mtg-board .mtg-phasebar__name:has(> .mtg-phasebar__beat) {
    text-decoration: underline dotted var(--mtg-pending); text-underline-offset: 2px;
  }
  ${PLAY} .mtg-board .mtg-phasebar :is(.mtg-phasebar__beats, .mtg-phasebar__pace, .mtg-turnstops__head) { min-height: ${String(WCAG_TARGET_PX)}px; }
  ${PLAY} .mtg-board .mtg-phasebar__text { white-space: normal; }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (orientation: landscape) {
  ${PLAY} .mtg-board .mtg-phasebar { display: flex; }
  ${PLAY} .mtg-board .mtg-phasebar__steps { display: flex; min-width: 0; }
  ${PLAY} .mtg-board .mtg-phasebar__nodes {
    display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: 1px;
  }
  ${PLAY} .mtg-board .mtg-phasebar__nodes::-webkit-scrollbar { display: none; }
  ${PLAY} .mtg-board .mtg-phasebar__node { flex: 1 0 max-content; max-inline-size: none; padding-inline: 3px; }
  ${PLAY} .mtg-board .mtg-phasebar__controls { padding-left: 2px; gap: 2px; }
}
${PLAY} .mtg-play-menu { display: none; }
${PLAY} .mtg-board__rail > .mtg-play-dock { display: none; }
@media (min-width: 900px) and (not (pointer: coarse)) {
  .mtg-shell${PLAY}:has(.mtg-phasebar) > .mtg-subs,
  ${PLAY} .mtg-shell__main:has(.mtg-phasebar) :is(.mtg-page-title, .mtg-page-note, .mtg-toolbar:not(.mtg-prompt__actions)) { display: none; }
  .mtg-shell${PLAY}:has(.mtg-phasebar) > .mtg-shell__bar { padding-block: 4px; min-height: 36px; }
  ${PLAY} .mtg-board { --hand-basis-trim: calc(292px - var(--rail-w) + var(--mtg-space-1)); }
  ${PLAY} .mtg-board[data-ask='open'] { --ask-w: 168px; }
  ${PLAY} .mtg-board[data-rail='open'] { --rail-w: 292px; }
  ${PLAY} .mtg-board[data-rail='shut'] { --rail-w: 44px; grid-template-columns: var(--ask-w) minmax(0, 1fr) 44px; }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-play-dock { display: flex; }
  ${PLAY} .mtg-play-dock > .mtg-btn { width: 100%; min-width: 0; min-height: 44px; padding-inline: 0; font-size: var(--mtg-text-xs); }
  ${PLAY} .mtg-board__side[data-seat='you']:not([data-side-panel]) > .mtg-phasebar { margin-block-start: auto; }
  ${PLAY} .mtg-board__rail { border-inline-start: 1px solid var(--mtg-line); }
}
@media (pointer: coarse) {
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail { position: relative; }
  /* Keep the drawer collapse control in Row 1 with top-right Home FAB clearance
     so it never sits behind .mtg-shell__home-fab and tabs keep full width. */
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail > .mtg-rail__head:first-child {
    grid-column: 2; grid-row: 1; justify-self: end; align-self: center;
    width: auto;
    padding: var(--mtg-space-1) max(var(--mtg-space-1), var(--play-rail-fab-clearance, 0px)) var(--mtg-space-1) var(--mtg-space-1);
  }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail > .mtg-rail__head[data-head='hand'] {
    grid-column: 1; grid-row: 1; justify-self: start; align-self: center;
    margin-inline-start: 0;
    padding: var(--mtg-space-1);
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__toggle {
    width: auto; min-width: ${cssNumber(TOUCH_TARGET_PX)}px;
    min-height: 36px; height: auto;
    padding: 4px var(--mtg-space-2);
    border: 1px solid var(--mtg-line);
    border-radius: var(--mtg-radius-md);
    background: var(--mtg-surface-raised);
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__chevron { font-size: var(--mtg-text-base); }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__tab {
    min-block-size: 32px; padding-block: 4px;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-ask__head { padding-inline-end: var(--mtg-space-2); }
  ${PLAY} .mtg-play-menu {
    display: block; flex: none; min-height: 44px; min-width: 44px;
    padding: 0 2px; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-pod-controls {
    display: flex; flex-direction: column; flex: none; gap: var(--mtg-space-1);
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod-controls { flex-direction: row; }
  ${PLAY} .mtg-pod-controls > .mtg-hand-toggle { min-width: 44px; min-height: 44px; }
  ${PLAY} .mtg-pod-controls > .mtg-hand-toggle > :last-child {
    display: none;
  }
}
/* Landscape phone compact left strip & open Game details: keep every control inside the 393pt height with zero bottom clipping or whole-page scroll. */
@media ${SHORT_RAIL_TABLE_QUERY} and (orientation: landscape) and (pointer: coarse) {
  .mtg-shell${PLAY}:has(.mtg-board) > .mtg-shell__main { overflow: hidden; }
  ${PLAY} .mtg-board { overflow: hidden; }
  ${PLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail { display: none; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-target-bar,
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-combat__controls { margin-inline-end: 0; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-board__side[data-seat='opponent']:not([data-command-zone='true']) > .mtg-zone {
    padding-inline-end: var(--mtg-space-2);
  }
  ${PLAY} .mtg-pod-controls > .mtg-rail__head { padding: 0; flex: none; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod-controls .mtg-rail__toggle,
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-play-menu,
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod-controls > .mtg-hand-toggle {
    width: 100%; min-width: 0; min-height: 26px; padding-block: 0; line-height: 1;
  }
  ${PLAY} .mtg-board[data-ask='shut'] > .mtg-board__pods {
    gap: 2px; min-height: 0; max-height: 100%;
    overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-board__pods > .mtg-browser > button.mtg-browser__head {
    min-height: 24px; padding-block: 1px;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask-alert { padding-block: 0; }
  ${PLAY} .mtg-board[data-ask='shut']:has(.mtg-ask-alert) > .mtg-board__pods > .mtg-ask__head {
    display: none;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-play-menu { display: none; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod-controls { gap: 2px; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask__toggle {
    background: var(--mtg-surface-rail); border-color: var(--mtg-line);
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; padding-block: 0;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-ask-alert__button {
    min-height: 26px; padding-block: 0; line-height: 1;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority { gap: 3px; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority__dock,
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-priority__note-slot { display: none; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-play__pass {
    min-height: 44px; padding-block: 0; font-weight: 700;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-play__pass-turn {
    min-height: 32px; padding: 2px;
    white-space: normal; line-height: 1.05; font-size: 0.6875rem; text-align: center;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-undo {
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; margin-block-start: 0; padding-block: 0;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-undo[data-armed='true'] {
    font-size: 0.6875rem; padding-inline: 2px;
  }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod { padding-block: 1px; gap: 0; border-radius: var(--mtg-radius-md); }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__vitals { gap: 0; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__life-label { font-size: 0.5rem; line-height: 1; }
  ${PLAY} .mtg-board[data-ask='shut'] .mtg-pod__life { font-size: var(--mtg-text-xs); line-height: 1.05; }
  ${PLAY} .mtg-board[data-ask='open'] {
    --ask-w: clamp(7.5rem, 15%, 8.25rem);
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods {
    gap: 3px; min-height: 0; max-height: 100%;
    overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-ask__head { padding-inline-end: 0; }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-ask__toggle {
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; padding: 2px 6px; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod {
    padding: 3px 5px; gap: 1px;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod__life {
    font-size: var(--mtg-text-base); line-height: 1.1;
  }
  ${PLAY} .mtg-board[data-ask='open'] :is(.mtg-pod__chip-label, .mtg-pod__chip-value) {
    font-size: 0.6875rem;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-browser:not(:has(.mtg-browser__list)) .mtg-browser__head {
    min-height: 20px; padding-block: 1px; font-size: 0.625rem;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-priority:has(> .mtg-undo) {
    grid-template-columns: minmax(0, 1fr) ${cssNumber(TOUCH_TARGET_PX)}px;
    grid-auto-flow: dense;
    padding-inline-end: 0; gap: 6px; align-items: center;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-play__pass {
    min-height: 46px; min-width: 0; width: 100%; padding-block: 0; font-size: var(--mtg-text-xs); font-weight: 700;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-play__pass-turn {
    grid-column: 1 / -1; min-height: 36px; min-width: 0; width: 100%;
    padding: 4px 6px; font-size: var(--mtg-text-xs); line-height: 1.1; white-space: normal;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-undo {
    min-height: ${cssNumber(TOUCH_TARGET_PX)}px; min-width: 0; width: 100%; padding-block: 0; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-undo[data-armed='true'] {
    font-size: 0.6875rem; padding-inline: 2px;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod-controls { gap: 4px; }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod-controls > .mtg-rail__head {
    flex: 1 1 0; min-width: 0;
  }
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod-controls .mtg-rail__toggle,
  ${PLAY} .mtg-board[data-ask='open'] .mtg-pod-controls > :is(.mtg-play-menu, .mtg-hand-toggle) {
    flex: 1 1 0; width: 100%; min-width: 0; min-height: 34px; padding: 0 4px; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt {
    flex: 1 1 auto; min-height: 3.5rem; overflow: hidden;
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt > .mtg-panel__head {
    padding: 3px 6px; font-size: var(--mtg-text-xs);
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt > .mtg-panel__body {
    padding: 3px 6px; overflow-y: auto; font-size: var(--mtg-text-xs); line-height: 1.3;
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt .mtg-choices__group {
    gap: 3px;
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt .mtg-choices__group-title {
    font-size: 0.625rem; padding-block: 0;
  }
  ${PLAY} .mtg-board[data-ask='open'] > .mtg-board__pods > .mtg-prompt .mtg-choice {
    min-height: 30px; padding: 4px 6px; font-size: var(--mtg-text-xs);
  }
}
.mtg-card[data-phone-face] > [data-region='rules'],
.mtg-card[data-phone-face]:not([data-phone-type]) > [data-region='type'],
.mtg-card[data-phone-face]:has(> .mtg-card__stats > .mtg-card__pt) > [data-region='type'],
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card > [data-region='rules'] {
  display: none;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card > [data-region='title'] {
  gap: 2px; padding: 1px 3px; overflow: hidden;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card .mtg-card__name {
  font-size: 0.5625rem; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card > [data-region='art'] {
  flex: 1 1 0; aspect-ratio: auto;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card > [data-region='type'] {
  display: flex; align-items: center; min-height: 13px; padding: 1px 3px;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card .mtg-card__type {
  font-size: 0.5rem; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card .mtg-card__seal {
  display: none;
}
/* Tuck creature P/T cleanly at the lower-right of the art window above the type strip so it never collides with the card type. */
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card > .mtg-card__stats:has(> .mtg-card__pt) {
  inset-block-end: 17px; inset-inline-end: 3px;
}
.mtg-play[data-phone-play] .mtg-stack__thumb > .mtg-card .mtg-card__pt {
  font-size: 0.6875rem; line-height: 1.1; padding: 1px 3px;
}
.mtg-card[data-phone-face]:not([data-phone-face='hand']) > [data-region='title'] {
  gap: 2px; padding: 1px 3px; flex: 0 0 auto; overflow: hidden;
}
.mtg-card[data-phone-face]:not([data-phone-face='hand']) > [data-region='title']:has(> :is(.mtg-cost, .mtg-card__mana)) {
  flex-wrap: wrap; gap: 1px; padding: 1px 2px;
}
.mtg-card[data-phone-face]:not([data-phone-face='hand']) > [data-region='title']:has(> :is(.mtg-cost, .mtg-card__mana)) > .mtg-card__name {
  flex: 1 1 3ch;
}
.mtg-card[data-phone-face][data-phone-type] > [data-region='type'] {
  display: flex; flex: 0 0 auto; align-items: center; min-height: 11px; padding: 1px 3px;
}
.mtg-card[data-phone-face] > [data-region='art'] {
  flex: 1 1 0; min-height: 16px; aspect-ratio: auto;
}
.mtg-card[data-phone-face='hand'] > [data-region='title'] { flex-wrap: wrap; gap: 1px; padding: 1px 2px; }
.mtg-card[data-phone-face='hand'] .mtg-card__name { flex: 1 1 4ch; }
.mtg-card[data-phone-face='hand'] > [data-region='title']:has(.mtg-card__dfc) .mtg-card__name { flex: 1 1 2.2ch; }
.mtg-card[data-phone-face='hand'] .mtg-card__dfc { font-size: 0.5rem; line-height: 1; }
.mtg-card[data-phone-face] > [data-region='title'] > :is(.mtg-cost, .mtg-card__mana) {
  position: static; margin-inline-start: auto; max-inline-size: 100%;
  flex-wrap: wrap; justify-content: flex-end; gap: 1px;
}
.mtg-card[data-phone-face] .mtg-pip {
  flex: 0 0 auto;
  max-inline-size: 100%;
}
.mtg-card[data-phone-face='hand'] > [data-region='art'] > .mtg-art__pending-label {
  display: block; margin: 0; padding: 1px; border: 0; border-radius: 2px;
  font-size: 0.375rem; line-height: 1;
  box-sizing: border-box; max-inline-size: 100%; white-space: normal; text-align: center;
}
.mtg-card[data-phone-face] .mtg-card__type {
  display: block;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; overflow-wrap: normal;
  font-size: clamp(0.42rem, 11cqw, 0.5625rem); line-height: 1.15;
}
.mtg-card[data-phone-face] .mtg-card__seal {
  display: none;
}
.mtg-card[data-phone-face] .mtg-card__type-sub {
  display: inline;
}
.mtg-card[data-phone-face] .mtg-card__type::after {
  content: none;
}
.mtg-card[data-phone-face]:has(> .mtg-card__stats > .mtg-card__shield) {
  --shield-h: 1.375rem;
  --shield-w: 1.5rem;
}
.mtg-card[data-phone-face] > .mtg-card__stats:has(> .mtg-card__shield) {
  filter: drop-shadow(0 0 1px var(--mtg-ink-inverse));
}
/* Keep board/hand keyword badges clear of the bottom-right P/T box and loyalty shield on phone thumbnails. */
.mtg-slot:not([data-tapped='true']):has(> .mtg-card[data-phone-face] .mtg-card__pt) > .mtg-slot__cues {
  inset-block-end: calc(var(--board-pt-box, 1.125rem) + 5px);
}
.mtg-slot:not([data-tapped='true']):has(> .mtg-card[data-phone-face] .mtg-card__shield) > .mtg-slot__cues {
  inset-block-end: calc(var(--shield-h, 1.375rem) + 5px);
}
.mtg-slot[data-tapped='true']:has(> .mtg-card[data-phone-face] :is(.mtg-card__pt, .mtg-card__shield)) > .mtg-slot__cues {
  inset-block-start: calc(${TAPPED_FACE_INSET} + 2px);
  inset-block-end: auto;
}
.mtg-slot:has(> .mtg-card[data-phone-face]) > .mtg-slot__cues > .mtg-cue {
  font-size: 8px;
  padding: 0 2px;
  line-height: 1.2;
}
.mtg-fullview__close { position: absolute; z-index: 2; inset: max(var(--mtg-space-2), env(safe-area-inset-top, 0px)) max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px))) auto auto; min-block-size: 44px; }
.mtg-fullview__card > .mtg-rail__ignore { min-block-size: 44px; }
@supports (top: anchor(--phone-target-steps top)) {
  .mtg-play[data-phone-play] .mtg-board[data-has-steps='true'] { position: relative; }
  .mtg-play[data-phone-play] .mtg-phasebar { anchor-name: --flyout-steps, --phone-target-steps; }
  .mtg-play[data-phone-play] .mtg-board[data-has-steps='true'] .mtg-target-bar[data-targeting] {
    position: absolute; z-index: 20;
    inset-block-start: anchor(--phone-target-steps top);
    inset-inline: anchor(--phone-target-steps left) anchor(--phone-target-steps right);
    margin: 0; max-block-size: none; overflow: visible;
    padding: 2px 6px;
    background: var(--mtg-surface-rail);
    border-radius: var(--mtg-radius-lg);
    box-shadow: var(--mtg-shadow-table);
  }
  .mtg-play[data-phone-play] .mtg-board:has(.mtg-target-bar) .mtg-avatar-actions,
  .mtg-play[data-phone-play] .mtg-board:has(.mtg-target-bar) .mtg-avatar-action {
    display: none;
  }
  .mtg-play[data-phone-play] .mtg-board[data-has-steps='true'] .mtg-target-bar[data-targeting]:has([data-card-options], [data-action-options]) {
    inset-block-start: auto; inset-block-end: anchor(--phone-target-steps bottom);
    max-block-size: 65dvh; overflow: auto;
    background: var(--mtg-surface-rail);
  }
  .mtg-play[data-phone-play] .mtg-target-bar[data-targeting] .mtg-btn { min-block-size: 40px; }
  .mtg-play[data-phone-play] .mtg-board[data-has-steps='true'] .mtg-target-bar[data-avatar-picker] {
    inset-block-start: auto; inset-block-end: anchor(--phone-target-steps top);
    max-block-size: min(19rem, 56dvh); overflow-y: auto;
  }
}
/* Compact, unclipped multi-step decision flow (Scry, Surveil, Confirm, card choices) on touch phones. */
@media ${SHORT_RAIL_TABLE_QUERY} and (pointer: coarse),
       (max-width: ${String(PHONE_MAX_REM)}rem) and (pointer: coarse) {
  ${PLAY} .mtg-board__lanes > .mtg-card-choices {
    justify-content: safe center; align-items: center;
    padding: 6px 10px; max-block-size: 40dvh;
    border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
  }
  ${PLAY} .mtg-board__lanes > .mtg-card-choices > .mtg-slot {
    --choice-card-h: min(124px, 34dvh);
    flex: none; min-width: 0; min-height: 0;
    block-size: var(--choice-card-h);
    inline-size: calc(var(--choice-card-h) * ${cssNumber(CARD_TRIM_MM.width)} / ${cssNumber(CARD_TRIM_MM.height)});
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage] {
    width: 100%; max-inline-size: 100%; box-sizing: border-box;
    flex-wrap: wrap; align-items: center; gap: 6px 8px;
    padding: 8px 10px; border-radius: var(--mtg-radius-lg);
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage]:not([data-stage='confirm']) > .mtg-picker__list {
    flex: 1 1 100%; max-inline-size: 100%;
    flex-wrap: wrap; gap: 6px; overflow: visible;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage]:not([data-stage='confirm']) > .mtg-picker__list > .mtg-choice {
    flex: 1 1 auto; min-inline-size: 3.5rem; min-block-size: 40px;
    padding: 6px 10px; justify-content: center; text-align: center;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage] > .mtg-cast__aims {
    flex: 1 1 auto; max-inline-size: none; min-inline-size: 0;
    overflow: visible;
    color: var(--mtg-ink); font-size: var(--mtg-text-sm); line-height: 1.3;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-cast__ask {
    ${SPOKEN_NOT_DRAWN}
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-picker__list {
    order: 2; flex: none; overflow: visible; margin-inline-start: 0;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-cast__controls {
    order: 1; flex: none; margin-inline-start: auto;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-picker__list > .mtg-choice {
    min-block-size: 38px; padding: 6px 16px; border-radius: var(--mtg-radius-md);
    background: var(--mtg-accent); border-color: var(--mtg-accent);
    color: var(--mtg-accent-ink); font-weight: 600;
  }
  ${PLAY} .mtg-target-bar > .mtg-cast[data-stage] .mtg-cast__controls > .mtg-btn {
    min-block-size: 38px; padding: 6px 12px; border-radius: var(--mtg-radius-md);
  }
  ${PLAY} .mtg-picker {
    inset-inline-end: max(var(--mtg-space-2), var(--table-safe-right, env(safe-area-inset-right)));
    inset-block-end: max(var(--mtg-space-2), env(safe-area-inset-bottom));
  }
}
@media ${SHORT_RAIL_TABLE_QUERY} and (orientation: landscape) and (pointer: coarse) {
  .mtg-play:not([data-opening-hand='true']) .mtg-ask-flyout:not(:has(.mtg-prompt__foot)) {
    inset-block-start: 0;
  }
  .mtg-fullview__close {
    inset: var(--mtg-space-2) max(var(--mtg-space-2), var(--shell-safe-right)) auto auto;
  }
  /* Overlay Scry/Surveil cleanly over the board lanes so hand, phasebar, and Commander never squish or overlap.
     When peeking ("View board"), collapse to a slim top bar so the whole board and hand stay intact underneath. */
  ${PLAY} .mtg-board__lanes:has(> .mtg-scry-panel) { position: relative; }
  ${PLAY} .mtg-scry-panel {
    position: absolute; inset: 0; z-index: 30;
    padding: 6px 10px; gap: 6px;
    max-block-size: 100%;
  }
  ${PLAY} .mtg-scry-panel[data-peeking='true'] {
    inset-block-start: auto;
    inset-block-end: 6px;
    inset-inline: auto 50px;
    width: auto;
    max-inline-size: calc(100% - 16px);
    padding: 4px 10px; gap: 0;
    max-block-size: none;
    border: 1px solid var(--mtg-accent);
    border-radius: var(--mtg-radius-pill);
  }
  ${PLAY} .mtg-scry-panel[data-peeking='true'] .mtg-scry-panel__summary { display: none; }
  ${PLAY} .mtg-scry-panel__head { gap: 4px 8px; }
  ${PLAY} .mtg-scry-card {
    flex: 0 0 clamp(7.25rem, 14vw, 8.75rem);
    inline-size: clamp(7.25rem, 14vw, 8.75rem);
    padding: 5px; gap: 4px;
  }
  ${PLAY} .mtg-scry-panel__controls > .mtg-btn,
  ${PLAY} .mtg-scry-card__actions > .mtg-btn,
  ${PLAY} .mtg-scry-card__order > .mtg-btn,
  ${PLAY} .mtg-scry-card__inspect {
    min-block-size: 34px; padding: 3px 6px;
  }
  ${PLAY} .mtg-scry-card__actions > .mtg-btn {
    padding: 2px 3px; font-size: 0.6875rem; white-space: nowrap;
  }
  ${PLAY} .mtg-picker {
    inset-inline-end: calc(50px + max(var(--mtg-space-1), var(--table-safe-right, env(safe-area-inset-right))));
  }
}
/* Primary gold CTA on the first Opening Hand choice ("Keep this hand") in both orientations. */
${PLAY} .mtg-play[data-opening-hand='true'] .mtg-prompt__foot .mtg-choice:first-child:not(:disabled) {
  background: var(--mtg-accent);
  border-color: var(--mtg-accent);
  color: var(--mtg-accent-ink);
  font-weight: 600;
}
${PLAY} .mtg-play[data-opening-hand='true'] .mtg-prompt__foot .mtg-choice:first-child:hover:not(:disabled) {
  background: var(--mtg-accent-hover);
  border-color: var(--mtg-accent-hover);
}
${PLAY} .mtg-play[data-opening-hand='true'] .mtg-prompt__foot .mtg-choice:first-child:active:not(:disabled) {
  background: var(--mtg-accent);
  border-color: var(--mtg-accent);
}
/* Mobile lobby: keep opponent toggle cells aligned at top so an unavailable note never leaves an empty box. */
@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  .mtg-opponents { align-items: start; }
  .mtg-opponents__cell { align-self: start; }
  .mtg-opponents:has(.mtg-printed-pool-status) {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--mtg-space-1);
  }
  .mtg-opponents:has(.mtg-printed-pool-status) > .mtg-opponents__cell { display: contents; }
  .mtg-opponents:has(.mtg-printed-pool-status) .mtg-printed-pool-status {
    grid-column: 1 / -1; padding: var(--mtg-space-1) var(--mtg-space-2) 2px;
  }
}
/* iPad / coarse tablet full-screen play table (portrait & landscape, including iPad mini).
   Matches phone play behavior: once a board is live, hide top nav bars and
   respect system safe-area insets so battlefields, Priority moves, and hand breathe. */
@media (min-width: 40.0625rem) and (min-height: 36.0625rem) and (pointer: coarse) {
  .mtg-shell${PLAY}:has(.mtg-board) > :is(.mtg-shell__bar, .mtg-subs, .mtg-shell__notice),
  ${PLAY} .mtg-shell__main:has(.mtg-board) :is(.mtg-page-title, .mtg-page-note, .mtg-toolbar:not(.${TRANSPORT_CLASS}):not(.mtg-prompt__actions)) {
    display: none;
  }
  .mtg-shell${PLAY}:has(.mtg-board) > .mtg-shell__home-fab {
    display: inline-flex;
    inset-block-start: auto;
    inset-block-end: max(8px, var(--shell-safe-bottom, env(safe-area-inset-bottom, 0px)));
    inset-inline-end: max(8px, var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  }
  ${PLAY} .mtg-board[data-rail='open'] > .mtg-board__rail {
    --play-rail-fab-clearance: 0px;
  }
  ${PLAY} .mtg-board[data-rail='open'] .mtg-rail__body {
    padding-block-end: calc(52px + env(safe-area-inset-bottom, 0px));
  }
  .mtg-shell${PLAY}:has(.mtg-board) {
    padding: max(var(--mtg-space-2), env(safe-area-inset-top))
      max(var(--mtg-space-2), env(safe-area-inset-right))
      max(var(--mtg-space-2), env(safe-area-inset-bottom))
      max(var(--mtg-space-2), env(safe-area-inset-left));
  }
  ${PLAY} .mtg-shell__main:has(.mtg-board) {
    padding: 0; max-width: none; width: 100%; margin: 0;
  }
  ${PLAY} .mtg-board__side[data-seat='you']:not([data-side-panel]) > .mtg-phasebar {
    margin-block-start: auto;
  }
  ${PLAY} .mtg-board[data-rail='shut'] { --rail-w: 50px; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle {
    min-height: 44px; padding-inline: 4px;
  }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle .mtg-rail__chevron { display: none; }
  ${PLAY} .mtg-board[data-rail='shut'] .mtg-rail__toggle::after {
    content: 'Log'; font-size: var(--mtg-text-xs); font-weight: 500;
  }
  ${PLAY} .mtg-command:not([data-collapsed='true']) > .mtg-command__toggle {
    inset-block-start: 3px; inset-inline-end: 4px;
    min-inline-size: 28px; min-block-size: 28px; padding: 2px 6px;
  }
  ${PLAY} .mtg-command:not([data-collapsed='true']) > .mtg-command__toggle::after {
    content: ''; position: absolute; inset: -8px;
  }
  ${PLAY} .mtg-command:not([data-collapsed='true']) > .mtg-zone > .mtg-zone__head {
    min-block-size: 26px; align-items: center;
  }
  /* Pack Opening hand prompt cleanly without a dead vertical gap above Keep / Mulligan. */
  .mtg-play[data-opening-hand='true'] .mtg-board__pods > .mtg-prompt {
    flex: none;
  }
  .mtg-play[data-opening-hand='true'] .mtg-board__pods > .mtg-prompt > .mtg-prompt__body {
    flex: none; min-height: auto; overflow: visible;
  }
}
/* 11-inch iPad Portrait (e.g. 834x1194): keep all 7 hand cards visible and phase bar single-row. */
@media (min-width: 48.0625rem) and (max-width: 60rem) and (orientation: portrait) and (pointer: coarse) {
  ${PLAY} .mtg-board[data-ask='open'] { --ask-w: 144px; }
  ${PLAY} .mtg-board[data-rail='shut'] { --rail-w: 44px; }
  .mtg-play:not([data-command='shut']) .mtg-board__side[data-side-panel='true'] { --side-panel-width: 9.25rem; }
  ${PLAY} .mtg-board .mtg-phasebar {
    flex-wrap: nowrap; gap: 2px; padding-inline: 4px;
  }
  ${PLAY} .mtg-board .mtg-phasebar__steps { flex: 1 1 auto; min-width: 0; }
  ${PLAY} .mtg-board .mtg-phasebar__nodes {
    display: flex; flex-wrap: nowrap; overflow-x: auto; gap: 1px; scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 92%, transparent 100%);
    mask-image: linear-gradient(to right, var(--mtg-ink) 0%, var(--mtg-ink) 92%, transparent 100%);
    padding-inline-end: 14px;
  }
  ${PLAY} .mtg-board .mtg-phasebar__node {
    flex: 1 0 auto; min-width: 0; padding-inline: 3px; font-size: 0.5625rem;
  }
  ${PLAY} .mtg-board .mtg-phasebar__beat { display: none; }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    gap: 4px;
  }
  ${PLAY} .mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body > .mtg-slot[data-slot='hand']:not([data-empty='true']) {
    flex: 1 1 0; min-inline-size: 0;
  }
  ${PLAY} .mtg-board__pods { justify-content: flex-start; }
  ${PLAY} .mtg-board__pods > .mtg-prompt { flex: 0 1 auto; min-height: 0; }
  ${PLAY} .mtg-board__pods > .mtg-prompt:has(> .mtg-prompt__foot) { grid-template-rows: auto auto auto; }
  ${PLAY} .mtg-board__pods > .mtg-prompt > .mtg-panel__body { flex: 0 1 auto; min-height: 0; contain: none; }
}
@media ${SCREEN_QUERY} {
  /* Reserve top-right clearance for .mtg-shell__home-fab when the shell bar hides. */
  .mtg-shell:has(.mtg-screen) .mtg-draft > .mtg-strip,
  .mtg-shell:has(.mtg-screen) .mtg-screen > .mtg-strip,
  .mtg-shell:has(.mtg-screen) [data-builder='limited'] .mtg-builder__bar,
  .mtg-shell:has(.mtg-screen) .mtg-builder > .mtg-builder__bar,
  .mtg-shell:has(.mtg-screen) .mtg-deck-screen > .mtg-page-head {
    padding-inline-end: calc(52px + max(0px, var(--shell-safe-right, env(safe-area-inset-right, 0px))));
  }
  .mtg-shell:has(.mtg-screen) .mtg-deck-screen > .mtg-page-head > .mtg-btn:last-child {
    inset-inline-end: calc(52px + max(0px, var(--shell-safe-right, env(safe-area-inset-right, 0px))));
  }
}
`;
