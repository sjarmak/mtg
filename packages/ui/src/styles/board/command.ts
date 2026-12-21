/**
 * The command zone's place: on the right-hand side of the seat's battlefield.
 *
 * A side is a flex column (`./mat.ts`), and every sheet that dresses the
 * battlefield selects it as the side's direct child (`./band.ts` paints it,
 * `./fit.ts` sizes it). So the panel is not wrapped around the battlefield; a
 * side that carries one turns itself into a two-column grid instead, with the
 * battlefield in the first column, the panel in the second, and the step bar,
 * the seam and the hand still spanning the whole width underneath. Nothing a
 * standard game draws changes, because a side with no commander carries no
 * `data-command-zone` and stays the column it was.
 *
 * The panel wraps its zone in `.mtg-command` rather than being one, because the
 * hand sheet's combat and crowding rules select the side's own rail-toned zone
 * child, and the commander is not a hand.
 */
import { CARD_TRIM_MM } from '../../card/anatomy';
import { cssNumber } from '@mtg/render-spec';
import { FACE_COMPLETE_REM, HAND_FACE_MAX_REM } from './hand';
import { RATIO, TABLE } from './geometry';

export const COMMAND_ZONE_WIDTH_REM = 11;

export const SHORT_COMMAND_FACE_MIN_REM = 2.75;

export const COMMAND_CSS = `
.mtg-board__side[data-side-panel='true'] {
  display: grid;
  --side-panel-width: ${String(COMMAND_ZONE_WIDTH_REM)}rem;
  grid-template-columns: minmax(0, 1fr) var(--side-panel-width);
  grid-template-rows: minmax(0, 1fr) auto;
  grid-auto-rows: auto;
  align-items: stretch;
}
.mtg-board__side[data-side-panel='true'] > :first-child { grid-column: 1; grid-row: 1 / 3; }
.mtg-board__side[data-side-panel='true'] > .mtg-command { grid-column: 2; grid-row: 1; min-height: 0; }
/* The revealed top card sits under the commander, and takes the commander's
   place at the top of the panel on a table that has none. */
.mtg-board__side[data-side-panel='true'] > .mtg-library-top { grid-column: 2; grid-row: 2; min-width: 0; }
.mtg-board__side[data-side-panel='true']:not([data-command-zone='true']) > .mtg-library-top { grid-row: 1; align-self: start; }
.mtg-board__side[data-side-panel='true'] > :not(.mtg-command):not(.mtg-library-top):not(:first-child) { grid-column: 1 / -1; }
.mtg-avatar { min-width: 0; --hand-face-cap: ${cssNumber(HAND_FACE_MAX_REM)}rem; }
${TABLE} .mtg-avatar .mtg-zone__head { display: flex; }
.mtg-avatar .mtg-zone__count { display: none; }
.mtg-rail-avatars { grid-column: 1 / -1; grid-row: 2; display: flex; gap: var(--mtg-space-1); }
.mtg-rail-avatars > .mtg-avatar { flex: 1 1 0; }
${TABLE} .mtg-avatar[data-compact] .mtg-slot[data-slot='hand']:not([data-empty='true']) {
  flex: 1 1 auto; width: 100%; max-width: none; height: 5.5rem; min-height: 0; max-height: 5.5rem; aspect-ratio: auto;
}
${TABLE} .mtg-avatar[data-compact] .mtg-slot[data-slot='hand'] > .mtg-card[data-size='board'] {
  justify-content: flex-start; padding: 2px; width: 100%; height: 100%; min-height: 0; max-height: 100%; aspect-ratio: auto;
}
${TABLE} .mtg-avatar[data-compact] .mtg-card[data-size='board'] > :not([data-region='title']):not([data-region='art']) { display: none; }
${TABLE} .mtg-avatar[data-compact] .mtg-card[data-size='board'] > [data-region='art'] {
  flex: 1 1 0; min-height: 0; aspect-ratio: auto;
}
${TABLE} .mtg-avatar[data-compact] .mtg-card__name {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1;
  white-space: normal; font-size: var(--mtg-text-xs);
}
.mtg-library-top { display: flex; flex-direction: column; min-width: 0; }
.mtg-library-top .mtg-zone__body { flex-direction: column; align-items: center; flex-wrap: nowrap; }
${TABLE} .mtg-library-top .mtg-zone__head { display: flex; }
.mtg-command { position: relative; display: flex; flex-direction: column; min-width: 0; max-width: 100%; overflow: hidden; }
.mtg-command > .mtg-zone { flex: 1 1 auto; min-width: 0; min-height: 0; max-width: 100%; overflow: hidden; }
.mtg-command:has(> .mtg-command__toggle) .mtg-zone__head { padding-inline-end: 2rem; }
.mtg-command__toggle {
  position: absolute; inset-block-start: 4px; inset-inline-end: 4px; z-index: 2;
  display: inline-flex; align-items: center; justify-content: center; gap: 2px;
  min-inline-size: 28px; min-block-size: 28px; padding: 2px 6px;
  font-size: var(--mtg-text-xs); line-height: 1;
  color: var(--mtg-ink-muted); background: var(--mtg-surface-raised); border-color: var(--mtg-line);
}
.mtg-command[data-collapsed='true'] > .mtg-zone,
.mtg-command[data-collapsed='true'] > :not(.mtg-command__toggle),
.mtg-board__side > .mtg-command[data-collapsed='true'] > .mtg-zone {
  display: none;
}
.mtg-command[data-collapsed='true'] > .mtg-command__toggle {
  position: static; flex: none; align-self: center;
  width: 100%; min-inline-size: 26px; min-block-size: 40px; height: auto;
  padding: 6px 2px;
  background: var(--mtg-surface-rail); border-color: var(--mtg-line);
  border-radius: var(--mtg-radius-md); color: var(--mtg-ink);
  font-size: var(--mtg-text-sm); font-weight: 600;
}
.mtg-command[data-collapsed='true'] > .mtg-command__toggle[data-ready='true'] {
  border-color: var(--mtg-ready);
  background: color-mix(in oklch, var(--mtg-ready) 16%, var(--mtg-surface-rail));
  box-shadow: inset 2px 0 0 0 var(--mtg-ready);
}
.mtg-play[data-command='shut'] .mtg-board__side[data-command-zone='true']:not(:has(> .mtg-library-top)) {
  --side-panel-width: 1.875rem;
}
.mtg-play[data-command='shut'] .mtg-board__side[data-command-zone='true']:not(:has(> .mtg-library-top)):has(> .mtg-command[data-toggle='none']) {
  --side-panel-width: 0px;
}
.mtg-command[data-collapsed='true'][data-toggle='none'] { display: none; }
.mtg-command .mtg-zone__body { flex-direction: column; align-items: center; flex-wrap: nowrap; overflow-x: hidden; overflow-y: auto; }
.mtg-command .mtg-zone__empty {
  min-width: 0; max-width: 100%;
  white-space: normal; overflow-wrap: anywhere;
  font-size: var(--mtg-text-xs); line-height: 1.25;
}
${TABLE} .mtg-command .mtg-slot[data-slot='hand']:not([data-empty='true']) {
  flex: 1 1 auto;
  width: auto;
  height: auto;
  min-height: 0;
  max-width: ${cssNumber(FACE_COMPLETE_REM)}rem;
  max-height: calc(${cssNumber(FACE_COMPLETE_REM)}rem * ${cssNumber(CARD_TRIM_MM.height)} / ${cssNumber(CARD_TRIM_MM.width)});
  aspect-ratio: ${RATIO};
}
${TABLE} .mtg-command .mtg-slot[data-slot='hand']:not([data-empty='true']) > .mtg-card {
  width: auto;
  height: 100%;
  max-width: 100%;
  aspect-ratio: ${RATIO};
}
.mtg-command__entry { display: flex; flex-direction: column; align-items: center; gap: var(--mtg-space-1); flex: 1 1 auto; min-width: 0; min-height: 0; max-width: 100%; }
.mtg-command__ledger {
  display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; max-width: 100%;
  font-size: var(--mtg-text-xs); color: var(--mtg-ink-muted); text-align: center;
}
.mtg-command__casts { white-space: nowrap; }
.mtg-command .mtg-zone__empty > .mtg-command__casts { white-space: normal; }
.mtg-command__cost { color: var(--mtg-ink); white-space: nowrap; }
${TABLE} .mtg-command .mtg-zone__head { display: flex; align-items: center; gap: var(--mtg-space-1); min-width: 0; max-width: 100%; overflow: hidden; }
${TABLE} .mtg-command .mtg-zone__label {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
${TABLE} .mtg-command .mtg-zone__count { flex: none; }
/* Direct on-table avatar trigger(s) (Momir / Jhoira): always 1 tap away without opening the side panel. */
.mtg-board__side[data-seat='you'][data-has-avatar-action='true'] {
  position: relative;
}
.mtg-board__side[data-seat='you'][data-has-avatar-action='true'] > .mtg-zone[data-tone='rail'] {
  padding-inline-end: 6rem;
}
.mtg-avatar-actions {
  position: absolute; inset-inline-end: var(--mtg-space-2); inset-block-end: var(--mtg-space-2);
  z-index: 4; display: flex; flex-direction: column; align-items: stretch; gap: 4px;
}
.mtg-avatar-action {
  position: absolute; inset-inline-end: var(--mtg-space-2); inset-block-end: var(--mtg-space-2);
  z-index: 4; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-inline-size: 4.75rem; min-block-size: 44px; padding: 6px 12px;
  border-radius: var(--mtg-radius-md); font-size: var(--mtg-text-sm); font-weight: 600;
  white-space: nowrap;
}
.mtg-avatar-actions > .mtg-avatar-action {
  position: static;
  min-block-size: 36px; padding: 4px 10px;
}
@media (pointer: coarse) {
  .mtg-avatar-actions > .mtg-avatar-action {
    min-block-size: 40px;
  }
}
@media (max-height: 30rem) {
  .mtg-avatar-actions {
    flex-direction: row; align-items: center;
    inset-block-end: 4px; gap: 4px;
  }
  .mtg-avatar-actions > .mtg-avatar-action {
    min-inline-size: 0; min-block-size: 32px;
    padding: 3px 8px; font-size: var(--mtg-text-xs);
  }
}
.mtg-board:has(.mtg-target-bar) .mtg-avatar-actions,
.mtg-board:has(.mtg-target-bar) .mtg-avatar-action { display: none; }
.mtg-avatar-action[data-ready='true'] {
  border-color: var(--mtg-ready);
  background: color-mix(in oklch, var(--mtg-ready) 18%, var(--mtg-surface-raised));
  color: var(--mtg-ink);
  box-shadow: 0 0 0 1px color-mix(in oklch, var(--mtg-ready) 35%, transparent);
  transition: transform 110ms ease, box-shadow 110ms ease, background 110ms ease, border-color 110ms ease;
}
.mtg-avatar-action[data-ready='true'][data-drop-hover='true'] {
  transform: scale(1.07);
  border-color: var(--mtg-accent);
  background: color-mix(in oklch, var(--mtg-accent) 30%, var(--mtg-surface-raised));
  box-shadow:
    0 0 0 2px var(--mtg-accent),
    0 0 18px color-mix(in oklch, var(--mtg-accent) 52%, transparent);
}
.mtg-slot[data-drag-ghost='true'] {
  box-shadow: 0 14px 28px oklch(0.05 0.01 45 / 0.55);
}
.mtg-slot[data-drag-ghost='true'][data-play-ready='true'] > .mtg-card {
  box-shadow:
    0 0 0 2px var(--mtg-ready),
    0 0 18px 2px var(--mtg-ready-soft),
    var(--mtg-shadow-raised);
}
.mtg-avatar-action[data-ready='false'] {
  opacity: 0.42;
}
.mtg-avatar-action__glyph { color: var(--mtg-ready); font-size: 0.85em; }
.mtg-play[data-opening-hand='true'] .mtg-avatar-action,
.mtg-play[data-opening-hand='true'] .mtg-avatar-actions { display: none; }
/* Keep direct avatar buttons inside the folded/empty hand strip so they never overlap the phase bar. */
.mtg-play[data-hand='shut'] .mtg-avatar-action[data-ready='false'],
.mtg-board__side[data-seat='you']:has(> .mtg-zone[data-tone='rail']:not(:has(.mtg-slot[data-slot='hand']:not([data-empty='true'])))) > .mtg-avatar-action[data-ready='false'],
.mtg-board__side[data-seat='you']:has(> .mtg-zone[data-tone='rail']:not(:has(.mtg-slot[data-slot='hand']:not([data-empty='true'])))) > .mtg-avatar-actions[data-any-ready='false'] {
  display: none;
}
.mtg-play[data-hand='shut'] .mtg-avatar-actions {
  inset-block-end: 2px; flex-direction: row; gap: 4px;
}
.mtg-play[data-hand='shut'] .mtg-avatar-action[data-ready='true'] {
  inset-block-end: 2px; min-block-size: 24px; padding: 1px 10px; font-size: 0.6875rem;
}
/* Pre-game Momir / MoJho / MoJhoSto preset selector */
.mtg-momir-setup {
  display: flex; flex-direction: column; align-items: flex-start; gap: var(--mtg-space-2);
}
.mtg-momir-variants {
  display: inline-flex; flex-wrap: wrap; gap: var(--mtg-space-1);
}
.mtg-momir-variants__btn {
  min-block-size: 38px; padding: 6px 14px; font-weight: 600;
}
`;
