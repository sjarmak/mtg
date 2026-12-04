export const OPENING_ROLL_CSS = `
.mtg-opening-roll {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--mtg-space-4);
  padding: var(--mtg-space-5) var(--mtg-space-4);
  background: var(--mtg-surface-page);
}
.mtg-opening-roll__title { margin: 0; font-size: var(--mtg-text-lg); color: var(--mtg-ink); }
.mtg-opening-roll__table {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mtg-space-5);
  width: 100%;
}
.mtg-opening-roll__seat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-opening-roll__name { margin: 0; font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted); }
.mtg-opening-roll__sentence { margin: 0; font-size: var(--mtg-text-base); color: var(--mtg-ink); text-align: center; }
.mtg-opening-roll__actions { display: flex; gap: var(--mtg-space-3); }
.mtg-opening-roll__actions .mtg-btn { transition: none; }
.mtg-opening-roll[data-phase='rolling'] { cursor: pointer; touch-action: manipulation; }

.mtg-d20-stage {
  /* The filmstrip has 36 advances; its last three tiles leave room for the result. */
  --d20-steps: 36;
  --d20-frames: calc(var(--d20-steps) + 1);
  --d20-last-frame: calc(-100% * var(--d20-steps) / var(--d20-frames));
  --d20-result-time: calc(var(--d20-roll-time) * (var(--d20-steps) - 2) / var(--d20-steps));
  position: relative;
  overflow: hidden;
  width: calc(var(--mtg-d20-edge) * 1.6);
  height: calc(var(--mtg-d20-edge) * 1.6);
  background: radial-gradient(circle, var(--mtg-d20-glow), transparent 69%);
}
.mtg-d20-stage[data-tint='purple'] {
  --mtg-d20-glow: var(--mtg-d20-purple-glow);
}
.mtg-d20-stage[data-tint='pink'] {
  --mtg-d20-glow: var(--mtg-d20-pink-glow);
}
.mtg-d20__strip {
  display: block;
  width: calc(100% * var(--d20-frames));
  max-width: none;
  height: 100%;
  pointer-events: none;
}
.mtg-opening-roll[data-phase='settled'] .mtg-d20__strip { transform: translateX(var(--d20-last-frame)); }
@media (prefers-reduced-motion: no-preference) {
  .mtg-opening-roll[data-phase='ready'] .mtg-d20__strip,
  .mtg-opening-roll[data-phase='rolling'] .mtg-d20__strip { will-change: transform; }
  .mtg-opening-roll[data-phase='rolling'] .mtg-d20__strip {
    animation: mtg-d20-filmstrip var(--d20-roll-time) steps(var(--d20-steps)) both;
  }
  .mtg-opening-roll[data-phase='rolling'] .mtg-d20__pip {
    /* Reveal on the same CSS clock as the first landing tile, not on React's settle timer. */
    animation: mtg-d20-reveal 0s var(--d20-result-time) both;
  }
}
@keyframes mtg-d20-filmstrip { to { transform: translateX(var(--d20-last-frame)); } }
@keyframes mtg-d20-reveal { to { opacity: 1; } }
.mtg-d20__pip {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  opacity: 0;
  font-family: var(--mtg-font-mono);
  font-weight: 700;
  font-size: calc(var(--mtg-d20-edge) * .26);
  color: var(--mtg-d20-pip);
  text-shadow: 0 1px 2px var(--mtg-d20-pip-shadow);
}
.mtg-opening-roll[data-phase='settled'] .mtg-d20__pip { opacity: 1; }
@media (min-width: 720px) {
  .mtg-opening-roll__table { flex-direction: row; justify-content: center; gap: var(--mtg-space-6); }
  .mtg-opening-roll__seat[data-seat='viewer'] { flex-direction: column-reverse; }
}
@media (pointer: coarse) {
  .mtg-opening-roll {
    --mtg-d20-edge: min(7rem, 16vw, 21dvh);
    justify-content: safe center;
    overflow-y: auto;
    gap: var(--mtg-space-3);
    padding-block: max(var(--mtg-space-3), env(safe-area-inset-top))
      max(var(--mtg-space-3), env(safe-area-inset-bottom));
  }
  .mtg-opening-roll > * { flex: none; }
  .mtg-opening-roll__table {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start; max-width: 28rem; gap: var(--mtg-space-3);
  }
  .mtg-opening-roll__seat,
  .mtg-opening-roll__seat[data-seat='viewer'] { flex-direction: column; text-align: center; }
  .mtg-opening-roll__name { order: 1; overflow-wrap: anywhere; }
}
`;
