/**
 * The stack shows the same card faces as the battlefield, in resolution order.
 *
 * Full-card thumbnails cannot fit in the old 32px overlay without covering
 * permanents. The seam now reserves their height, as it already did for touch
 * controls. Empty stacks still render nothing. Depth spends width, not height:
 * the list scrolls horizontally instead of shrinking cards or hiding entries.
 */
import { PLAY } from './geometry';

export const STACK_CSS = `
.mtg-board__divider { position: relative; }
.mtg-board__divider[data-combat='false'][data-has-stack='true'] { flex-shrink: 0; }
.mtg-stack-seam {
  --stack-thumb-ideal-height: var(--play-reading-height);
  --stack-combat-height: 80px;
  --stack-chrome-height: 33px;
  --stack-thumb-height: var(--stack-thumb-ideal-height);
  display: flex; align-items: center; justify-content: safe center;
  min-width: 0; max-width: 100%;
  gap: var(--mtg-space-1); padding: var(--mtg-space-1);
}
.mtg-stack-seam:has(.mtg-stack__resolve) {
  position: relative; padding-inline-end: 6rem;
}
.mtg-board__divider[data-combat='true'] .mtg-stack-seam {
  flex: 0 1 auto; align-self: center;
}
/* Only this played combat band has a definite height. Query its content box,
   not the viewport: the stack shares this lane with attackers and blockers.
   Auto-height empty/replay bands must retain their intrinsic sizing. */
${PLAY} .mtg-board__divider[data-combat='true'][data-has-entries='true'][data-has-stack='true'] {
  container-type: size;
}
${PLAY} .mtg-board__divider[data-combat='true'][data-has-entries='true'] .mtg-stack-seam {
  --stack-thumb-height: min(var(--stack-combat-height), calc(100cqh - var(--stack-chrome-height)));
}
.mtg-stack-seam__head {
  flex: none;
  display: flex; flex-direction: column; align-items: flex-start;
  gap: 2px; min-width: 0; max-width: 11rem;
}
.mtg-stack-seam__count {
  flex: none; padding: 0 var(--mtg-space-1);
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-pill);
  background: var(--mtg-surface-raised); color: var(--mtg-ink);
  font-size: var(--mtg-text-xs); font-weight: 700;
}
.mtg-stack-seam__toggle {
  flex: none; min-height: 1.5rem; padding: 1px var(--mtg-space-1);
  font-size: var(--mtg-text-xs); line-height: 1.2; white-space: nowrap;
}
.mtg-stack {
  display: flex; flex-direction: row; align-items: stretch;
  flex: 0 1 auto; min-width: 0; gap: var(--mtg-space-1);
  height: calc(var(--stack-thumb-height) + 25px);
  margin: 0; padding: 2px; list-style: none;
  overflow-x: auto; overflow-y: hidden;
}
.mtg-stack__entry {
  display: flex; align-items: center; flex: none;
  max-width: 100%;
  height: calc(var(--stack-thumb-height) + 6px);
  gap: var(--mtg-space-1); padding: 2px;
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-md);
}
.mtg-stack__entry:focus { outline: none; }
.mtg-stack__entry:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: -2px; }
.mtg-stack__entry[data-top='true'] {
  border-color: var(--mtg-accent); background: var(--mtg-accent-soft);
}
/* An inert Card inside a button keeps inspection on the existing delegated
   path. No second renderer, art resolver, or card-selection action lives here. */
.mtg-stack__thumb {
  position: relative; display: block; flex: none;
  height: var(--stack-thumb-height); aspect-ratio: 63 / 88;
  border: 0; padding: 0; background: transparent; color: inherit;
  cursor: pointer; text-align: start;
}
.mtg-stack__thumb > .mtg-card {
  position: absolute; inset-block-start: 0; inset-inline-start: 0;
  width: calc(var(--stack-thumb-height) * 63 / 88);
  height: var(--stack-thumb-height); min-height: 0; max-height: none;
  --card-w: calc(var(--stack-thumb-height) * 63 / 88);
  pointer-events: none;
}
.mtg-stack__thumb:focus-visible {
  outline: 2px solid var(--mtg-accent); outline-offset: 2px;
}
.mtg-stack__emblem {
  color: var(--mtg-ink); font-weight: 600; overflow-wrap: anywhere;
  max-height: calc(var(--stack-thumb-height) - 20px); overflow-y: auto;
}
.mtg-stack__entry[data-emblem] {
  height: auto; min-height: 44px; padding: 6px 10px;
}
.mtg-stack__entry[data-emblem] .mtg-stack__emblem { max-height: none; }
.mtg-stack__entry[data-emblem] .mtg-stack__meta { width: auto; max-width: 14rem; }
.mtg-stack:not(:has(.mtg-stack__thumb)) { height: auto; align-items: center; }
.mtg-stack__order { font-weight: 700; }
.mtg-stack__meta {
  display: flex; flex-direction: column; align-items: flex-start; justify-content: center;
  width: 6rem; min-width: 0; gap: 2px;
  font-size: var(--mtg-text-xs); line-height: 1.3; color: var(--mtg-ink-muted);
}
.mtg-stack__who { color: var(--mtg-ink); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mtg-stack__mode, .mtg-stack__target {
  display: block; max-width: 100%; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* Pin the control, not an entire entry over older sources. Its containing
   block is the seam, outside the list's scroll/clipping box. */
.mtg-stack__resolve {
  position: absolute; inset-inline-end: var(--mtg-space-1); top: 50%;
  transform: translateY(-50%); max-width: 5.5rem; padding-inline: var(--mtg-space-1);
}
/* Spend a bounded share on readable sources on every platform. Combat still
   fits the source to its own band, and inspection opens the full reading face. */
@media (min-width: 900px) and (not (pointer: coarse)) {
  .mtg-stack-seam { --stack-combat-height: clamp(128px, 20vh, 200px); }
}
@media (pointer: coarse) {
  .mtg-stack-seam { --stack-chrome-height: 18px; }
  .mtg-stack { height: calc(var(--stack-thumb-height) + 10px); scrollbar-width: none; }
  .mtg-stack-seam__toggle { min-height: 44px; min-width: 44px; padding: var(--mtg-space-1) var(--mtg-space-2); }
  .mtg-stack__resolve { min-width: 44px; min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .mtg-stack-seam__toggle { transition: none; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .mtg-stack-seam {
    --stack-combat-height: 56px;
  }
  .mtg-stack__meta { width: 5rem; }
  .mtg-stack-seam__count { font-size: 10px; }
}
`;
