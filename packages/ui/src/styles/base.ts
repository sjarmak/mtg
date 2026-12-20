/**
 * Chrome: reset, app shell, and the shared control vocabulary every mode uses.
 *
 * One button shape, one panel shape, one table shape, and a segmented control
 * for the three modes. Product-register discipline: the same affordance looks
 * the same on every route, so the tool disappears into the task.
 */
import { MICRO_LABEL } from '@mtg/render-spec';
import { PLAY } from './board/geometry';
import { TOUCH_TARGET_PX } from './touch';

/**
 * The declarations that take a box out of the drawing and leave it in the
 * reading, as a string, because a second caller needs the same eight.
 *
 * `./mobile.ts` applies them to the play route's page title on a short viewport,
 * where the word "Play" over the Play tab costs a phone 27px of a 194px mat and
 * says nothing a player looking at a board does not already know. A screen
 * reader still reads the heading, which is the whole reason this is not
 * `display: none`; the docblock on `.mtg-sr-only` below has the rest.
 */
const SPOKEN_NOT_DRAWN =
  'position: fixed; top: 0; left: 0; width: 1px; height: 1px; padding: 0; ' +
  'margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;';

const RESET = `
*, *::before, *::after { box-sizing: border-box; }
html, body, #root { height: 100%; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--mtg-surface-page);
  color: var(--mtg-ink);
  font-family: var(--mtg-font-ui);
  font-size: var(--mtg-text-base);
  line-height: var(--mtg-leading-normal);
  -webkit-font-smoothing: antialiased;
}
:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 2px; border-radius: var(--mtg-radius-sm); }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation-duration: 1ms !important; }
}
`;

/*
 * The shell paints the ground and the ink it sits on rather than inheriting
 * them from `body`, and that is load-bearing rather than tidy. The shell root
 * is the element `styles/tokens.ts` hangs a route palette on, and `body` is
 * outside it: a route that re-values `--mtg-surface-page` and `--mtg-ink` would
 * otherwise get its own tokens for everything it draws and the page's ground
 * and its inherited text color from the theme it was overriding — paper cards
 * on a dark ground, in dark-mode ink. Repainting here costs nothing on the four
 * routes that re-value neither, since both declarations resolve to exactly what
 * `body` already set.
 */
const SHELL = `
.mtg-shell {
  display: flex; flex-direction: column; min-height: 100%;
  background-color: var(--mtg-surface-page);
  background-image: radial-gradient(
    ellipse 92% 62% at 50% 0%,
    var(--mtg-surface-rail) 0%,
    var(--mtg-surface-page) 66%,
    var(--mtg-surface-sunken) 100%
  );
  color: var(--mtg-ink);
}
.mtg-shell__bar {
  display: flex; align-items: center; gap: var(--mtg-space-5);
  padding: var(--mtg-space-3) var(--mtg-space-5);
  background: var(--mtg-surface-rail);
  border-bottom: 1px solid var(--mtg-line);
  box-shadow: var(--mtg-shadow-raised);
  position: sticky; top: 0; z-index: 2;
}
/* The mark is an anchor now (\`mtg-aqxi.17\`): the way back to Play, drawn as the
   caption it used to be, so color and underline come off. Its finger floor is
   \`./touch.ts\`'s, with the other controls, rather than a \`min-height\` here that
   would make every desktop bar 20px taller. */
.mtg-shell__mark {
  display: flex; align-items: center; gap: var(--mtg-space-2);
  color: inherit; text-decoration: none; cursor: pointer; white-space: nowrap;
}
.mtg-shell__emblem {
  flex: none; color: var(--mtg-accent);
  transition: transform var(--mtg-duration-fast) var(--mtg-ease), color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-shell__mark:hover .mtg-shell__emblem { color: var(--mtg-accent-hover); transform: scale(1.05); }
.mtg-shell__mark:hover .mtg-shell__title { color: var(--mtg-accent); }
.mtg-shell__title {
  font-family: var(--mtg-font-card); font-size: var(--mtg-text-md);
  font-weight: 700; letter-spacing: 0.02em;
}
.mtg-shell__spacer { flex: 1; }
/* Under the bar on every route, the play route included, because that is the
   route where an undisclosed reduced set does the most damage. Not sticky: it is
   read once, and a table already on a height budget should not pay for it on
   every scroll. */
.mtg-shell__notice {
  margin: 0;
  padding: var(--mtg-space-2) var(--mtg-space-5);
  background: var(--mtg-surface-inset);
  border-bottom: 1px solid var(--mtg-line);
  font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted);
}
/* Which set the page is showing. In the bar rather than on a tab, because every
   tab reads the staged set; see ../app/SetPicker.ts. A zero min-width on the
   select so a long set name shrinks the control instead of pushing the mode
   switch off the bar. */
.mtg-setpick { display: inline-flex; align-items: center; gap: var(--mtg-space-2); min-width: 0; }
/* Spoken, not drawn. The control's accessible name has to say what the choice is
   *of* — "the flagship set" alone is a proper noun a screen reader cannot place
   — but a drawn SET: doubles the width of the widest thing in the header and
   says nothing a person looking at a set's name does not already know. */
.mtg-setpick__label { ${SPOKEN_NOT_DRAWN} }
.mtg-setpick__name { font-size: var(--mtg-text-sm); font-weight: 600; color: var(--mtg-ink); }
.mtg-setpick__select { min-width: 0; max-width: 22rem; }
/* The two routes that draw a table are on a height budget, and the bar gives its
   height back to them (the compressed bar rule below). A select is the tallest
   thing in the bar, so on those routes it is drawn at the compressed bar's own
   metrics rather than growing the bar back to where it was. */
.mtg-shell${PLAY} .mtg-setpick__select {
  font-size: var(--mtg-text-xs);
  padding-block: 0;
  padding-inline-start: var(--mtg-space-1);
  max-width: 14rem;
}
.mtg-shell__main { flex: 1; padding: var(--mtg-space-5); }
.mtg-shell__main > * + * { margin-top: var(--mtg-space-5); }
/* A route whose render threw (\`../app/RenderBoundary.ts\`): the message wraps
   rather than widening a phone's page. */
.mtg-render-failure { max-width: 60rem; }
.mtg-render-failure__detail { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.875rem; }
.mtg-shell${PLAY} .mtg-shell__bar {
  gap: var(--mtg-space-2);
  padding: 0 var(--mtg-space-3);
  border-bottom: 0;
}
@media (max-width: 720px) {
  .mtg-shell__bar { flex-wrap: wrap; gap: var(--mtg-space-3); padding: var(--mtg-space-3); }
  .mtg-shell__main { padding: var(--mtg-space-3); }
}
/* The same compaction, asked for on the axis a phone held sideways is short on.
   844x390 is a desktop width by every query on this sheet, so a landscape phone
   was handed 24px of page padding and 24px between every block on the tallest
   thing it owns: measured on the Cards tab, the first card tile's top was 219.6
   in a 390px viewport, 56% of the screen spent on chrome before a card. The
   width queries cannot see that, because nothing about it is narrow. */
@media (max-height: 520px) {
  .mtg-shell__main { padding: var(--mtg-space-3); }
  .mtg-shell__main > * + * { margin-top: var(--mtg-space-3); }
}
`;

const MODES = `
.mtg-modes {
  display: inline-flex; padding: 2px; gap: 2px;
  background: var(--mtg-surface-sunken); border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-pill);
}
.mtg-modes__item {
  display: inline-flex; align-items: center; justify-content: center;
  border: 0; cursor: pointer; text-decoration: none;
  padding: var(--mtg-space-1) var(--mtg-space-3);
  font: inherit; font-size: var(--mtg-text-sm); line-height: inherit; font-weight: 500;
  color: var(--mtg-ink-muted); background: transparent;
  border-radius: var(--mtg-radius-pill);
  transition: color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-modes__item:hover { color: var(--mtg-ink); }
.mtg-modes__item:active { background: var(--mtg-surface-sunken); }
.mtg-modes__item[aria-current='page'] {
  background: var(--mtg-surface-raised); color: var(--mtg-accent);
  box-shadow: var(--mtg-shadow-raised); font-weight: 600;
}
.mtg-subs {
  display: flex; flex-wrap: nowrap; align-items: center; justify-content: flex-start; gap: var(--mtg-space-1);
  padding: 6px var(--mtg-space-4);
  overflow-x: auto; scrollbar-width: none; scroll-padding-inline: var(--mtg-space-2);
  border-bottom: 1px solid var(--mtg-line);
  background: transparent;
}
.mtg-subs::-webkit-scrollbar { display: none; }
.mtg-subs__item {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  position: relative; text-decoration: none; white-space: nowrap;
  padding: 4px 12px;
  font-size: var(--mtg-text-sm); line-height: 1.25; font-weight: 500;
  color: var(--mtg-ink-muted);
  border: 1px solid transparent; border-radius: var(--mtg-radius-pill);
  transition: color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease), border-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-subs__item:hover { color: var(--mtg-ink); background: var(--mtg-surface-rail); }
.mtg-subs__item[aria-current='page'] {
  color: var(--mtg-accent); font-weight: 600;
  background: var(--mtg-accent-soft); border-color: var(--mtg-accent);
}
${PLAY} .mtg-subs { border-bottom: 0; }
@media (max-height: 520px) {
  .mtg-shell__bar { padding-block: 3px; }
  .mtg-subs { padding-block: 3px; }
  .mtg-modes__item { padding-block: 2px; min-block-size: 32px; }
  .mtg-subs__item { padding: 2px 10px; min-block-size: 28px; font-size: var(--mtg-text-xs); }
}
@media (max-height: 30rem) and (pointer: coarse) {
  .mtg-shell > .mtg-shell__bar { gap: var(--mtg-space-2); padding-block: 2px; }
  .mtg-shell__bar > .mtg-shell__mark { min-height: 34px; gap: var(--mtg-space-1); }
  .mtg-shell__bar .mtg-shell__emblem { width: 20px; height: 20px; }
  .mtg-shell__bar .mtg-shell__title { font-size: var(--mtg-text-sm); }
  .mtg-shell__bar .mtg-modes__item {
    min-height: 30px; min-block-size: 30px;
    padding: 2px var(--mtg-space-2); font-size: var(--mtg-text-xs);
  }
  .mtg-shell > .mtg-subs { padding-block: 2px; }
  .mtg-shell > .mtg-subs > .mtg-subs__item {
    min-height: ${String(TOUCH_TARGET_PX)}px; min-block-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 2px 10px; font-size: var(--mtg-text-xs);
  }
  .mtg-shell__bar > .mtg-setpick { flex: 0 1 15rem; gap: var(--mtg-space-1); }
  .mtg-shell__bar .mtg-setpick__name { font-size: var(--mtg-text-xs); }
  .mtg-shell__bar .mtg-setpick__select { min-height: 34px; min-block-size: 34px; padding-block: 2px; }
  .mtg-shell__bar .mtg-setpick .mtg-format-select > :is(input, select, button) {
    min-height: 34px; min-block-size: 34px; padding-block: 2px;
  }
  .mtg-shell__bar .mtg-setpick .mtg-format-select > input {
    font-size: var(--mtg-text-xs); padding-inline: var(--mtg-space-2) 2.25rem;
  }
  .mtg-shell__bar .mtg-setpick .mtg-format-select > .mtg-format-select__native {
    flex: 0 0 2.25rem; inline-size: 2.25rem;
  }
  .mtg-shell__bar .mtg-setpick .mtg-format-select__clear {
    min-inline-size: 2rem; inline-size: 2rem; inset-inline-end: 2.5rem; padding: 0;
  }
}
`;

const CONTROLS = `
.mtg-btn, .mtg-select {
  appearance: none; cursor: pointer; font: inherit; font-size: var(--mtg-text-sm); font-weight: 500;
  padding: var(--mtg-space-1) var(--mtg-space-3);
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-raised); color: var(--mtg-ink);
  box-shadow: var(--mtg-shadow-raised);
  transition: border-color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-btn {
  align-items: center; justify-content: center;
  gap: var(--mtg-space-1); text-align: center; text-decoration: none;
}
.mtg-btn:where(a:not([hidden])) { display: inline-flex; }
.mtg-btn:hover:not(:disabled), .mtg-select:hover:not(:disabled) { border-color: var(--mtg-accent); }
.mtg-select {
  min-inline-size: 0; max-inline-size: 100%;
  padding-inline-end: calc(0.875rem + 2 * var(--mtg-space-3));
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='m4 6 4 4 4-4' fill='none' stroke='%236b7280' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-size: 0.875rem;
  background-position: right var(--mtg-space-3) center;
}
.mtg-select:dir(rtl) { background-position: left var(--mtg-space-3) center; }
@media (forced-colors: active) {
  .mtg-select { appearance: auto; background-image: none; padding-inline-end: var(--mtg-space-3); }
}
.mtg-btn:active:not(:disabled) { background: var(--mtg-surface-sunken); }
.mtg-btn[data-variant='primary'] {
  background: var(--mtg-accent); border-color: var(--mtg-accent); color: var(--mtg-accent-ink);
  font-weight: 600;
}
.mtg-btn[data-variant='primary']:hover:not(:disabled, [aria-pressed='true']) { background: var(--mtg-accent-hover); border-color: var(--mtg-accent-hover); }
.mtg-btn[data-variant='primary']:active:not(:disabled, [aria-pressed='true']) { background: var(--mtg-accent); border-color: var(--mtg-accent); }
.mtg-btn[aria-pressed='true'] { background: var(--mtg-accent-soft); border-color: var(--mtg-accent); color: var(--mtg-ink); }
/* Last, so it beats the variant and pressed rules above: a disabled primary is
   disabled first and primary second. The legal-move row in views.ts orders its
   own disabled rule the same way for the same reason. The sealed builder's
   "Play this deck" spends most of its life disabled and must not keep the
   accent fill while it does nothing. */
.mtg-btn:disabled { color: var(--mtg-ink-faint); cursor: not-allowed; background: var(--mtg-surface-sunken); border-color: var(--mtg-line); }
.mtg-select:disabled { color: var(--mtg-ink-faint); cursor: not-allowed; background-color: var(--mtg-surface-sunken); border-color: var(--mtg-line); }

/* A game's technical name, folded shut wherever one is offered: the sealed
   builder's toolbar and the replay toolbar draw the same disclosure, which is
   the point (\`../routes/game-details.ts\`). The values are strings a person
   copies rather than reads, so they are monospaced, and the whole thing is the
   size of a note because nothing in it is a control. */
.mtg-gamedetails { font-size: var(--mtg-text-xs); }
.mtg-gamedetails > summary { cursor: pointer; color: var(--mtg-ink-muted); padding: var(--mtg-space-1) 0; }
.mtg-gamedetails[open] > summary { color: var(--mtg-ink); }
.mtg-gamedetails__list {
  display: grid; grid-template-columns: auto minmax(0, 1fr);
  gap: var(--mtg-space-1) var(--mtg-space-3);
  margin: var(--mtg-space-1) 0 0;
  color: var(--mtg-ink-muted);
}
.mtg-gamedetails__list dt { color: var(--mtg-ink-faint); }
.mtg-gamedetails__list dd { margin: 0; font-family: var(--mtg-font-mono); overflow-wrap: anywhere; }

/* A text field in a toolbar, sized and colored off the button beside it so the
   pool search does not read as a foreign control dropped into the row. The
   width is a floor rather than a fixed size: it has to hold a card name, and a
   narrow toolbar is allowed to give it less. */
.mtg-input {
  appearance: none; font: inherit; font-size: var(--mtg-text-sm);
  padding: var(--mtg-space-1) var(--mtg-space-2);
  min-width: 12rem; max-width: 100%;
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-sunken); color: var(--mtg-ink);
}
.mtg-input:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 1px; }
.mtg-input::placeholder { color: var(--mtg-ink-faint); }

/* A card face in the Constructed builder, with its copy count under it. The
   count is outside the face because a full face has no foot to put it in. */
.mtg-copies { display: flex; flex-direction: column; gap: var(--mtg-space-1); align-items: center; }
.mtg-copies__count { font-size: var(--mtg-text-xs); color: var(--mtg-ink-muted); }
/* The face the next move acts on, in the Constructed collection (mtg-d0y1). A
   click there reads a card rather than playing one, so the outline is what says
   which card the double click and the right click are about. The face's own
   selected state still means "played in the deck", which is a different fact
   about a different pile and stays separately visible. */
.mtg-copies[data-picked='true'] {
  outline: 2px solid var(--mtg-accent); outline-offset: 2px; border-radius: var(--mtg-radius-sm);
}

.mtg-panel {
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
  box-shadow: var(--mtg-shadow-raised);
}
.mtg-panel__head {
  display: flex; align-items: baseline; gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  border-bottom: 1px solid var(--mtg-line);
}
.mtg-panel__title { font-size: var(--mtg-text-sm); font-weight: 600; letter-spacing: 0.01em; }
.mtg-panel__note { font-size: var(--mtg-text-xs); color: var(--mtg-ink-faint); }
.mtg-panel__body { padding: var(--mtg-space-4); }

.mtg-empty {
  display: flex; flex-direction: column; gap: var(--mtg-space-2);
  padding: var(--mtg-space-6) var(--mtg-space-5);
  border: 1px dashed var(--mtg-line-strong); border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-sunken); max-width: var(--mtg-measure);
}
.mtg-empty__title { font-weight: 600; }
.mtg-empty__body { color: var(--mtg-ink-muted); font-size: var(--mtg-text-sm); }

.mtg-badge {
  display: inline-flex; align-items: center; gap: var(--mtg-space-1);
  padding: 1px var(--mtg-space-2); border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs); font-weight: 600; letter-spacing: 0.02em;
  background: var(--mtg-surface-inset); color: var(--mtg-ink-muted);
}
.mtg-badge[data-tone='positive'] { color: var(--mtg-positive); }
.mtg-badge[data-tone='negative'] { color: var(--mtg-negative); }
.mtg-badge[data-tone='pending'] { color: var(--mtg-pending); }

.mtg-num { font-family: var(--mtg-font-mono); font-variant-numeric: tabular-nums; }

.mtg-code {
  font-family: var(--mtg-font-mono); font-size: 0.9em;
  padding: 1px var(--mtg-space-1); border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset); color: var(--mtg-ink);
}

.mtg-table { width: 100%; border-collapse: collapse; font-size: var(--mtg-text-sm); }
.mtg-table th, .mtg-table td { padding: var(--mtg-space-2) var(--mtg-space-3); text-align: left; }
.mtg-table th {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint); border-bottom: 1px solid var(--mtg-line);
}
.mtg-table td { border-bottom: 1px solid var(--mtg-line); }
.mtg-table tbody tr:last-child td { border-bottom: 0; }
.mtg-table td[data-align='right'], .mtg-table th[data-align='right'] { text-align: right; }
.mtg-scroll { overflow-x: auto; }
/*
 * Spoken, never drawn.
 *
 * The clip-rect recipe rather than display:none or visibility:hidden, both of
 * which take the element out of the accessibility tree along with the pixels and
 * would make a live region announce nothing at all. Kept 1px rather than 0 for
 * the same reason, and the nowrap so a long sentence is not collapsed into a
 * one-character column before it is read.
 *
 * Four callers, all live regions: the game log's digest (src/log/GameLog.ts),
 * the priority foot, the ask flyout and the beat narrator. Each has to be in the
 * document before its text changes.
 *
 * Fixed rather than absolute, and pinned rather than left where it fell. An
 * absolute box with no offsets sits at its static position, and a 1px box below
 * the fold is scrollable overflow like any other: measured at 844x390 over
 * test/play/landscape-phone.browser.test.ts, the priority foot's region landed
 * at y=492.9 inside a scrolling column and gave the page a 104px scrollbar with
 * every visible thing already fitting. A fixed box contributes to no scroll area
 * at all, and src/routes/play/PlayView.ts records that the element these hang
 * under declares no transform, filter or containment, which is what keeps fixed
 * meaning the viewport here.
 */
.mtg-sr-only { ${SPOKEN_NOT_DRAWN} }
:root[data-mtg-gamepad='true'] :focus {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 2px;
}
`;

export { SPOKEN_NOT_DRAWN };

export const BASE_CSS = `${RESET}${SHELL}${MODES}${CONTROLS}`;
