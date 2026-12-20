/**
 * Styles for the "Last Cuts to 40" disclosure panel, sitting next to
 * `./sample-hand.ts` and `./swap-compare.ts` inside the deck pane's `above` slot.
 */
import { TOUCH_TARGET_PX } from './touch';

export const LAST_CUTS_CSS = `
.mtg-last-cuts {
  border-block-end: 1px solid var(--mtg-line);
  padding-block: var(--mtg-space-1);
  font-size: var(--mtg-text-sm);
}
.mtg-last-cuts__summary {
  all: unset;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: var(--mtg-space-1);
  color: var(--mtg-ink-muted);
  padding-block: var(--mtg-space-1);
  border-radius: var(--mtg-radius-sm);
  white-space: nowrap;
}
.mtg-last-cuts__summary::before { content: '\\25B8\\00A0'; }
.mtg-last-cuts__summary[aria-expanded='true'] { color: var(--mtg-ink); }
.mtg-last-cuts__summary[aria-expanded='true']::before { content: '\\25BE\\00A0'; }
.mtg-last-cuts__summary:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 1px; }
.mtg-last-cuts__pill {
  font-size: var(--mtg-text-xs);
  font-variant-numeric: tabular-nums;
  padding: 0 var(--mtg-space-1);
  border-radius: var(--mtg-radius-sm);
  border: 1px solid var(--mtg-line-strong);
  background: var(--mtg-surface-inset);
  color: var(--mtg-ink);
}
@media (pointer: coarse) {
  .mtg-last-cuts__summary {
    box-sizing: border-box;
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}
.mtg-last-cuts__body {
  display: grid;
  gap: var(--mtg-space-2);
  padding-block: var(--mtg-space-2) var(--mtg-space-1);
}
.mtg-last-cuts__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-last-cuts__status {
  margin: 0;
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--mtg-ink);
}
.mtg-last-cuts__note,
.mtg-last-cuts__empty {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-last-cuts__section {
  display: grid;
  gap: var(--mtg-space-1);
}
.mtg-last-cuts__section-title {
  margin: 0;
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--mtg-ink-muted);
}
.mtg-last-cuts__flags,
.mtg-last-cuts__swaps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--mtg-space-1);
}
.mtg-last-cuts__flag {
  display: grid;
  gap: 2px;
  padding: var(--mtg-space-1) var(--mtg-space-2);
  border-inline-start: 3px solid var(--mtg-pending);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset);
  font-size: var(--mtg-text-xs);
}
.mtg-last-cuts__flag-title {
  color: var(--mtg-ink);
}
.mtg-last-cuts__flag-detail {
  color: var(--mtg-ink-muted);
}
.mtg-last-cuts__swap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-1) var(--mtg-space-2);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-raised);
  font-size: var(--mtg-text-xs);
}
.mtg-last-cuts__swap-copy {
  display: grid;
  gap: 2px;
  min-inline-size: 0;
  flex: 1 1 12rem;
}
.mtg-last-cuts__swap-pair {
  font-weight: 600;
  color: var(--mtg-ink);
}
.mtg-last-cuts__swap-reason {
  color: var(--mtg-ink-muted);
}
.mtg-last-cuts__compare-btn,
.mtg-last-cuts__suggest-btn {
  flex: none;
  font-size: var(--mtg-text-xs);
  white-space: nowrap;
}
@media (pointer: coarse) {
  .mtg-last-cuts__compare-btn,
  .mtg-last-cuts__suggest-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}
`;
