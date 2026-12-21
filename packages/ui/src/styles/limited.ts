import { FULL_FACE_WIDTH_REM } from '@mtg/card-geometry';
import { BOTTOM_NAV_REM, PHONE_MAX_REM } from './mobile';
import { BUILDER_FRAME_QUERY } from './deck';
import { cssNumber } from '@mtg/render-spec';
import { SCREEN_MAX_REM } from './panel';
import { TOUCH_TARGET_PX } from './touch';

export const LIMITED_CSS = `
.mtg-limited__organize { display: flex; flex-wrap: wrap; gap: var(--mtg-space-2); }
.mtg-limited__organize .mtg-toolbar { flex-wrap: wrap; gap: var(--mtg-space-1); }
.mtg-limited__back { flex: none; white-space: nowrap; }
.mtg-limited__auto-lands { flex: none; white-space: nowrap; }
.mtg-limited__select-shown { flex: none; }
[data-builder='limited'] .mtg-deck__pane-head { gap: var(--mtg-space-1); }
[data-builder='limited'] .mtg-limited__pool-actions { inline-size: 100%; flex: none; flex-wrap: wrap; }
[data-builder='limited'][data-touch-quick='true'] .mtg-limited__pool-actions { display: none; }
[data-builder='limited'] .mtg-limited__organize { flex-basis: 100%; }
[data-builder='limited'] .mtg-limited__deck-tools { inline-size: 100%; min-inline-size: 0; }
[data-builder='limited'] .mtg-strips[data-density='full'] {
  inline-size: 100%;
  max-inline-size: calc(var(--strip-columns) * 8.75rem + (var(--strip-columns) - 1) * var(--mtg-space-3));
}
[data-builder='limited'] .mtg-strips[data-density='full'][data-unstacked='true'] .mtg-strips__stack {
  max-block-size: none; overflow: visible;
}
[data-builder='limited'] .mtg-strips[data-density='full'][data-unstacked='true'] .mtg-strips__card {
  block-size: auto; overflow: visible;
}
.mtg-limited__details, .mtg-pane-controls { position: relative; font-size: var(--mtg-text-sm); }
.mtg-limited__details > summary, .mtg-pane-controls > summary, .mtg-basics-disclosure > summary {
  cursor: pointer; padding: var(--mtg-space-1) var(--mtg-space-2); white-space: nowrap;
}
.mtg-limited__details > summary {
  list-style: none;
  border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-raised); color: var(--mtg-ink);
}
.mtg-limited__details > summary::-webkit-details-marker { display: none; }
.mtg-limited__details[open] > summary {
  border-color: var(--mtg-accent); background: var(--mtg-surface-inset);
}
.mtg-basics-disclosure > summary { min-block-size: ${String(TOUCH_TARGET_PX)}px; box-sizing: border-box; }
.mtg-basics-disclosure > summary .mtg-manabar__lands { display: inline-flex; }
.mtg-basics-disclosure .mtg-manabar { flex-wrap: wrap; }
.mtg-manabar__nonbasics {
  grid-column: 1 / -1;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.35;
}
.mtg-basics-portal {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding:
    max(var(--mtg-space-2), env(safe-area-inset-top, 0px))
    max(var(--mtg-space-2), env(safe-area-inset-right, 0px))
    max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px))
    max(var(--mtg-space-2), env(safe-area-inset-left, 0px));
  background: rgba(0, 0, 0, 0.45);
}
.mtg-basics-portal > .mtg-manabar {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: stretch;
  gap: var(--mtg-space-2);
  inline-size: min(32rem, 100%);
  max-block-size: calc(100dvh - 2rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  overflow-y: auto;
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-md);
  box-shadow: var(--mtg-shadow-table);
}
.mtg-basics-portal > .mtg-manabar > .mtg-manabar__lands {
  grid-column: 1 / -1;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--mtg-text-sm);
}
.mtg-basics-portal > .mtg-manabar > .mtg-manabar__note {
  grid-column: 1 / -1;
}
.mtg-basics-portal > .mtg-manabar > .mtg-toolbar__spacer { display: none; }
.mtg-basics-portal > .mtg-manabar > .mtg-manabar__color {
  justify-content: space-between;
  padding: 2px 4px;
  background: var(--mtg-surface-inset);
  border-radius: var(--mtg-radius-sm);
}
.mtg-basics-portal > .mtg-manabar > .mtg-btn {
  min-block-size: ${String(TOUCH_TARGET_PX)}px;
}
.mtg-basics-portal .mtg-manabar__step {
  min-inline-size: ${String(TOUCH_TARGET_PX)}px;
  min-block-size: ${String(TOUCH_TARGET_PX)}px;
  flex: none;
}
.mtg-limited__details > .mtg-toolbar, .mtg-pane-controls > .mtg-toolbar {
  padding: var(--mtg-space-2); max-inline-size: 100%;
  background: var(--mtg-surface-raised); border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-md); box-shadow: var(--mtg-shadow-table);
}
.mtg-deck__pane-head > details[open] { flex-basis: 100%; }
[data-builder='limited'] .mtg-builder__bar { position: relative; }
[data-builder='limited'] .mtg-builder__bar > details { position: static; }
[data-builder='limited'] .mtg-builder__bar > details > .mtg-toolbar {
  position: absolute; inset-inline-end: 0; inset-block-start: calc(100% + 4px); z-index: 35;
  flex-direction: column; align-items: stretch; gap: var(--mtg-space-2);
  inline-size: min(22rem, 86vw); max-inline-size: none;
  max-block-size: 70dvh; overflow: auto;
}
[data-builder='limited'] .mtg-copies { display: flex; flex-direction: column; }
[data-builder='limited'] .mtg-builder__bar {
  gap: var(--mtg-space-2); min-inline-size: 0; max-inline-size: 100%; box-sizing: border-box;
}
[data-builder='limited'] .mtg-builder__bar > .mtg-btn,
[data-builder='limited'] .mtg-builder__bar > .mtg-limited__details {
  font-size: var(--mtg-text-xs); padding-inline: var(--mtg-space-2);
}
[data-builder='limited'] .mtg-builder__bar > .mtg-limited__details { padding-inline: 0; }
[data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] {
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--mtg-space-2);
}
[data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] > .mtg-deck__column { display: contents; }
[data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] .mtg-deck__column-head { grid-column: 1 / -1; }
[data-builder='limited'] [data-pane='pool'] .mtg-copies { min-inline-size: 0; inline-size: min(100%, 12rem); justify-self: center; }
[data-builder='limited'] [data-pane='pool'] .mtg-copies > .mtg-card {
  --card-w: 100%; --rules-type: var(--mtg-text-sm); inline-size: 100%; flex: none; overflow: hidden;
}
[data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full']:has([data-presentation='printed-card']) {
  grid-template-columns: repeat(auto-fill, min(${cssNumber(FULL_FACE_WIDTH_REM)}rem, 100%));
}
[data-builder='limited'] [data-pane='pool'] .mtg-copies:has(> [data-presentation='printed-card']) {
  inline-size: min(100%, ${cssNumber(FULL_FACE_WIDTH_REM)}rem);
}
@media (pointer: coarse) {
  [data-builder='limited'] .mtg-builder__bar > details > summary {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    box-sizing: border-box;
    display: inline-flex; align-items: center; justify-content: center;
  }
  [data-builder='limited'] .mtg-strips[data-density='full'] .mtg-strips__stack {
    max-block-size: none;
  }
  [data-builder='limited'] .mtg-manabar {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(min(8.5rem, 100%), 1fr));
  }
  [data-builder='limited'] .mtg-manabar__lands,
  [data-builder='limited'] .mtg-manabar__note,
  [data-builder='limited'] .mtg-manabar > .mtg-btn { grid-column: 1 / -1; }
  [data-builder='limited'] .mtg-manabar__color { justify-content: space-between; }
  [data-builder='limited'] .mtg-manabar__step {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px; min-block-size: ${String(TOUCH_TARGET_PX)}px; flex: none;
  }
}
@media not all and ${BUILDER_FRAME_QUERY} {
  [data-builder='limited'] .mtg-deck__pane-scroll { overflow: visible; }
  [data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] {
    grid-template-columns: repeat(auto-fill, minmax(min(11rem, 100%), 1fr));
  }
}
/* Slim inline filter & deck strips on phones (portrait & landscape): zero blocking drawer. */
@media (max-width: ${String(PHONE_MAX_REM)}rem), (max-height: ${String(SCREEN_MAX_REM)}rem) {
  [data-builder='limited'] .mtg-builder__above > .mtg-play__notes,
  [data-builder='limited'] .mtg-deck__pane-title,
  [data-builder='limited'] .mtg-deck__expand,
  [data-builder='limited'] .mtg-deck__pane-note {
    display: none;
  }
  [data-builder='limited'] .mtg-deck__pane-head {
    display: flex; flex-direction: column; align-items: stretch;
    gap: 4px; padding: 3px 2px; min-block-size: 0;
    overflow: visible;
    border-bottom: 1px solid var(--mtg-line);
  }
  [data-builder='limited'] .mtg-limited__filters,
  [data-builder='limited'] .mtg-limited__deck-tools,
  [data-builder='limited'] .mtg-limited__organize {
    display: flex; flex-direction: row; flex-wrap: nowrap; align-items: center;
    inline-size: 100%; max-inline-size: 100%; min-inline-size: 0;
    overflow-x: auto; overflow-y: visible; scrollbar-width: none;
  }
  [data-builder='limited'] .mtg-limited__filters::-webkit-scrollbar,
  [data-builder='limited'] .mtg-limited__deck-tools::-webkit-scrollbar,
  [data-builder='limited'] .mtg-limited__organize::-webkit-scrollbar {
    display: none;
  }
  [data-builder='limited'] .mtg-limited__filters::after,
  [data-builder='limited'] .mtg-limited__deck-tools::after,
  [data-builder='limited'] .mtg-limited__organize::after {
    content: ''; position: sticky; inset-inline-end: 0; flex: 0 0 12px; align-self: stretch;
    margin-inline-start: auto; pointer-events: none;
    background: linear-gradient(to right, transparent, var(--mtg-surface-page));
  }
  [data-builder='limited'] .mtg-limited__filters {
    order: -1; gap: 3px;
  }
  [data-builder='limited'] .mtg-limited__filters > *,
  [data-builder='limited'] .mtg-limited__deck-tools > * { flex: none; }
  [data-builder='limited'] .mtg-limited__filters .mtg-btn {
    min-inline-size: 30px; min-block-size: 30px; padding: 2px 6px;
    font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  [data-builder='limited'] .mtg-limited__organize {
    flex: none; flex-basis: auto; gap: 6px;
  }
  [data-builder='limited'] .mtg-limited__organize .mtg-toolbar {
    flex: none; flex-wrap: nowrap; gap: 3px;
  }
  [data-builder='limited'] .mtg-limited__organize .mtg-btn {
    flex: none; min-block-size: 30px; padding: 2px 7px;
    font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  [data-builder='limited'] .mtg-limited__deck-tools {
    order: -1; gap: 6px;
  }
  [data-builder='limited'] .mtg-limited__auto-lands {
    min-block-size: 30px; padding: 2px 10px; font-size: var(--mtg-text-xs);
  }
  [data-builder='limited'] .mtg-basics-disclosure {
    flex: none; position: static;
  }
  [data-builder='limited'] .mtg-basics-disclosure > summary {
    list-style: none; min-block-size: 30px; padding: 2px 8px;
    display: inline-flex; align-items: center; gap: 4px;
    font-size: var(--mtg-text-xs);
    border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
    background: var(--mtg-surface-raised); color: var(--mtg-ink);
  }
  [data-builder='limited'] .mtg-basics-disclosure > summary::-webkit-details-marker { display: none; }
  [data-builder='limited'] .mtg-basics-disclosure[open] > summary {
    border-color: var(--mtg-accent); background: var(--mtg-surface-inset);
  }
  [data-builder='limited'] .mtg-basics-disclosure[open] > .mtg-manabar {
    position: fixed;
    inset-block-start: auto;
    inset-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px));
    inset-inline: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px))) max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
    margin-inline: auto;
    z-index: 40;
    inline-size: min(26rem, calc(100vw - 2 * var(--mtg-space-2)));
    max-block-size: 62dvh; overflow: auto;
    padding: var(--mtg-space-2);
    background: var(--mtg-surface-raised);
    border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
    box-shadow: var(--mtg-shadow-table);
  }
  [data-builder='limited'] .mtg-sample {
    flex: none; border-top: 0; padding-top: 0;
  }
  [data-builder='limited'] .mtg-sample__summary {
    min-block-size: 30px; padding: 2px 8px; white-space: nowrap;
    font-size: var(--mtg-text-xs);
    border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
    background: var(--mtg-surface-raised); color: var(--mtg-ink);
  }
  [data-builder='limited'] .mtg-sample[data-open='true'] {
    position: fixed;
    inset-block-start: auto;
    inset-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px));
    inset-inline: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px))) max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
    margin-inline: auto;
    z-index: 40;
    max-block-size: 68dvh; overflow: auto;
    padding: var(--mtg-space-2);
    background: var(--mtg-surface-raised);
    border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
    box-shadow: var(--mtg-shadow-table);
  }
  [data-builder='limited'] .mtg-last-cuts {
    flex: none; border-block-end: 0; padding-block: 0;
  }
  [data-builder='limited'] .mtg-last-cuts__summary {
    min-block-size: 30px; padding: 2px 8px; white-space: nowrap;
    font-size: var(--mtg-text-xs);
    border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
    background: var(--mtg-surface-raised); color: var(--mtg-ink);
  }
  [data-builder='limited'] .mtg-last-cuts[data-open='true'] {
    position: fixed;
    inset-block-start: auto;
    inset-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px));
    inset-inline: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px))) max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
    margin-inline: auto;
    z-index: 41;
    max-block-size: 72dvh; overflow-y: auto; overflow-x: hidden;
    padding: var(--mtg-space-2);
    background: var(--mtg-surface-raised);
    border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
    box-shadow: var(--mtg-shadow-table);
  }
  [data-builder='limited'] .mtg-swap {
    flex: none; border-block-end: 0; padding-block: 0;
  }
  [data-builder='limited'] .mtg-swap__summary {
    min-block-size: 30px; padding: 2px 8px; white-space: nowrap;
    font-size: var(--mtg-text-xs);
    border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm);
    background: var(--mtg-surface-raised); color: var(--mtg-ink);
  }
  [data-builder='limited'] .mtg-swap[data-open='true'] {
    position: fixed;
    inset-block-start: auto;
    inset-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px));
    inset-inline: max(var(--mtg-space-2), var(--shell-safe-left, env(safe-area-inset-left, 0px))) max(var(--mtg-space-2), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
    margin-inline: auto;
    z-index: 41;
    max-block-size: 76dvh; overflow-y: auto; overflow-x: hidden;
    padding: var(--mtg-space-2);
    background: var(--mtg-surface-raised);
    border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
    box-shadow: var(--mtg-shadow-table);
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  [data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  [data-builder='limited'] .mtg-builder__bar {
    display: flex; flex-wrap: wrap; align-items: center; gap: var(--mtg-space-1);
    padding: var(--mtg-space-1);
  }
  [data-builder='limited'] .mtg-builder__bar > .mtg-toolbar__spacer { display: none; }
  [data-builder='limited'] .mtg-builder__title { flex-basis: 100%; }
  [data-builder='limited'] .mtg-builder__switch {
    flex: 1 1 100%; order: -1; padding-block-start: 0; gap: var(--mtg-space-1);
  }
  [data-builder='limited'] .mtg-limited__back { order: -2; min-block-size: 36px; padding-inline: 8px; }
  [data-builder='limited'] .mtg-builder__bar > .mtg-btn {
    flex: 1 1 auto; min-block-size: 36px; padding-inline: var(--mtg-space-2);
  }
  [data-builder='limited'] .mtg-builder__bar > .mtg-limited__back { flex: 0 0 auto; }
  [data-builder='limited'] .mtg-limited__details > summary { padding-inline: var(--mtg-space-2); }
  [data-builder='limited'] .mtg-basics-disclosure[open] > .mtg-manabar,
  [data-builder='limited'] .mtg-sample[data-open='true'],
  [data-builder='limited'] .mtg-last-cuts[data-open='true'],
  [data-builder='limited'] .mtg-swap[data-open='true'] {
    inset-block-end: calc(${String(BOTTOM_NAV_REM)}rem + var(--mtg-space-2) + env(safe-area-inset-bottom, 0px));
  }
  .mtg-builder-screen:has([data-builder='limited']) .mtg-work__scroll {
    scroll-padding-block-end: calc(5rem + env(safe-area-inset-bottom, 0px));
    padding-block-end: calc(5rem + env(safe-area-inset-bottom, 0px));
  }
}
@media (max-height: ${String(SCREEN_MAX_REM)}rem) {
  .mtg-builder-screen:has([data-builder='limited']) .mtg-work__scroll {
    display: flex; flex-direction: column; min-block-size: 0; overflow: hidden;
    padding: 4px;
  }
  .mtg-builder[data-builder='limited'] {
    flex: 1; min-block-size: 0; min-inline-size: 0; max-inline-size: 100%; box-sizing: border-box;
    display: flex; flex-direction: column; gap: 2px;
    padding-inline-start: max(0px, calc(var(--shell-camera-inset, 0px) - var(--shell-safe-left, 0px)));
    padding-inline-end: max(0px, calc(var(--shell-camera-inset, 0px) - var(--shell-safe-right, 0px)));
  }
  [data-builder='limited'] .mtg-builder__above { flex: none; gap: 2px; min-inline-size: 0; max-inline-size: 100%; }
  [data-builder='limited'] .mtg-builder__panes {
    flex: 1; min-block-size: 0; grid-template-columns: minmax(0, 1fr); gap: 0; align-items: stretch;
  }
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-showing='deck'] > [data-pane='pool'],
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-showing='pool'] > [data-pane='deck'] { display: none; }
  [data-builder='limited'] .mtg-builder__switch {
    display: flex; flex-wrap: wrap; flex-basis: auto; max-inline-size: 100%; padding: 0; gap: 4px;
  }
  [data-builder='limited'] .mtg-builder__switch-btn {
    font-size: var(--mtg-text-xs); min-block-size: 34px; padding: 2px 8px; flex: none;
  }
  [data-builder='limited'] .mtg-split { display: none; }
  [data-builder='limited'] .mtg-deck__pane {
    display: flex; flex-direction: column; min-block-size: 0; padding: 2px; gap: 4px;
  }
  [data-builder='limited'] .mtg-deck__pane-scroll { flex: 1; min-block-size: 0; overflow: auto; }
  [data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full'] {
    grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px;
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-copies:has(> .mtg-card:not([data-presentation='printed-card'])) {
    inline-size: min(100%, 9.5rem); justify-self: center;
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-deck__column-head {
    position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%);
  }
  [data-builder='limited'] .mtg-builder__title { display: none; }
  [data-builder='limited'] .mtg-builder__bar {
    flex-wrap: wrap; align-items: center; gap: 4px;
    min-inline-size: 0; max-inline-size: 100%; box-sizing: border-box;
    padding: 4px 2px;
  }
  [data-builder='limited'] .mtg-builder__bar > .mtg-toolbar__spacer { display: none; }
  [data-builder='limited'] .mtg-builder__bar > .mtg-btn,
  [data-builder='limited'] .mtg-builder__bar > .mtg-limited__details > summary {
    min-block-size: 34px; padding: 2px 8px; font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  [data-builder='limited'] .mtg-strips[data-density='full'] {
    max-inline-size: none; inline-size: 100%;
    --strip-width: 8.5rem;
  }
  [data-builder='limited'] .mtg-strips[data-density='full'][data-wrap='true'] {
    grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
    gap: 6px;
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full']:has([data-presentation='printed-card']) {
    grid-template-columns: repeat(auto-fill, minmax(min(8.75rem, 100%), 1fr));
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-copies:has(> [data-presentation='printed-card']) {
    inline-size: min(100%, 8.75rem);
  }
}
@media ${BUILDER_FRAME_QUERY} {
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='split'] > .mtg-deck__pane,
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='deck'] > [data-pane='deck'],
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='pool'] > [data-pane='pool'] {
    display: grid; grid-template-columns: minmax(11rem, 22%) minmax(0, 1fr); align-items: stretch;
    min-block-size: 0;
  }
  .mtg-builder[data-builder='limited'] .mtg-deck__pane-head {
    display: flex; flex-direction: column; align-items: stretch; flex-wrap: nowrap;
    min-block-size: 0; min-inline-size: 0; overflow: auto; padding-inline-end: var(--mtg-space-2);
  }
  [data-builder='limited'] .mtg-limited__organize { flex-basis: auto; }
  [data-builder='limited'] .mtg-deck__pane-scroll { grid-column: 2; grid-row: 1; }
  [data-builder='limited'] .mtg-strips[data-density='full'] {
    max-inline-size: none; inline-size: 100%;
  }
  [data-builder='limited'] .mtg-strips[data-density='full'][data-wrap='true'] {
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-copies { inline-size: min(100%, 8.75rem); }
}
@media ${BUILDER_FRAME_QUERY} and (pointer: coarse) {
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='split'] > .mtg-deck__pane,
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='deck'] > [data-pane='deck'],
  .mtg-builder[data-builder='limited'] .mtg-builder__panes[data-expanded='pool'] > [data-pane='pool'] {
    grid-template-columns: minmax(12rem, 23%) minmax(0, 1fr);
  }
  .mtg-builder[data-builder='limited'] .mtg-deck__pane-head {
    gap: 4px; padding-block: 4px;
  }
  [data-builder='limited'] .mtg-limited__organize { gap: 4px; }
  [data-builder='limited'] .mtg-limited__organize .mtg-toolbar {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px; inline-size: 100%;
  }
  [data-builder='limited'] .mtg-limited__organize .mtg-btn,
  [data-builder='limited'] .mtg-limited__deck-tools .mtg-btn,
  [data-builder='limited'] .mtg-limited__select-shown {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 2px 6px; font-size: var(--mtg-text-xs);
    text-align: center; justify-content: center;
  }
  [data-builder='limited'] .mtg-limited__filters {
    gap: 4px;
  }
  [data-builder='limited'] .mtg-limited__filters .mtg-btn {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px; min-block-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 2px 4px;
  }
  [data-builder='limited'] .mtg-basics-disclosure > summary {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 4px 6px;
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-copies {
    inline-size: min(100%, 8rem);
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-builder-curve[data-view='full']:has([data-presentation='printed-card']) {
    grid-template-columns: repeat(auto-fill, minmax(min(8.5rem, 100%), 1fr));
  }
  [data-builder='limited'] [data-pane='pool'] .mtg-copies:has(> [data-presentation='printed-card']) {
    inline-size: min(100%, 8.5rem);
  }
}
/* Keep every Limited builder control at or above the 44px touch target floor on coarse pointers,
   even inside the phone/short-screen compaction blocks above. */
@media (pointer: coarse) {
  [data-builder='limited'] .mtg-limited__filters .mtg-btn,
  [data-builder='limited'] .mtg-limited__organize .mtg-btn,
  [data-builder='limited'] .mtg-limited__auto-lands,
  [data-builder='limited'] .mtg-basics-disclosure > summary,
  [data-builder='limited'] .mtg-sample__summary,
  [data-builder='limited'] .mtg-last-cuts__summary,
  [data-builder='limited'] .mtg-swap__summary,
  [data-builder='limited'] .mtg-limited__back,
  [data-builder='limited'] .mtg-builder__bar > .mtg-btn,
  [data-builder='limited'] .mtg-builder__bar > .mtg-limited__details > summary,
  [data-builder='limited'] .mtg-builder__switch-btn {
    min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}
@media (min-width: 36rem) {
  .mtg-basics-portal { align-items: center; }
  .mtg-basics-portal > .mtg-manabar {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) and (min-height: ${cssNumber(SCREEN_MAX_REM + 1 / 16)}rem) {
  .mtg-basics-portal {
    padding-block-end: calc(${String(BOTTOM_NAV_REM)}rem + var(--mtg-space-2) + env(safe-area-inset-bottom, 0px));
  }
}
@media (max-height: ${String(SCREEN_MAX_REM)}rem) {
  .mtg-basics-portal { align-items: center; }
  .mtg-basics-portal > .mtg-manabar {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: var(--mtg-space-2);
    gap: var(--mtg-space-1);
    max-block-size: calc(100dvh - 1rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  }
}
`;
