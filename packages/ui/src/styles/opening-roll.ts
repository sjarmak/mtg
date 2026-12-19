const NUMERAL_FONT = new URL('../routes/play/d20-numerals.woff2', import.meta.url).href;

export const OPENING_ROLL_CSS = `
@font-face {
  font-family: 'MTG D20 Numerals';
  src: url('${NUMERAL_FONT}') format('woff2');
  font-weight: 700;
  font-display: block;
  unicode-range: U+0030-0039;
}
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
  background-color: var(--mtg-surface-page);
  background-image: radial-gradient(
    ellipse 78% 66% at 50% 44%,
    var(--mtg-mat) 0%,
    var(--mtg-surface-page) 62%,
    var(--mtg-surface-sunken) 100%
  );
}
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
.mtg-opening-roll__name {
  display: flex;
  align-items: center;
  gap: var(--mtg-space-2);
  margin: 0;
  font-family: var(--mtg-font-card);
  font-size: var(--mtg-text-base);
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--mtg-ink-muted);
  text-align: center;
  overflow-wrap: anywhere;
}
.mtg-opening-roll__name::before,
.mtg-opening-roll__name::after {
  content: '';
  flex: none;
  width: 0.9em;
  height: 1px;
  background: var(--mtg-line-strong);
  opacity: 0.7;
}
.mtg-opening-roll__seat[data-seat='viewer'] .mtg-opening-roll__name { color: var(--mtg-accent); }
.mtg-opening-roll__sentence {
  margin: 0;
  min-block-size: 1.5em;
  font-family: var(--mtg-font-card);
  font-size: var(--mtg-text-md);
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--mtg-ink);
  text-align: center;
  transition: opacity var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-opening-roll__sentence[aria-hidden='true'] { opacity: 0; pointer-events: none; }
.mtg-opening-roll__actions { display: flex; gap: var(--mtg-space-3); }
.mtg-opening-roll__actions .mtg-btn { transition: none; }
.mtg-opening-roll[data-phase='rolling'] { cursor: pointer; touch-action: manipulation; }

.mtg-opening-choice {
  margin: 0;
  border: 0;
  border-radius: 0;
  width: 100%;
  max-width: none;
  height: 100dvh;
  max-height: none;
  box-sizing: border-box;
  color: var(--mtg-ink);
  overflow-y: auto;
  padding-inline: max(var(--mtg-space-4), env(safe-area-inset-left))
    max(var(--mtg-space-4), env(safe-area-inset-right));
}
.mtg-opening-choice__seat .mtg-opening-choice__seal { opacity: 0.5; }
.mtg-opening-choice__seat[data-selected='true'] .mtg-opening-choice__seal { opacity: 1; }
.mtg-opening-choice__seal {
  display: block;
  width: clamp(3rem, 16dvh, 7rem);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 1px solid var(--mtg-line);
  background: var(--mtg-surface-raised);
  box-shadow: inset 0 0 0 0.45rem var(--mtg-surface-page);
}
.mtg-opening-choice__seat[data-seat='viewer'] .mtg-opening-choice__seal {
  background: var(--mtg-accent);
}
.mtg-opening-choice__seat[data-selected='true'] .mtg-opening-choice__seal {
  outline: 1px solid var(--mtg-ink-muted);
  outline-offset: 0.45rem;
}
.mtg-opening-choice .mtg-opening-roll__table {
  flex-direction: row;
  justify-content: center;
  gap: clamp(2rem, 10vw, 7rem);
  padding-block: var(--mtg-space-3);
}
.mtg-opening-choice .mtg-opening-roll__sentence {
  max-width: 26rem;
  font-size: clamp(1rem, 3dvh, 1.4rem);
}
.mtg-opening-choice .mtg-opening-roll__actions {
  flex-wrap: wrap;
  justify-content: center;
}
.mtg-opening-choice .mtg-btn { min-height: 44px; white-space: normal; }
.mtg-opening-choice__exit { color: var(--mtg-ink-muted); }

.mtg-d20-stage {
  position: relative;
  overflow: visible;
  width: calc(var(--mtg-d20-edge) * 1.6);
  height: calc(var(--mtg-d20-edge) * 1.6);
  background: radial-gradient(circle, var(--mtg-d20-glow), transparent 69%);
}
.mtg-d20-stage[data-tint='purple'] {
  --mtg-d20-glow: color-mix(in srgb, var(--mtg-accent) 24%, transparent);
}
.mtg-d20-stage[data-tint='purple'] .mtg-d20__canvas {
  filter: sepia(0.36) saturate(1.45) brightness(0.98) contrast(1.06)
    drop-shadow(0 8px 18px oklch(0.06 0.012 45 / 0.65));
}
.mtg-d20-stage[data-tint='pink'] {
  --mtg-d20-glow: color-mix(in srgb, var(--mtg-line-strong) 22%, transparent);
}
.mtg-d20-stage[data-tint='pink'] .mtg-d20__canvas {
  filter: sepia(0.38) saturate(1.18) hue-rotate(-14deg) brightness(0.94) contrast(1.08)
    drop-shadow(0 8px 18px oklch(0.06 0.012 45 / 0.65));
}
.mtg-d20__canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
/* Visually hidden mirror of the settled face for assistive tech and DOM tests; the live numeral is rendered on the 3D canvas face. */
.mtg-d20__pip {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
  pointer-events: none;
}
@media (min-width: 720px) {
  .mtg-opening-roll__table { flex-direction: row; justify-content: center; gap: var(--mtg-space-6); }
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
  .mtg-opening-roll__name { order: 1; }
}
`;
