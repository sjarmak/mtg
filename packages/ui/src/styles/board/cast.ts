/**
 * The staged cast, inside the picker's box.
 *
 * It declares no position, no width and no inset, because it has none of its
 * own: `.mtg-cast` is a second class on `.mtg-picker`, so the placement argument
 * measured in `./picker.ts` — the rail's column, the window's end edge, fixed so
 * a scrolling zone body cannot clip it — carries over unchanged and there is one
 * box on this surface to keep true rather than two.
 *
 * **What does not carry over is the height, so it was measured.** The panel adds
 * a step strip, the aims a finished cast lists and a row of two controls, and
 * the picker's numbers were taken with none of those. Measured in
 * chrome-headless-shell over CDP against `tools/cast-panel.ts`'s page, on a
 * board of six permanents and a full hand where eleven moves are on offer:
 *
 *  - Targets stage, three aims: [1184,535,240,349] at 1440x900,
 *    [1024,435,240,349] at 1280x800, [768,403,240,349] at 1024x768.
 *  - Payment stage: [1184,642,240,242], [1024,542,240,242], [768,510,240,242].
 *
 * It crosses none of the eighteen card slots at any of the six, the page never
 * scrolls sideways, and the panel never scrolls inside itself — 349px at its
 * tallest, against a 60vh cap that is 460px at the shortest of the three.
 *
 * What it does cover is the rail behind it: three to seven of the eleven moves,
 * depending on the stage and the viewport. That is the panel being the active
 * task rather than a defect — the moves it hides are the ones a player who is
 * halfway through a cast is not making — and Escape, a second click on the card,
 * or Cancel gives the whole list back in one stroke.
 *
 * What is here is the inside of the panel: the step strip at the top, the
 * sentence being asked, the aims a finished cast lists, and the row holding Back
 * and Cancel. Only the strip needs a rule that is not spacing. It is an ordered
 * list, so it arrives with a marker and an indent that would put the first step
 * off the panel's edge, and the current step is marked by `aria-current` rather
 * than by a class — the attribute is what a screen reader reads, and keying the
 * highlight on the same attribute is what stops the two from disagreeing. The
 * mark is ink and an underline rather than weight, because the strip is a
 * micro-label and DESIGN.md's rule already puts every one of those at 600, so
 * weight is a channel this strip has spent (`test/polish.test.ts` sweeps it).
 *
 * This block sits after `./picker.ts` in the cascade for the ordinary reason:
 * `.mtg-cast__step[aria-current='step']` and the picker's own rules never tie,
 * but `.mtg-cast` sharing a box with `.mtg-picker` means anything here that did
 * tie should win, and being later is what makes that true without inflating a
 * selector.
 */
import { MICRO_LABEL } from '@mtg/render-spec';

export const CAST_CSS = `
.mtg-inline-cast {
  display: flex; align-items: center; flex-wrap: wrap;
  gap: var(--mtg-space-1); padding: var(--mtg-space-1);
  background: var(--mtg-surface-rail);
}
.mtg-inline-cast > .mtg-picker__title {
  flex: 1 1 8rem; min-inline-size: 0; overflow-wrap: anywhere;
}
.mtg-inline-cast > .mtg-btn {
  flex: none;
  padding-inline: var(--mtg-space-2); font-size: var(--mtg-text-xs);
  min-block-size: 28px;
}
@media (pointer: coarse) {
  .mtg-inline-cast > .mtg-btn { min-block-size: 44px; }
}
.mtg-card-popover {
  --popover-max-w: calc(
    100vw - var(--popover-safe-left, env(safe-area-inset-left, 0px)) -
      var(--popover-safe-right, env(safe-area-inset-right, 0px)) - 16px
  );
  --popover-max-h: calc(
    100dvh - var(--popover-safe-top, env(safe-area-inset-top, 0px)) -
      var(--popover-safe-bottom, env(safe-area-inset-bottom, 0px)) - 16px
  );
  position: fixed; z-index: 50;
  left: 0; top: 0;
  transform: translate3d(var(--popover-x, 50vw), var(--popover-y, 50vh), 0);
  scroll-margin-top: var(--popover-safe-top, env(safe-area-inset-top, 0px));
  scroll-margin-right: var(--popover-safe-right, env(safe-area-inset-right, 0px));
  scroll-margin-bottom: var(--popover-safe-bottom, env(safe-area-inset-bottom, 0px));
  scroll-margin-left: var(--popover-safe-left, env(safe-area-inset-left, 0px));
  max-inline-size: min(20rem, var(--popover-max-w));
  max-block-size: min(65dvh, var(--popover-max-h));
  overflow-y: auto;
}
.mtg-card-popover > .mtg-inline-cast {
  inline-size: min(14rem, var(--popover-max-w));
  border: 1px solid var(--mtg-accent);
  border-radius: var(--mtg-radius-md);
  background: color-mix(in oklab, var(--mtg-surface-rail) 96%, transparent);
  box-shadow: var(--mtg-shadow-table);
  padding: var(--mtg-space-2);
  gap: var(--mtg-space-1);
}
.mtg-card-popover > .mtg-inline-cast > .mtg-picker__title {
  flex: 1 0 100%;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mtg-card-popover > .mtg-inline-cast > .mtg-btn {
  flex: 1 0 auto;
  max-inline-size: 100%;
  white-space: nowrap;
}
.mtg-card-popover > .mtg-inline-cast > .mtg-btn[data-variant='primary'] {
  flex: 1 0 100%;
}
.mtg-card-popover > .mtg-picker {
  position: static; width: auto; min-inline-size: min(12.5rem, var(--popover-max-w)); max-inline-size: 100%; max-height: none;
  border-color: var(--mtg-accent);
  background: color-mix(in oklab, var(--mtg-surface-rail) 96%, transparent);
}
.mtg-card-popover > .mtg-picker > .mtg-picker__controls {
  flex-wrap: wrap;
}
.mtg-card-popover > .mtg-picker > .mtg-picker__controls > .mtg-btn {
  flex: 0 0 auto;
  white-space: nowrap;
}
.mtg-card-popover > .mtg-cast > .mtg-cast__controls {
  flex-wrap: wrap;
}
.mtg-card-popover > .mtg-cast > .mtg-cast__controls > .mtg-btn {
  flex: 1 0 auto;
  padding-inline: var(--mtg-space-2);
  max-inline-size: 100%;
  white-space: nowrap;
}
.mtg-card-popover > .mtg-hand-choice {
  inline-size: min(16.5rem, var(--popover-max-w));
  gap: var(--mtg-space-1);
  padding: var(--mtg-space-2);
  box-shadow: var(--mtg-shadow-table);
}
.mtg-card-popover > .mtg-hand-choice > .mtg-cast__ask {
  flex: none;
}
.mtg-card-popover > .mtg-hand-choice > .mtg-cast__controls {
  flex-wrap: wrap;
  margin-inline-start: 0;
}
.mtg-card-popover > .mtg-hand-choice > .mtg-cast__controls > .mtg-btn {
  flex: 1 0 auto;
  padding-inline: var(--mtg-space-2);
  min-block-size: 32px;
  max-inline-size: 100%;
  white-space: nowrap;
}
.mtg-card-popover > .mtg-hand-choice > .mtg-cast__controls > .mtg-btn[data-variant='primary'] {
  flex: 1 0 100%;
}
@media (pointer: coarse) {
  .mtg-card-popover > .mtg-picker > .mtg-picker__controls > .mtg-btn,
  .mtg-card-popover > .mtg-cast > .mtg-cast__controls > .mtg-btn,
  .mtg-card-popover > .mtg-hand-choice > .mtg-cast__controls > .mtg-btn {
    min-block-size: 44px;
  }
}
.mtg-hand-cast {
  flex: none; min-inline-size: 0;
}
.mtg-hand-cast > .mtg-inline-cast {
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-sm);
}
.mtg-hand-cast .mtg-picker__title {
  flex: 1 1 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
@media (pointer: coarse) {
  .mtg-hand-cast .mtg-btn:first-of-type { min-inline-size: 64px; }
}
.mtg-board__side:has(> .mtg-hand-cast[data-placement='above']) > .mtg-zone[data-tone='rail'] { order: 1; }
.mtg-hand-cast[data-placement='above'] > .mtg-inline-cast {
  margin-inline-start: var(--hand-cast-offset, 0px);
  inline-size: max-content; max-inline-size: min(24rem, 100%); flex-wrap: nowrap;
}
.mtg-hand-cast[data-placement='above'] .mtg-picker__title { order: 1; flex: 0 1 auto; }
.mtg-cast__steps {
  display: flex; gap: var(--mtg-space-2); margin: 0; padding: 0; list-style: none;
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
}
.mtg-cast__step[aria-current='step'] {
  color: var(--mtg-accent);
  text-decoration: underline; text-underline-offset: 0.25em;
}
.mtg-cast__ask {
  display: flex; align-items: center; gap: var(--mtg-space-1);
  margin: 0; font-size: var(--mtg-text-sm); color: var(--mtg-ink);
}
.mtg-cast__cost { color: var(--mtg-ink-faint); }
.mtg-cast__aims {
  display: flex; flex-direction: column; gap: var(--mtg-space-1);
  margin: 0; padding: 0; list-style: none;
  font-size: var(--mtg-text-xs); color: var(--mtg-ink-faint);
}
.mtg-cast__controls { display: flex; flex-wrap: wrap; gap: var(--mtg-space-1); }
.mtg-cast__controls > .mtg-btn { flex: 1 1 auto; white-space: normal; text-align: center; }

.mtg-board__lanes > .mtg-hand-choice {
  position: static; width: auto; max-height: none; min-width: 0;
  flex: none; flex-flow: row wrap; align-items: center;
  padding: var(--mtg-space-1) var(--mtg-space-2); box-shadow: none;
}
.mtg-hand-choice > .mtg-cast__ask { flex: 1 1 11rem; }
.mtg-hand-choice > .mtg-cast__controls { margin-inline-start: auto; }
.mtg-hand-choice > .mtg-picker__list {
  order: 1; flex: 1 0 100%; min-width: 0; flex-direction: row; overflow-x: auto;
}
.mtg-hand-choice > .mtg-picker__list > .mtg-choice {
  flex: none; width: max-content; container-type: normal;
}
.mtg-hand-choice .mtg-choice[aria-pressed='true'] { outline: 2px solid var(--mtg-accent); outline-offset: -2px; }

/* A landscape target bar takes a lane of its own rather than painting over
   the targets. Only alternatives scroll; Done, Back and Cancel stay in reach. */
.mtg-target-bar { order: -1; flex: none; min-width: 0; }
.mtg-target-bar[data-targeting] {
  display: flex; justify-content: center;
  padding: var(--mtg-space-1) var(--mtg-space-2);
  background: transparent;
}
.mtg-target-bar[data-targeting] > .mtg-cast {
  max-inline-size: min(46rem, 100%);
  padding: 5px 10px;
  border: 1px solid var(--mtg-accent);
  border-radius: var(--mtg-radius-lg);
  background: color-mix(in oklab, var(--mtg-surface-rail) 96%, transparent);
  box-shadow: var(--mtg-shadow-raised);
}
.mtg-target-bar[data-targeting] .mtg-cast__ask {
  font-size: var(--mtg-text-xs); font-weight: 600;
}
.mtg-target-bar[data-targeting] .mtg-cast__controls > .mtg-btn {
  padding-inline: var(--mtg-space-2);
  border-radius: var(--mtg-radius-md);
  font-size: var(--mtg-text-xs);
}
.mtg-target-bar > .mtg-cast {
  position: static; width: auto; max-height: none; overflow: visible;
  flex-direction: row; align-items: center; gap: var(--mtg-space-2);
  padding: var(--mtg-space-1) var(--mtg-space-2); box-shadow: none;
}
.mtg-target-bar :is(.mtg-cast__steps, .mtg-steps__hint) { display: none; }
.mtg-target-bar .mtg-picker__title { display: none; }
.mtg-target-bar :is(.mtg-picker__title, .mtg-cast__ask) { flex: 0 1 auto; }
.mtg-target-bar :is(.mtg-picker__list, .mtg-cast__aims) {
  min-width: 0; flex: 0 1 auto; flex-direction: row; overflow-x: auto;
}
.mtg-target-bar .mtg-picker__list { flex: 1 1 auto; max-inline-size: 100%; }
.mtg-target-bar .mtg-cast__aims { max-inline-size: 20%; }
/* Confirm stage bar (e.g. searchLibrary "Found: Squadron Hawk" + Back + Confirm):
   keep summary, secondary controls, and primary Confirm cleanly aligned in one bar
   with rounded-lg corners so Confirm never overlaps a pill arc or sibling button. */
.mtg-target-bar > .mtg-cast[data-stage='confirm'] {
  flex-wrap: wrap; align-items: center; gap: 6px 10px;
  padding: 6px 12px;
}
.mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-cast__aims {
  flex: 1 1 auto; max-inline-size: none; min-inline-size: 0;
  overflow: visible; color: var(--mtg-ink); font-size: var(--mtg-text-sm);
}
.mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-cast__controls {
  order: 1; flex: none; margin-inline-start: auto;
}
.mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-picker__list {
  order: 2; flex: none; overflow: visible; margin-inline-start: 0;
}
.mtg-target-bar > .mtg-cast[data-stage='confirm'] > .mtg-picker__list > .mtg-choice {
  padding: 6px 14px; border-radius: var(--mtg-radius-md);
  background: var(--mtg-accent); border-color: var(--mtg-accent);
  color: var(--mtg-accent-ink); font-weight: 600;
}
/* These choices size the horizontal list by their labels. The vertical
   list's full-width inline-size container hides that intrinsic width. */
.mtg-target-bar .mtg-picker__list > .mtg-choice {
  flex: none; width: max-content; container-type: normal; white-space: nowrap;
}
.mtg-target-bar .mtg-cast__aim { flex: none; max-inline-size: 100%; overflow-wrap: anywhere; }
.mtg-target-bar .mtg-cast__controls { margin-inline-start: auto; flex: none; }
.mtg-scry-panel {
  order: -1; flex: none; min-inline-size: 0;
  max-block-size: 100%; overflow-y: auto; -webkit-overflow-scrolling: touch;
  display: flex; flex-direction: column; gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: color-mix(in oklab, var(--mtg-surface-rail) 96%, transparent);
  border-bottom: 1px solid var(--mtg-accent);
  box-shadow: var(--mtg-shadow-table);
}
.mtg-scry-panel[data-peeking='true'] {
  padding: var(--mtg-space-1) var(--mtg-space-2); gap: 0;
  overflow: visible;
}
.mtg-scry-panel__head {
  display: flex; align-items: center; flex-wrap: wrap; gap: var(--mtg-space-2);
}
.mtg-scry-panel__summary {
  font-size: var(--mtg-text-xs); color: var(--mtg-ink-muted);
}
.mtg-scry-panel__controls {
  margin-inline-start: auto; display: flex; align-items: center; flex-wrap: wrap; gap: var(--mtg-space-1);
}
.mtg-scry-panel__cards {
  display: flex; align-items: flex-start; justify-content: safe center; gap: var(--mtg-space-2);
  overflow-x: auto; -webkit-overflow-scrolling: touch;
  padding-block-end: var(--mtg-space-1);
}
.mtg-scry-card {
  flex: 0 0 clamp(7.5rem, 13vw, 10rem); inline-size: clamp(7.5rem, 13vw, 10rem);
  display: flex; flex-direction: column; gap: var(--mtg-space-1);
  padding: var(--mtg-space-1);
  border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-inset);
}
.mtg-scry-card[data-bucket='top'] { border-color: var(--mtg-accent); }
.mtg-scry-card[data-bucket='rest'] { opacity: 0.9; }
.mtg-scry-card__badge {
  ${MICRO_LABEL}
  text-align: center; color: var(--mtg-ink-muted);
}
.mtg-scry-card[data-bucket='top'] > .mtg-scry-card__badge { color: var(--mtg-accent); }
.mtg-scry-card__face { width: 100%; cursor: pointer; }
.mtg-scry-card__face > .mtg-card { --card-w: 100%; width: 100%; --rules-type: var(--mtg-text-sm); }
.mtg-scry-card__actions,
.mtg-scry-card__order {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px;
}
.mtg-scry-card__actions > .mtg-btn,
.mtg-scry-card__order > .mtg-btn,
.mtg-scry-card__inspect,
.mtg-jhoira-card__cast {
  min-inline-size: 0; padding: 4px var(--mtg-space-1);
  font-size: var(--mtg-text-xs); text-align: center;
}
.mtg-jhoira-card[data-castable='false'] { opacity: 0.68; }
.mtg-jhoira-panel__targets {
  display: flex; align-items: flex-start; gap: var(--mtg-space-3);
  flex-wrap: wrap;
}
.mtg-jhoira-panel__choices {
  flex: 1 1 14rem; min-inline-size: 0;
  display: flex; flex-direction: column; gap: var(--mtg-space-1);
  max-block-size: 45vh; overflow-y: auto; -webkit-overflow-scrolling: touch;
}
@media (pointer: coarse) {
  .mtg-scry-panel__controls > .mtg-btn,
  .mtg-scry-card__actions > .mtg-btn,
  .mtg-scry-card__order > .mtg-btn,
  .mtg-scry-card__inspect,
  .mtg-jhoira-card__cast {
    min-block-size: 44px;
  }
}
.mtg-card-choices {
  order: -1; display: flex; align-items: flex-start; gap: var(--mtg-space-2);
  overflow-x: auto; -webkit-overflow-scrolling: touch;
  flex: none; min-inline-size: 0; padding: var(--mtg-space-2) var(--mtg-space-3);
  max-block-size: 36vh; background: var(--mtg-surface-rail);
  border-bottom: 1px solid var(--mtg-line-strong);
}
.mtg-card-choices > .mtg-slot {
  flex: 0 0 clamp(7rem, 11vw, 9.5rem); inline-size: clamp(7rem, 11vw, 9.5rem);
}
.mtg-cast:has([data-card-options]) > .mtg-picker__list {
  flex: 1 1 100%; flex-direction: row; overflow-x: auto; padding: 4px;
}
.mtg-target-bar > .mtg-cast:has([data-card-options]) { flex-wrap: wrap; }
.mtg-picker__list[data-card-options] > .mtg-card {
  --card-w: clamp(6rem, 26dvh, 8rem); flex: 0 0 var(--card-w);
}
.mtg-picker__list[data-card-options] .mtg-card__name {
  white-space: normal; overflow-wrap: anywhere;
}
.mtg-target-bar > .mtg-cast:has([data-action-options]) { flex-wrap: wrap; }
.mtg-target-bar .mtg-picker__list[data-action-options] {
  flex: 1 1 100%; flex-direction: column; overflow: visible;
}
.mtg-picker__list[data-action-options] > .mtg-choice {
  width: 100%; min-block-size: 44px; white-space: normal;
}
/* A single confirmation must never scroll under its neighboring controls.
   A long summary can take a second line; multiple alternatives still scroll. */
.mtg-target-bar > .mtg-cast:has(.mtg-picker__list > .mtg-choice:only-child) { flex-wrap: wrap; }
.mtg-target-bar .mtg-picker__list:has(> .mtg-choice:only-child) {
  flex: 1 0 auto; max-inline-size: 100%;
}
.mtg-target-bar .mtg-picker__list > .mtg-choice:only-child {
  max-inline-size: 100%; white-space: normal;
}
@media (orientation: portrait) and (pointer: coarse) {
  .mtg-target-bar > .mtg-cast { flex-wrap: wrap; }
  .mtg-target-bar .mtg-cast__controls { max-inline-size: 100%; flex-wrap: wrap; }
}
`;
