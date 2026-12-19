/**
 * Non-destructive 1-for-1 swap comparison panel styles, sitting next to
 * `./sample-hand.ts` inside the deck pane's `above` slot.
 */
import { TOUCH_TARGET_PX } from './touch';

export const SWAP_COMPARE_CSS = `
.mtg-swap {
  border-block-end: 1px solid var(--mtg-line);
  padding-block: var(--mtg-space-1);
  font-size: var(--mtg-text-sm);
}
.mtg-swap__summary {
  all: unset;
  cursor: pointer;
  color: var(--mtg-ink-muted);
  padding-block: var(--mtg-space-1);
  border-radius: var(--mtg-radius-sm);
  white-space: nowrap;
}
.mtg-swap__summary::before { content: '\\25B8\\00A0'; }
.mtg-swap__summary[aria-expanded='true'] { color: var(--mtg-ink); }
.mtg-swap__summary[aria-expanded='true']::before { content: '\\25BE\\00A0'; }
.mtg-swap__summary:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 1px; }
@media (pointer: coarse) {
  .mtg-swap__summary {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}
.mtg-swap__scope {
  margin: var(--mtg-space-1) 0 var(--mtg-space-2);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-swap__controls {
  display: grid;
  gap: var(--mtg-space-2);
}
.mtg-swap__select-field {
  min-inline-size: 0;
}
.mtg-swap__select {
  inline-size: 100%;
  max-inline-size: 100%;
}
.mtg-swap__meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mtg-space-2);
}
.mtg-swap__play-toggle {
  display: inline-flex;
  gap: var(--mtg-space-1);
}
.mtg-swap__hands .mtg-input {
  inline-size: 5rem;
  font-variant-numeric: tabular-nums;
}
.mtg-swap__seed .mtg-input {
  inline-size: 12rem;
  max-inline-size: 100%;
  font-family: var(--mtg-font-mono);
  font-size: var(--mtg-text-xs);
}
.mtg-swap__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-swap__note,
.mtg-swap__legend,
.mtg-swap__empty {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-swap__results {
  display: grid;
  gap: var(--mtg-space-2);
  padding-block-start: var(--mtg-space-2);
}
.mtg-swap__summary-line {
  margin: 0;
  font-size: var(--mtg-text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--mtg-ink);
}
.mtg-swap__table-scroll {
  overflow-x: auto;
  overscroll-behavior-x: contain;
  max-inline-size: 100%;
}
.mtg-swap__table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--mtg-text-xs);
  font-variant-numeric: tabular-nums;
}
.mtg-swap__table th,
.mtg-swap__table td {
  padding: var(--mtg-space-1) var(--mtg-space-2);
  border-block-end: 1px solid var(--mtg-line);
  text-align: left;
  vertical-align: middle;
}
.mtg-swap__table thead th {
  color: var(--mtg-ink-muted);
  font-weight: 600;
  white-space: nowrap;
}
.mtg-swap__table tbody th {
  font-weight: 500;
  min-inline-size: 9rem;
}
.mtg-swap__num {
  text-align: right;
  white-space: nowrap;
  font-family: var(--mtg-font-mono);
}
.mtg-swap__verdict {
  display: inline-block;
  padding: 1px 6px;
  border-radius: var(--mtg-radius-sm);
  border: 1px solid var(--mtg-line);
  white-space: nowrap;
  font-size: 0.7rem;
}
.mtg-swap__verdict[data-verdict='identical'] {
  color: var(--mtg-ink-muted);
}
.mtg-swap__verdict[data-verdict='noisy'] {
  color: var(--mtg-ink-muted);
  border-style: dashed;
}
.mtg-swap__verdict[data-verdict='clear'] {
  color: var(--mtg-accent);
  border-color: var(--mtg-accent);
  font-weight: 600;
}
.mtg-swap__seed-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--mtg-space-2);
}
@media (max-width: 39.9375rem) {
  .mtg-swap__seed-groups {
    grid-template-columns: minmax(0, 1fr);
  }
}
.mtg-swap__seed-group {
  display: grid;
  gap: var(--mtg-space-1);
  align-content: start;
  min-inline-size: 0;
}
.mtg-swap__group-title {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-swap__seed-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--mtg-space-1);
}
.mtg-swap__seed-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: var(--mtg-space-2);
  text-align: left;
  font-size: var(--mtg-text-xs);
  min-inline-size: 0;
}
.mtg-swap__seed-btn[aria-pressed='true'] {
  border-color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
}
.mtg-swap__seed-id {
  font-family: var(--mtg-font-mono);
  font-weight: 600;
  flex: none;
}
.mtg-swap__seed-reason {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-inline-size: 0;
}
.mtg-swap__inspector {
  display: grid;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2);
  background: var(--mtg-surface-inset);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-swap__inspector-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  font-size: var(--mtg-text-xs);
}
.mtg-swap__seed-code {
  font-family: var(--mtg-font-mono);
  font-size: 0.7rem;
  color: var(--mtg-ink-muted);
  word-break: break-all;
}
.mtg-swap__sides {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--mtg-space-2);
}
@media (max-width: 39.9375rem) {
  .mtg-swap__sides {
    grid-template-columns: minmax(0, 1fr);
  }
}
.mtg-swap__side {
  display: grid;
  gap: var(--mtg-space-1);
  padding: var(--mtg-space-2);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  min-inline-size: 0;
}
.mtg-swap__side-head {
  display: grid;
  gap: 2px;
  font-size: var(--mtg-text-xs);
}
.mtg-swap__side-status,
.mtg-swap__sublabel,
.mtg-swap__bottomed {
  font-size: 0.7rem;
  color: var(--mtg-ink-muted);
  margin: 0;
}
.mtg-swap__chips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.mtg-swap__card-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  font-size: 0.7rem;
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset);
}
.mtg-swap__card-chip[data-swapped='true'] {
  border-color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  font-weight: 600;
}
.mtg-swap__badge {
  font-size: 0.625rem;
  padding: 0 4px;
  border-radius: var(--mtg-radius-sm);
  border: 1px solid var(--mtg-line-strong);
  color: var(--mtg-ink-muted);
}
.mtg-swap__badge--swap {
  border-color: var(--mtg-accent);
  color: var(--mtg-accent);
}
.mtg-swap__turns {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 3px;
}
.mtg-swap__turn {
  display: flex;
  gap: var(--mtg-space-2);
  font-size: 0.7rem;
  padding: 2px 4px;
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset);
}
.mtg-swap__turn[data-tapped-delay='true'] {
  color: var(--mtg-ink);
  outline: 1px dashed var(--mtg-line-strong);
}
.mtg-swap__turn[data-color-block='true'] {
  color: var(--mtg-negative);
}
.mtg-swap__turn-num {
  font-family: var(--mtg-font-mono);
  font-weight: 600;
  flex: none;
}
.mtg-swap__turn-text {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}
`;
