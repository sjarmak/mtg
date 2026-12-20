/**
 * Styles for the optional Set Guide sheet and separated Strength vs Fit draft cues.
 */
export const SET_GUIDE_CSS = `
.mtg-set-guide__backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--mtg-space-3);
  background: rgba(8, 10, 14, 0.72);
}
.mtg-set-guide__sheet {
  display: flex;
  flex-direction: column;
  inline-size: min(56rem, 96vw);
  max-block-size: min(86vh, 52rem);
  background: var(--mtg-surface-raised);
  color: var(--mtg-ink);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-md);
  box-shadow: var(--mtg-shadow-table);
  overflow: hidden;
}
.mtg-set-guide__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  border-block-end: 1px solid var(--mtg-line);
  background: var(--mtg-surface-rail);
}
.mtg-set-guide__title-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-set-guide__title {
  margin: 0;
  font-size: var(--mtg-text-lg);
  line-height: 1.25;
}
.mtg-set-guide__meta {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-set-guide__evidence {
  padding: var(--mtg-space-2) var(--mtg-space-4);
  background: var(--mtg-surface-inset);
  border-block-end: 1px solid var(--mtg-line);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mtg-set-guide__badge {
  display: inline-block;
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-pill);
  border: 1px solid var(--mtg-line-strong);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-accent);
  background: var(--mtg-surface-raised);
}
.mtg-set-guide__note,
.mtg-set-guide__sparse {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-set-guide__sparse {
  color: var(--mtg-accent);
  font-weight: 600;
}
.mtg-set-guide__body {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  overflow-y: auto;
}
.mtg-set-guide__section {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-set-guide__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding-block-end: 4px;
  border-block-end: 1px solid var(--mtg-line);
}
.mtg-set-guide__section-title {
  margin: 0;
  font-size: var(--mtg-text-sm);
  font-weight: 700;
}
.mtg-set-guide__tag {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-set-guide__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
}
.mtg-set-guide__item {
  padding: var(--mtg-space-2);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset);
}
.mtg-set-guide__item-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-set-guide__colors {
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  color: var(--mtg-accent);
  letter-spacing: 0.04em;
}
.mtg-set-guide__item-name {
  font-size: var(--mtg-text-sm);
  flex: 1 1 auto;
}
.mtg-set-guide__count {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.mtg-set-guide__item-plan,
.mtg-set-guide__item-sub,
.mtg-set-guide__empty {
  margin: 4px 0 0;
  font-size: var(--mtg-text-xs);
  line-height: 1.35;
}
.mtg-set-guide__item-sub,
.mtg-set-guide__empty {
  color: var(--mtg-ink-muted);
}
.mtg-draft__guide-btn {
  flex: none;
  white-space: nowrap;
}
.mtg-draft__cues {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 2px 6px;
  background: var(--mtg-surface-rail);
  border-block-end: 1px solid var(--mtg-line);
  font-size: var(--mtg-text-xs);
  line-height: 1.25;
}
.mtg-draft__cues > .mtg-draft__grade {
  display: inline;
  padding: 0;
  background: transparent;
  border: 0;
  text-align: start;
}
.mtg-draft__fit {
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  white-space: nowrap;
  color: var(--mtg-ink-muted);
}
.mtg-draft__fit[data-fit='high'] {
  color: var(--mtg-accent);
}
.mtg-draft__fit[data-fit='flexible'] {
  color: var(--mtg-ink);
}
.mtg-draft__cue-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0.35rem 0 0;
  padding: var(--mtg-space-2);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-inset);
}
.mtg-draft__cue-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mtg-draft__cue-label {
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-draft__cue-reason {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.3;
}
`;
