/**
 * The replay viewer on a phone held upright, and the four things about it that
 * the played table's phone rules cannot be asked.
 *
 * `mtg-dcxg.1`, 2026-08-23. `./mobile.ts` now reflows any fitted board into one
 * document column at 390px and that rule's own docblock carries the reading it
 * was written from; what is left here is everything that is a replay rather
 * than a board. Each block below is a place where the desktop rule is right in
 * a 272px rail and wrong in a 358px column.
 *
 * All of it is the replay section of Analysis and portrait-phone only, so a desk is
 * untouched by construction: nothing here is a re-valuation of a number the
 * wide layout reads.
 */
import { SHORT_VIEWPORT_QUERY } from './board/geometry';
import { PHONE_MAX_REM } from './mobile';
import { TRANSPORT_CLASS } from './replay';
import { cssNumber } from '@mtg/render-spec';
import { viewScope } from './tokens';

const REPLAY = viewScope('analysis', 'replay');

/**
 * The shortest a seat's half of the board may be drawn on a phone.
 *
 * `./mobile.ts` gives the played table's lanes a stated 46rem and lets the two
 * seats divide it; that number is fitted to a near seat carrying a step bar and
 * a hand of seven and a far seat carrying a track of chips, and a replay is
 * neither — it is two seats of the same shape, each a battlefield over a face-up
 * hand (`./replay.ts`). Measured at 390x844 over the fixture log at seq 120,
 * with the lanes left to their content: each side came out 111.4px, which is a
 * 48px card face and its own padding, and the hand under it was 0.
 *
 * 17rem a side, so the two together are the 34rem this route asks of a column
 * the phone scrolls anyway. At that height the battlefield row and the hand row
 * are both above `./board/fit.ts`'s floor and a card in either is drawn at the
 * same size the play route draws one.
 */
const PHONE_SIDE_MIN_REM = 17;
const COMPACT_PHONE_PORTRAIT_MAX_REM = 32.5;

export const REPLAY_MOBILE_CSS = `
${REPLAY} .mtg-replay__controls-toggle { display: none; }
${REPLAY} .mtg-replay__head-extra { display: contents; }

@media (min-width: 40.0625rem) and (min-height: 36.0625rem) {
  ${REPLAY} .mtg-board { --ask-w: clamp(10.25rem, 19%, 11rem); }
}

@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  /* The column above the mat stops being a strip that must not grow. Its three
     bands are \`flex: none\` on a desk because the mat is what the window's
     height is for; here the page scrolls and the transport is the control the
     whole route is operated from. */
  ${REPLAY} .mtg-replay,
  ${REPLAY} .mtg-replay__table { flex: none; min-height: auto; }
  /* The game picker is the one control on this route whose width is a sentence
     somebody else wrote. Its label is two deck names and a turn count — "1.
     Wield the Obliterator vs The Sky Islands · 13 turns" is 47 characters — and
     a bare \`<select>\` is as wide as its widest option, so at 390px it ran off
     the right-hand edge of the screen with the end of its own name past the
     glass. Given the row instead: the label keeps its intrinsic width and the
     select takes what is left and ellipsizes, which is the shortening a select
     already does to the option it is showing. */
  ${REPLAY} .mtg-replay > .mtg-toolbar .mtg-field { flex: 1 1 100%; min-width: 0; }
  ${REPLAY} .mtg-replay > .mtg-toolbar .mtg-field__label { white-space: nowrap; flex: none; }
  ${REPLAY} .mtg-replay > .mtg-toolbar .mtg-select { flex: 1 1 auto; min-width: 0; max-width: 100%; }
  /* Both seats are as tall as they are asked to be rather than a share of a
     lane. \`./replay.ts\` gives each hand row 28% of its side, which reads a
     definite height off the mat's height budget; in a document column the side
     has no such height, the percentage resolves to auto, and the two rows draw
     at whatever their cards happen to want. */
  ${REPLAY} .mtg-board__lanes { min-height: ${cssNumber(PHONE_SIDE_MIN_REM * 2)}rem; }
  ${REPLAY} .mtg-board__side { flex: 1 1 auto; min-height: ${cssNumber(PHONE_SIDE_MIN_REM)}rem; }
  ${REPLAY} .mtg-board__side[data-seat] > .mtg-zone[data-tone='rail'] { height: auto; }
  /* And the rail's two panels grow with what they hold. Bounded and internally
     scrolling is the bargain a 272px column beside a mat strikes, and it is the
     wrong one in a column the page already scrolls: "What happened" was 31
     events read four at a time through a 115px window, and the turn index was
     capped at 40% of a rail whose height on a phone is the sum of the things
     inside it. Two nested scrollers, one of them 40% of the other. */
  ${REPLAY} .mtg-board__rail > .mtg-panel,
  ${REPLAY} .mtg-board__rail > .mtg-panel[aria-label='Turns'] {
    flex: none; min-height: 0; max-height: none; overflow: visible;
  }
  ${REPLAY} .mtg-board__rail > .mtg-panel > .mtg-panel__body {
    flex: none; min-height: 0; max-height: none; overflow: visible;
  }
}

@media (max-width: ${cssNumber(COMPACT_PHONE_PORTRAIT_MAX_REM)}rem) {
  ${REPLAY} .mtg-replay { gap: var(--mtg-space-1); }
  ${REPLAY} .mtg-replay__controls-toggle {
    display: inline-flex; flex: none;
    min-height: 2.25rem; min-block-size: 2.25rem;
    padding: 4px 10px; margin-inline-start: auto;
    font-size: var(--mtg-text-xs);
  }
  ${REPLAY} .mtg-replay[data-phone-controls='shut'] > .mtg-toolbar[aria-label='Saved and recent games'],
  ${REPLAY} .mtg-replay[data-phone-controls='shut'] .mtg-replay__head-extra {
    display: none;
  }
  ${REPLAY} .mtg-replay[data-phone-controls='open'] .mtg-replay__head-extra {
    display: flex; flex-wrap: wrap; align-items: center; gap: var(--mtg-space-1);
    flex: 1 0 100%;
  }
  ${REPLAY} .mtg-replay > .mtg-toolbar:not(.${TRANSPORT_CLASS}):not([aria-label='Saved and recent games']) {
    padding: 4px 8px; gap: 4px 6px;
  }
  ${REPLAY} .mtg-replay > .mtg-toolbar:not(.${TRANSPORT_CLASS}):not([aria-label='Saved and recent games']) .mtg-field {
    flex: 1 1 8.5rem; gap: 4px;
  }
  ${REPLAY} .mtg-replay > .mtg-toolbar:not(.${TRANSPORT_CLASS}) .mtg-select {
    min-height: 2.25rem; min-block-size: 2.25rem; padding-block: 4px;
  }
  ${REPLAY} .mtg-replay > .mtg-toolbar .mtg-toolbar__spacer { display: none; }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} { padding: 4px 8px; gap: 4px; }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-btn,
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-select {
    min-height: 2.25rem; min-block-size: 2.25rem; line-height: 1.2;
  }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-btn {
    flex: 1 1 auto; min-inline-size: 2rem; padding: 4px 8px; font-size: var(--mtg-text-xs);
  }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-field {
    flex: 0 1 auto; gap: 4px; font-size: var(--mtg-text-xs);
  }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-select {
    padding-block: 4px; padding-inline-start: var(--mtg-space-2);
  }
  ${REPLAY} .mtg-replay > .${TRANSPORT_CLASS} .mtg-page-note {
    font-size: var(--mtg-text-xs); margin-inline-start: auto;
  }
  ${REPLAY} .mtg-replay > .mtg-page-head { gap: var(--mtg-space-1); }
}

@media ${SHORT_VIEWPORT_QUERY} {
  ${REPLAY} .mtg-board__side[data-seat] > .mtg-zone[data-tone='rail'] { flex: none; height: auto; }
  ${REPLAY} .mtg-board__side[data-seat] .mtg-slot[data-slot='hand']:not([data-empty='true']) { height: auto; }
  ${REPLAY} .mtg-board__side { min-height: 11.5rem; }
}

@media ${SHORT_VIEWPORT_QUERY} and (orientation: landscape) {
  /* Respect Dynamic Island / safe-area insets and fit the full Replay board
     on one compact landscape screen without document or container scrolling. */
  ${REPLAY} .mtg-shell__main:has(.mtg-board) {
    padding: 0;
    overflow: hidden;
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) {
    flex: 1 1 auto;
    min-block-size: 0;
    min-height: 0;
    overflow: hidden;
    gap: var(--mtg-space-1);
    padding-block-start: max(var(--mtg-space-1), var(--shell-safe-top, env(safe-area-inset-top, 0px)));
    padding-block-end: max(var(--mtg-space-1), var(--shell-safe-bottom, env(safe-area-inset-bottom, 0px)));
    padding-inline-start: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px)));
    padding-inline-end: max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  }
  ${REPLAY} .mtg-replay__table {
    flex: 1 1 auto;
    min-block-size: 0;
    min-height: 0;
    overflow: hidden;
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} {
    flex-wrap: nowrap;
    gap: var(--mtg-space-1);
    padding-inline-end: 3.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS}::-webkit-scrollbar { display: none; }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-btn,
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-select {
    min-height: 1.875rem;
    min-block-size: 1.875rem;
    line-height: 1.2;
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-btn {
    min-inline-size: 1.75rem;
    padding: 2px 8px;
    font-size: var(--mtg-text-xs);
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-select {
    padding-block: 2px;
    padding-inline-start: var(--mtg-space-2);
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-field {
    flex: none;
    gap: var(--mtg-space-1);
    font-size: var(--mtg-text-xs);
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .${TRANSPORT_CLASS} .mtg-toolbar__spacer { display: none; }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .mtg-page-head {
    gap: var(--mtg-space-2);
    padding-inline-end: 3.25rem;
  }
  ${REPLAY} .mtg-replay:has(.mtg-board) > .mtg-page-head > .mtg-page-title[data-live='true'] {
    font-size: var(--mtg-text-sm);
    line-height: 1.2;
  }
  ${REPLAY} .mtg-board {
    overflow: hidden;
    padding: 3px 4px;
    gap: var(--mtg-space-1);
    --hand-face-cap: 2.75rem;
  }
  ${REPLAY} .mtg-board[data-rail='open'] { --rail-w: min(14rem, 32vw); }
  ${REPLAY} .mtg-board[data-rail='shut'] { --rail-w: 2.75rem; }
  ${REPLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head,
  ${REPLAY} .mtg-board[data-rail='shut'] > .mtg-board__rail > .mtg-rail__head > button {
    min-inline-size: 0;
    inline-size: 100%;
    padding-inline: 0;
  }
  ${REPLAY} .mtg-board__lanes { min-height: 0; gap: 2px; }
  ${REPLAY} .mtg-board__side { flex: 1 1 0; min-height: 0; gap: 2px; }
  ${REPLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] { padding: 2px 6px; }
  ${REPLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] > .mtg-zone__body[data-layout='board'] { padding-block: 0; }
  ${REPLAY} .mtg-board__side > .mtg-zone[data-tone='sunken'] > .mtg-zone__body[data-layout='board'] > .mtg-board__spells {
    padding-block: 2px;
  }
  ${REPLAY} .mtg-board__side[data-seat] > .mtg-zone[data-tone='rail'] { padding: 2px 4px; }
  ${REPLAY} .mtg-board__side[data-seat] > .mtg-zone[data-tone='rail'] > .mtg-zone__body {
    padding-block: 0;
    justify-content: safe center;
  }
  ${REPLAY} .mtg-board__pods {
    gap: 2px;
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
    scrollbar-width: none;
  }
  ${REPLAY} .mtg-board__pods > .mtg-pod { padding: 3px 5px; gap: 1px; }
  ${REPLAY} .mtg-board__pods .mtg-pod__life { font-size: var(--mtg-text-base); line-height: 1.1; }
  ${REPLAY} .mtg-board__pods :is(.mtg-pod__chip-label, .mtg-pod__chip-value) {
    font-size: 0.6875rem;
    line-height: 1.15;
  }
  ${REPLAY} .mtg-board__pods > .mtg-browser:not(:has(.mtg-browser__list)) { padding: 2px 5px; }
  ${REPLAY} .mtg-board__pods > .mtg-browser:not(:has(.mtg-browser__list)) .mtg-zone__label { font-size: 0.625rem; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt {
    flex: 1 1 auto;
    min-height: 3.5rem;
    overflow: hidden;
  }
  ${REPLAY} .mtg-board__pods > .mtg-prompt > .mtg-panel__head {
    padding: 2px 6px;
    gap: var(--mtg-space-1);
  }
  ${REPLAY} .mtg-board__pods > .mtg-prompt > .mtg-panel__head .mtg-panel__title { font-size: var(--mtg-text-xs); }
  ${REPLAY} .mtg-board__pods > .mtg-prompt > .mtg-panel__head .mtg-panel__note { font-size: 0.625rem; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt > .mtg-panel__body {
    padding: 3px 5px;
    min-height: 0;
    font-size: var(--mtg-text-xs);
    line-height: 1.25;
  }
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-empty { padding: 4px 6px; gap: 2px; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-empty__title { font-size: var(--mtg-text-xs); line-height: 1.2; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-empty__body { font-size: 0.6875rem; line-height: 1.25; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-hint { margin: 0 0 2px; font-size: 0.6875rem; line-height: 1.25; }
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-table th,
  ${REPLAY} .mtg-board__pods > .mtg-prompt .mtg-table td { padding: 2px 4px; font-size: 0.6875rem; }
  ${REPLAY} .mtg-board__rail > .mtg-panel { min-height: 3.5rem; }
}
`;
