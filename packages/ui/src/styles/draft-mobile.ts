/**
 * The draft screen on a phone held upright, and the three things the fitted
 * screen it inherits cannot be asked at that size.
 *
 * `mtg-dcxg.5`, 2026-08-23. `./panel.ts` builds this route as a *screen*: a page
 * that fills the viewport exactly once, with the pack scrolling inside its own
 * pane and the rail's commit button pinned under it. Every phone rule that
 * makes that arrangement fit is inside that sheet's `SCREEN_QUERY`, which is
 * `max-height: 34rem` — a phone held sideways. Held upright a phone is 844px
 * tall, none of it fires, and what draws is the desktop screen with its rail
 * stacked underneath. Measured in chrome-headless-shell at 390x844 over
 * `../../test/draft/pack-portrait.browser.test.ts`'s thirteen-card pack:
 *
 *  - `--thumb-w` was still the desktop's 13rem, so `auto-fill` resolved to a
 *    single 348px track. One card per row, thirteen rows, and a grid 1993.84px
 *    long over the DSL examples — longer still on the flagship set the
 *    2026-08-23 sweep photographs, whose faces carry art.
 *  - That grid scrolled inside `.mtg-work__scroll`, a 517.56px pane with
 *    1494px of overflow, while the shell's own main region scrolled too. Two
 *    scrollers on one axis, the inner one holding the whole subject of the page.
 *  - The rail's foot ran from y=770 to y=831 and `./mobile.ts`'s bottom
 *    navigation starts at y=799, so the one irreversible control on the route
 *    was 32px under the tab row.
 *
 * So on a portrait phone this route stops being a screen and becomes what every
 * other route on this phone already is: one document column in the shell's own
 * scroller, with the pack drawn as a grid of thumbnails and the commit pinned
 * above the tab row where a thumb is. The landscape tier is untouched — it is a
 * height query and this is a width one, and they cannot both match — and so is
 * the desk, where the screen is the right arrangement and has been since
 * `mtg-aqxi`.
 */
import { LOYALTY_SHIELD_FLAT } from '@mtg/render-spec';
import { BOTTOM_NAV_REM } from './mobile';
import { cssNumber } from '@mtg/render-spec';
import { TOUCH_TARGET_PX } from './touch';

/**
 * The draft *screen*, wherever it is drawn, rather than the draft route.
 *
 * `mtg-dcxg.12`, 2026-08-23. `.mtg-draft.mtg-screen` is built by exactly two
 * components: `../routes/draft/DraftPack.ts` on the draft route, and
 * `../routes/play/RemoteDraft.ts` on the play route, which is the same screen
 * dealt by a netplay table. Scoped to the draft section's attribute this sheet
 * reached the first and not the second, so a remote draft on an upright phone still
 * drew one card per row inside a nested scroller with its commit bar under the
 * tab row — the three defects below, in the route where two people are actually
 * drafting against each other.
 *
 * The class is the honest subject: these rules are about that screen's
 * arrangement, not about which route the shell happens to be on. Nothing else
 * in the app builds `.mtg-draft`, so the class is as narrow as the attribute
 * was and reaches one more place, which is the fix.
 */
const DRAFT = '.mtg-draft';

/** The phone tier, restated rather than imported as a selector fragment. */
const PHONE_MAX_REM = 40;

/**
 * Share of a planeswalker loyalty shield's height spent on its numeral font
 * size on narrow/coarse Draft pack cards. Keeps the serif glyph box (about
 * 1.38em tall) inside the shield's flat upper band (`LOYALTY_SHIELD_FLAT`).
 */
const MOBILE_SHIELD_FONT_SHARE = LOYALTY_SHIELD_FLAT * 0.68;

/**
 * What the bottom navigation and the safe area under it take at the foot of the
 * screen. `./mobile.ts` computes the same string for its own two uses and keeps
 * it private, and it is a measurement of `./touch.ts`'s 44px floor plus the
 * bar's frame rather than a number chosen to look right.
 */
const BOTTOM_NAV_SPACE = `calc(${String(BOTTOM_NAV_REM)}rem + env(safe-area-inset-bottom))`;

/**
 * Where the top of that navigation actually is.
 *
 * The reserve above is 3rem and carries slack on purpose — it is a clearance a
 * page keeps under its last line. A band drawn *at* it does not want slack: the
 * tab row measures 45px at 390x844 (`./touch.ts`'s 44px floor on the item plus
 * the one-pixel rule along its top), so a commit bar offset by 48 sits three
 * pixels high and the pack scrolls through the gap under it. Derived from the
 * same two numbers the bar is built from rather than from the 45.
 */
const BOTTOM_NAV_HEIGHT = `calc(${String(TOUCH_TARGET_PX)}px + 1px + env(safe-area-inset-bottom))`;

/**
 * The height of the pinned commit bar, derived from what is in it rather than
 * measured off it: `../styles/panel.ts` gives `.mtg-rail__foot` a `space-2` of
 * padding on each side of a button carrying `./touch.ts`'s floor, and one pixel
 * of rule along its top. It came to 61px at 390x844, which is what the page has
 * to leave clear above the navigation so the last row of the pack is reachable.
 */
const COMMIT_BAR = `calc(${String(TOUCH_TARGET_PX)}px + 2 * var(--mtg-space-2) + 1px)`;

export const DRAFT_MOBILE_CSS = `
.mtg-draft__slot {
  inline-size: 100%; max-inline-size: var(--thumb-max); min-inline-size: 0;
  display: flex; flex-direction: column; align-self: start;
}
.mtg-draft__slot > .mtg-card {
  aspect-ratio: 63 / 88; overflow: hidden;
}
.mtg-draft__grade {
  display: block; padding: 2px 6px; text-align: end;
  background: var(--mtg-surface-rail); color: var(--mtg-accent);
  border-block-end: 1px solid var(--mtg-line); font-size: var(--mtg-text-xs);
  font-weight: 600; font-variant-numeric: tabular-nums;
}
.mtg-draft__back { flex: none; white-space: nowrap; }
.mtg-draft__mode-note {
  min-inline-size: 0; max-inline-size: 14rem;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--mtg-accent); font-weight: 600;
}
.mtg-draft__ratings,
.mtg-draft__sort {
  display: inline-flex; flex-wrap: nowrap; gap: 2px; align-items: center; flex: none;
  padding: 2px; border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md); background: var(--mtg-surface-sunken);
}
.mtg-draft__rating-pill,
.mtg-draft__sort-pill {
  min-inline-size: 0; padding: 2px var(--mtg-space-2);
  font-size: var(--mtg-text-xs); white-space: nowrap;
  border: 1px solid transparent; border-radius: calc(var(--mtg-radius-md) - 2px);
  background: transparent; box-shadow: none; color: var(--mtg-ink-muted);
}
.mtg-draft__rating-pill[aria-pressed='true'],
.mtg-draft__sort-pill[aria-pressed='true'] {
  border-color: color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line-strong));
  background: var(--mtg-surface-raised);
  color: var(--mtg-accent);
  box-shadow: var(--mtg-shadow-raised);
  font-weight: 600;
}
.mtg-draft__inspect { flex: 0 0 auto; min-inline-size: 0; padding-inline: var(--mtg-space-2); white-space: nowrap; }
.mtg-draft__details { position: relative; font-size: var(--mtg-text-sm); }
.mtg-draft__details > summary {
  cursor: pointer; padding: var(--mtg-space-1) var(--mtg-space-2);
  list-style: none; white-space: nowrap;
  border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-raised); color: var(--mtg-ink);
}
.mtg-draft__details > summary::-webkit-details-marker { display: none; }
.mtg-draft__details[open] > summary {
  border-color: var(--mtg-accent); background: var(--mtg-surface-inset);
}
.mtg-draft__details > .mtg-strip__setup {
  position: absolute; inset-inline-end: 0; inset-block-start: calc(100% + 4px); z-index: 25;
  display: flex; flex-wrap: wrap; gap: var(--mtg-space-2); padding: var(--mtg-space-2);
  inline-size: min(22rem, 86vw); background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
  box-shadow: var(--mtg-shadow-table);
}
.mtg-draft__details:not([open]) > .mtg-strip__setup { display: none; }
.mtg-draft .mtg-rail__foot > .mtg-btn:not(.mtg-draft__bar-toggle):not(.mtg-draft__inspect) {
  display: inline-flex; flex: 1 1 0; min-inline-size: 0; padding-inline: var(--mtg-space-2);
  transition-property: border-color;
}
.mtg-draft__pick-name { min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mtg-draft .mtg-rail__foot .mtg-draft__dest > .mtg-btn { padding-inline: var(--mtg-space-2); }
/* Keep mobile Draft planeswalker rules down to the trim. Only the last row
   gives up the shield's corner, and the numeral scales with the shield on short
   or narrow screens. */
@media (pointer: coarse), (max-width: ${String(PHONE_MAX_REM)}rem), (max-height: 34rem) {
  .mtg-draft .mtg-work__scroll > .mtg-thumbs--pack .mtg-card[data-size='full']:has(.mtg-card__shield) > .mtg-card__text {
    margin-block-end: 0;
  }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs--pack .mtg-card[data-size='full']:has(.mtg-card__shield) .mtg-card__text > .mtg-card__line:last-child {
    padding-inline-end: var(--shield-w);
  }
  .mtg-draft .mtg-thumbs--pack .mtg-card[data-size='full'] .mtg-card__shield {
    font-size: min(var(--mtg-text-sm), calc(var(--shield-h) * ${cssNumber(MOBILE_SHIELD_FONT_SHARE)}));
    line-height: 1;
  }
}
@media (pointer: coarse) {
  .mtg-draft .mtg-thumbs--pack {
    container-type: normal;
  }
  .mtg-draft .mtg-thumbs--pack .mtg-card[data-interactive='true']:hover {
    transform: none;
  }
  .mtg-draft > .mtg-work[data-rail='shut'] {
    grid-template-columns: minmax(0, 1fr);
  }
  .mtg-draft > .mtg-work[data-rail='shut'] > .mtg-rail {
    display: none;
  }
  .mtg-draft > .mtg-strip {
    flex-wrap: wrap; gap: var(--mtg-space-1) var(--mtg-space-2);
    padding: var(--mtg-space-1) var(--mtg-space-2);
  }
  .mtg-draft > .mtg-strip > .mtg-strip__title {
    font-size: var(--mtg-text-sm); white-space: nowrap;
  }
  .mtg-draft > .mtg-strip > .mtg-strip__note {
    font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  .mtg-draft > .mtg-strip > .mtg-btn,
  .mtg-draft > .mtg-strip > .mtg-draft__details > summary {
    flex: 0 0 auto;
    min-block-size: ${String(TOUCH_TARGET_PX)}px; min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 2px 6px;
    font-size: var(--mtg-text-xs); white-space: nowrap;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .mtg-draft > .mtg-strip > .mtg-draft__details { flex: 0 0 auto; }
  .mtg-draft__ratings { flex: 0 0 auto; flex-wrap: nowrap; overflow-x: visible; scrollbar-width: none; }
  .mtg-draft__ratings::-webkit-scrollbar { display: none; }
  .mtg-draft__sort { flex: 0 0 auto; flex-wrap: nowrap; overflow-x: visible; scrollbar-width: none; }
  .mtg-draft__sort::-webkit-scrollbar { display: none; }
  .mtg-draft .mtg-draft__rating-pill,
  .mtg-draft .mtg-draft__sort-pill {
    flex: 0 0 auto;
    min-block-size: 40px; min-inline-size: 40px; padding: 2px 6px;
    font-size: var(--mtg-text-xs); display: inline-flex; align-items: center; justify-content: center;
  }
  .mtg-draft__pool > .mtg-deck__pane-head {
    flex-wrap: nowrap; align-items: center; gap: var(--mtg-space-2);
    padding: var(--mtg-space-1) var(--mtg-space-2);
  }
  .mtg-draft__pool-toggle {
    min-block-size: 32px; min-inline-size: 0;
    padding: 2px var(--mtg-space-2);
    border-radius: var(--mtg-radius-md);
    font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  .mtg-draft .mtg-rail__foot { gap: var(--mtg-space-1); }
  .mtg-draft .mtg-rail__foot > .mtg-draft__inspect {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px; padding-inline: var(--mtg-space-2);
    font-size: var(--mtg-text-xs);
  }
  .mtg-draft .mtg-rail__foot .mtg-draft__dest > .mtg-btn {
    padding-inline: var(--mtg-space-2);
  }
  .mtg-draft .mtg-rail__foot > .mtg-draft__bar-toggle { min-inline-size: ${String(TOUCH_TARGET_PX)}px; justify-content: center; }
}
.mtg-draft__pool-display { position: relative; margin-inline-start: auto; font-size: var(--mtg-text-xs); }
.mtg-draft__pool-display > summary { cursor: pointer; padding: var(--mtg-space-2); }
.mtg-draft__pool-display > .mtg-toolbar {
  position: absolute; inset-inline-end: 0; inset-block-end: 100%; z-index: 4;
  inline-size: min(24rem, 70vw); padding: var(--mtg-space-2);
  background: var(--mtg-surface-sunken); border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-draft__pool-display:not([open]) > .mtg-toolbar { display: none; }
@media (pointer: coarse) and (min-width: 40.001rem) and (min-height: 34.001rem) {
  .mtg-draft .mtg-work__scroll {
    overflow-x: hidden;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding-inline-end: var(--mtg-space-3);
  }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs--pack {
    inline-size: 100%;
    min-inline-size: 0;
    --thumb-w: 9.75rem;
    --thumb-max: 11.75rem;
    grid-template-columns: repeat(auto-fill, minmax(min(var(--thumb-w), 100%), 1fr));
  }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs--pack:has([data-presentation='printed-card']) {
    --thumb-w: 10.5rem;
    --thumb-max: 12.5rem;
  }
  .mtg-draft .mtg-draft__poolbox {
    min-block-size: 11rem;
    max-block-size: 14rem;
  }
}
@media (max-width: 48rem) {
  .mtg-draft > .mtg-strip {
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 100%;
    min-inline-size: 0;
    flex-wrap: wrap;
    gap: var(--mtg-space-1) var(--mtg-space-2);
    padding: var(--mtg-space-1) var(--mtg-space-2);
  }
  .mtg-draft > .mtg-strip > .mtg-strip__spacer { display: none; }
  .mtg-draft > .mtg-strip > .mtg-strip__title,
  .mtg-draft > .mtg-strip > .mtg-strip__note {
    min-inline-size: 0;
    max-inline-size: 100%;
  }
  .mtg-draft > .mtg-strip > .mtg-btn,
  .mtg-draft > .mtg-strip > .mtg-draft__details,
  .mtg-draft > .mtg-strip > .mtg-draft__ratings,
  .mtg-draft > .mtg-strip > .mtg-draft__sort {
    flex: 0 0 auto;
    max-inline-size: 100%;
  }
  .mtg-draft > .mtg-strip > .mtg-draft__details { margin-inline-start: auto; }
  .mtg-draft > .mtg-strip > .mtg-draft__details > summary {
    max-inline-size: 100%;
    overflow: visible;
    text-overflow: clip;
  }
  .mtg-draft > .mtg-strip > .mtg-draft__mode-note {
    flex: 0 1 auto;
    max-inline-size: 100%;
  }
  .mtg-draft .mtg-draft__ratings { overflow-x: visible; }
  .mtg-draft .mtg-draft__rating-pill { flex: 0 0 auto; }
  .mtg-draft .mtg-draft__sort { overflow-x: visible; }
  .mtg-draft .mtg-draft__sort-pill { flex: 0 0 auto; }
}
@media (max-height: 34rem) {
  .mtg-draft > .mtg-strip {
    flex-wrap: nowrap;
    gap: var(--mtg-space-1);
    padding: var(--mtg-space-1) var(--mtg-space-2);
    padding-inline-end: calc(var(--mtg-space-2) + 42px);
    overflow-x: auto; scrollbar-width: none;
  }
  .mtg-draft > .mtg-strip::-webkit-scrollbar { display: none; }
  .mtg-draft > .mtg-strip > .mtg-strip__spacer { display: block; flex: 1 0 auto; }
  .mtg-draft > .mtg-strip > .mtg-draft__details { margin-inline-start: 0; }
  .mtg-draft > .mtg-strip > .mtg-strip__title,
  .mtg-draft > .mtg-strip > .mtg-strip__note { flex: 0 0 auto; white-space: nowrap; }
  .mtg-draft .mtg-draft__ratings,
  .mtg-draft .mtg-draft__sort { padding: 1px; }
  .mtg-draft .mtg-draft__rating-pill { min-block-size: 38px; }
  .mtg-draft .mtg-draft__sort-pill { min-block-size: 38px; }
  .mtg-draft__details > .mtg-strip__setup {
    max-inline-size: calc(100vw - var(--shell-safe-left, 0px) - var(--shell-safe-right, 0px) - 2 * var(--mtg-space-2));
  }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs--pack {
    --thumb-max: min(11rem, calc((100cqh - 1.5rem) * 63 / 88));
    grid-template-columns: repeat(auto-fill, minmax(min(8rem, var(--thumb-max)), 1fr));
  }
  .mtg-draft__slot { --thumb-w: 8rem; }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs .mtg-card > .mtg-card__bar {
    --pip-box: min(0.8rem, 9cqw); min-block-size: 0; padding: 1px 3px; gap: 2px;
  }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs .mtg-card__name { font-size: calc(min(var(--mtg-text-xs), 8cqw) * var(--name-scale, 1)); }
  .mtg-draft .mtg-work__scroll > .mtg-thumbs .mtg-card__type { font-size: min(var(--mtg-text-xs), 8cqw); }
  .mtg-draft .mtg-work__scroll { flex: 1 1 0; min-block-size: 7.5rem; container-type: size; }
  .mtg-draft > .mtg-work[data-rail='split'] .mtg-draft__pick-name { display: none; }
  .mtg-draft__pool { flex: none; min-block-size: 0; }
  .mtg-draft__pool > .mtg-deck__pane-head {
    flex: none; flex-wrap: nowrap; gap: var(--mtg-space-1); align-items: center;
    padding-block-end: 0;
  }
  .mtg-draft__pool .mtg-deck__pane-note { font-size: var(--mtg-text-xs); }
  .mtg-draft__pool .mtg-deck__pane-title { font-size: var(--mtg-text-sm); }
  .mtg-draft__pool-toggle { font-size: var(--mtg-text-xs); padding-inline: var(--mtg-space-1); }
  .mtg-draft .mtg-draft__poolbox { flex: none; block-size: 4.5rem; min-block-size: 0; max-block-size: 4.5rem; }
  .mtg-draft .mtg-rail__body { padding-block: 0; gap: var(--mtg-space-1); }
  .mtg-draft .mtg-rail__body > .mtg-card {
    flex: none; aspect-ratio: auto; block-size: auto; min-block-size: 0;
    --rules-type: var(--mtg-text-xs);
  }
  .mtg-draft .mtg-rail__body > .mtg-draft__rating { flex: none; margin: 0; font-size: var(--mtg-text-xs); }
  .mtg-draft .mtg-rail__body > .mtg-card > .mtg-card__text {
    flex: 0 0 auto; min-block-size: 0; aspect-ratio: auto;
  }
}
@media (pointer: coarse) and (max-height: 34rem) {
  .mtg-draft .mtg-rail__foot {
    padding: 2px var(--mtg-space-2);
    gap: var(--mtg-space-1);
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  ${DRAFT} .mtg-work__scroll .mtg-thumbs { --thumb-w: 9.5rem; }
  ${DRAFT} .mtg-draft__poolbox > .mtg-thumbs { --thumb-w: 6.5rem; }

  /* 2. One scroller, and it is the shell's.

     The pane that scrolls the pack is what a page fitted to the viewport needs;
     an upright phone is not fitted to the viewport, it is a document, and a
     document with a scroller inside it hands a thumb two gestures for one axis
     and hides the end of whichever one it is not on. So the pane stops being a
     scroller and stops being the only thing allowed to grow, and the column
     runs its full length inside \`.mtg-shell__main\` — the region \`./mobile.ts\`
     already scrolls on every other route at this width. */
  ${DRAFT}.mtg-screen { min-inline-size: 0; max-inline-size: 100%; }
  ${DRAFT}.mtg-screen,
  ${DRAFT}.mtg-screen > .mtg-work { flex: none; min-block-size: 0; }
  ${DRAFT} .mtg-work__scroll {
    flex: none; min-block-size: 0; overflow: visible; overscroll-behavior: auto;
  }
  ${DRAFT} .mtg-rail__body { flex: none; min-block-size: 0; overflow: visible; }

  /* 3. The commit is a bar above the tab row.

     A rail stacked under a pack puts its foot at the end of the document, which
     on this route is the one control that cannot be taken back and the one a
     player presses once per pick. Fixed rather than sticky: sticky pins inside
     the rail's own box, and the rail's box is entirely below the fold while you
     are reading the pack it is about. \`z-index: 2\` is under the navigation's 3,
     so the two bands stack in the order they are reached rather than overlap.

     It is also the whole of the feedback for a tap on a phone this shape: the
     rail below the fold is where the chosen card is drawn, and the label on this
     bar changes from "Pick a card" to the card's name in place. */
  ${DRAFT} .mtg-rail__foot {
    position: fixed; z-index: 2;
    inset-inline: 0; inset-block-end: ${BOTTOM_NAV_HEIGHT};
    padding-inline: max(var(--mtg-space-3), env(safe-area-inset-left)) max(var(--mtg-space-3), env(safe-area-inset-right));
  }
  /* And the document ends above both bands rather than under them, which is the
     defect the sweep photographed: \`.mtg-shell__main\` keeps \`./mobile.ts\`'s
     clearance for the navigation and adds this route's own for the bar. */
  .mtg-shell:has(${DRAFT}.mtg-screen) > .mtg-shell__main {
    padding-block-end: calc(${BOTTOM_NAV_SPACE} + ${COMMIT_BAR});
  }
  /* Folded, the bar is one small tab at the trailing edge and the document
     stops reserving the bar's height for it. */
  ${DRAFT} .mtg-rail__foot:has(> .mtg-draft__bar-toggle:only-child) {
    inset-inline-start: auto; background: transparent; border-block-start: 0;
  }
  .mtg-shell:has(${DRAFT} .mtg-rail__foot > .mtg-draft__bar-toggle:only-child) > .mtg-shell__main {
    padding-block-end: ${BOTTOM_NAV_SPACE};
  }
}
`;
