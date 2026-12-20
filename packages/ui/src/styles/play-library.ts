/**
 * Play Library (`Play -> Browse`) and inline Detail Sheet / Drawer styles.
 *
 * Mobile-first across 390x844 (mobile portrait), 960x540 (Retroid Pocket 6),
 * 1024x768 (iPad), and 1440x900 (desktop). Uses semantic `--mtg-*` tokens only.
 */
import { MICRO_LABEL } from '@mtg/render-spec';
import { TOUCH_TARGET_PX } from './touch';

export const PLAY_LIBRARY_CSS = `
.mtg-lib-route {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
}
.mtg-lib-scroll {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-block-end: var(--mtg-space-6);
}
.mtg-lib-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  padding-block-end: var(--mtg-space-2);
  border-bottom: 1px solid var(--mtg-line);
}
.mtg-lib-head__titles {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-lib-head__title {
  margin: 0;
  font-size: var(--mtg-text-xl);
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--mtg-ink);
}
.mtg-lib-head__summary {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink-muted);
}
.mtg-lib-head__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  flex: 1 1 20rem;
  justify-content: flex-end;
}
.mtg-lib-search {
  flex: 1 1 14rem;
  min-inline-size: 0;
  max-inline-size: 22rem;
}
.mtg-lib-tracked-toggle {
  white-space: nowrap;
}
.mtg-lib-filters {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
}
.mtg-lib-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-quickband {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-rail);
}
.mtg-lib-quickband__empty {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-quickband__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
  gap: var(--mtg-space-2);
}
.mtg-lib-quickcard {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-raised);
}
.mtg-lib-quickcard__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}
.mtg-lib-quickcard__eyebrow {
  ${MICRO_LABEL}
  color: var(--mtg-accent);
}
.mtg-lib-quickcard__title {
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
}
.mtg-lib-quickcard__detail {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-quickcard__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
}
.mtg-lib-filter-row__label {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
  min-inline-size: 6.5rem;
}
.mtg-lib-filter-row__pills {
  display: flex;
  flex-wrap: nowrap;
  gap: var(--mtg-space-1);
  overflow-x: auto;
  scrollbar-width: none;
  max-inline-size: 100%;
  flex: 1 1 auto;
}
.mtg-lib-filter-row__pills::-webkit-scrollbar { display: none; }
.mtg-lib-pill {
  flex: none;
  white-space: nowrap;
}
.mtg-lib-pill[aria-pressed='true'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: var(--mtg-accent);
}
.mtg-lib-shelves {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-5);
}
.mtg-lib-shelf {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
}
.mtg-lib-shelf--classic {
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-rail);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
}
.mtg-lib-shelf__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mtg-space-2);
}
.mtg-lib-shelf__title {
  margin: 0;
  font-size: var(--mtg-text-md);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-shelf__caption {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-accent);
}
.mtg-lib-shelf__count {
  font-family: var(--mtg-font-mono);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}
.mtg-lib-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(17.5rem, 100%), 1fr));
  gap: var(--mtg-space-3);
}
.mtg-lib-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: left;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-raised);
  color: var(--mtg-ink);
  cursor: pointer;
  font: inherit;
  box-shadow: var(--mtg-shadow-raised);
  transition: border-color var(--mtg-duration-fast) var(--mtg-ease), transform var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-card:hover {
  border-color: var(--mtg-accent);
}
.mtg-lib-card:focus-visible {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 2px;
}
.mtg-lib-card[data-playable='false'] {
  background: var(--mtg-surface-sunken);
  border-style: dashed;
}
.mtg-lib-card__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
}
.mtg-lib-card__top .mtg-deckcard__colors {
  margin-inline-start: auto;
}
.mtg-lib-status-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--mtg-space-2);
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: var(--mtg-surface-inset);
  color: var(--mtg-ink-muted);
  border: 1px solid var(--mtg-line);
}
.mtg-lib-status-pill[data-status='playable'] {
  color: var(--mtg-positive);
  border-color: var(--mtg-positive);
}
.mtg-lib-status-pill[data-status='compiled-unqualified'] {
  color: var(--mtg-pending);
  background: var(--mtg-status-pending);
  border-color: var(--mtg-pending);
}
.mtg-lib-status-pill[data-status='qualified-not-bundled'],
.mtg-lib-status-pill[data-status='pod-pending'],
.mtg-lib-status-pill[data-status='tracked-preview'] {
  color: var(--mtg-ink-muted);
  background: var(--mtg-surface-sunken);
}
.mtg-lib-resume-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--mtg-space-2);
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  background: var(--mtg-accent-soft);
  color: var(--mtg-accent);
  border: 1px solid var(--mtg-accent);
}
.mtg-lib-card__title {
  margin: 0;
  font-size: var(--mtg-text-base);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-card__subtitle {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.4;
}
.mtg-lib-card--featured {
  cursor: default;
}
.mtg-lib-card__event {
  margin: 0;
  ${MICRO_LABEL}
  color: var(--mtg-accent);
}
.mtg-lib-card__matchup {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
}
.mtg-lib-card__blurb {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.45;
}
.mtg-lib-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
  margin-block-start: auto;
  padding-block-start: var(--mtg-space-1);
}
.mtg-lib-card__play {
  flex: 1 1 10rem;
  justify-content: center;
}
.mtg-lib-card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
  margin-block-start: auto;
}
.mtg-lib-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px var(--mtg-space-2);
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  background: var(--mtg-surface-sunken);
  color: var(--mtg-ink-faint);
  border: 1px solid var(--mtg-line);
}
.mtg-lib-empty__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
  justify-content: center;
}

/* Inline Detail Sheet / Drawer */
.mtg-lib-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 45;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--mtg-space-4);
  background: color-mix(in oklch, var(--mtg-surface-sunken) 78%, transparent);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}
.mtg-lib-sheet {
  display: flex;
  flex-direction: column;
  width: min(46rem, 100%);
  max-height: min(88dvh, 54rem);
  background: var(--mtg-surface-raised);
  color: var(--mtg-ink);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
  box-shadow: var(--mtg-shadow-card);
  overflow: hidden;
}
.mtg-lib-sheet__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  border-bottom: 1px solid var(--mtg-line);
  background: var(--mtg-surface-rail);
  flex: none;
}
.mtg-lib-sheet__title-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
  min-inline-size: 0;
}
.mtg-lib-sheet__badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-sheet__title {
  margin: 0;
  font-size: var(--mtg-text-lg);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-sheet__subtitle {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink-muted);
}
.mtg-lib-sheet__close {
  flex: none;
}
.mtg-lib-sheet__body {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  padding: var(--mtg-space-4);
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.mtg-lib-detail__blurb {
  margin: 0;
  font-size: var(--mtg-text-base);
  line-height: 1.5;
  color: var(--mtg-ink);
}
.mtg-lib-detail__tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-lib-detail__section-title {
  margin: 0 0 var(--mtg-space-2);
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
}
.mtg-lib-detail__provenance,
.mtg-lib-detail__controls,
.mtg-lib-detail__contents {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-lib-detail__facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--mtg-space-1) var(--mtg-space-3);
  margin: 0;
  font-size: var(--mtg-text-sm);
}
.mtg-lib-detail__facts dt {
  color: var(--mtg-ink-faint);
  font-weight: 600;
}
.mtg-lib-detail__facts dd {
  margin: 0;
  color: var(--mtg-ink-muted);
}
.mtg-lib-detail__axes {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-lib-axis {
  padding: 1px var(--mtg-space-2);
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  border: 1px solid var(--mtg-line);
  color: var(--mtg-ink-faint);
}
.mtg-lib-axis[data-active='true'] {
  color: var(--mtg-positive);
  border-color: var(--mtg-positive);
}
.mtg-lib-detail__opponent-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__matchup-selects {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr));
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__contents-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__side-switch {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-lib-detail__list-group {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-lib-detail__list-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  border-bottom: 1px solid var(--mtg-line);
  padding-block-end: 2px;
}
.mtg-lib-detail__list-title {
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-detail__list-count {
  font-family: var(--mtg-font-mono);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}
.mtg-lib-detail__list-empty,
.mtg-lib-detail__hint {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-detail__slots {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.mtg-lib-detail__slot {
  display: flex;
  align-items: baseline;
  gap: var(--mtg-space-2);
  font-size: var(--mtg-text-sm);
  padding-block: 2px;
}
.mtg-lib-detail__slot-count {
  font-family: var(--mtg-font-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--mtg-accent);
  min-inline-size: 2rem;
}
.mtg-lib-detail__slot-name {
  color: var(--mtg-ink);
  flex: 1 1 auto;
}
.mtg-lib-detail__slot-cat {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}
.mtg-lib-sheet__foot {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  padding-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom));
  border-top: 1px solid var(--mtg-line);
  background: var(--mtg-surface-rail);
  flex: none;
}
.mtg-lib-sheet[data-playable='false'] {
  border-style: dashed;
}
.mtg-lib-sheet[data-playable='false'] .mtg-lib-sheet__head,
.mtg-lib-sheet[data-playable='false'] .mtg-lib-sheet__foot {
  background: var(--mtg-surface-sunken);
}
.mtg-lib-detail__swap {
  align-self: flex-end;
}
.mtg-lib-sheet__blocker {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-negative);
}
.mtg-lib-sheet__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
  justify-content: flex-end;
}
.mtg-lib-sheet__actions > .mtg-btn[data-variant='primary'] {
  flex: 1 1 12rem;
  justify-content: center;
}

@media (pointer: coarse) {
  .mtg-lib-card,
  .mtg-lib-card__actions > .mtg-btn,
  .mtg-lib-quickcard > .mtg-btn,
  .mtg-lib-quickcard__actions > .mtg-btn,
  .mtg-lib-detail__swap,
  .mtg-lib-pill,
  .mtg-lib-tracked-toggle,
  .mtg-lib-sheet__close,
  .mtg-lib-sheet__actions > .mtg-btn,
  .mtg-lib-detail__side-switch > .mtg-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}

/* Mobile portrait & short landscape (e.g. 390x844 phone, 960x540 Retroid Pocket 6): full-height bottom sheet */
@media (max-width: 48rem), (max-height: 36rem) {
  .mtg-lib-head__actions {
    justify-content: stretch;
  }
  .mtg-lib-search {
    max-inline-size: none;
  }
  .mtg-lib-quickband {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-rail);
}
.mtg-lib-quickband__empty {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-quickband__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
  gap: var(--mtg-space-2);
}
.mtg-lib-quickcard {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-raised);
}
.mtg-lib-quickcard__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}
.mtg-lib-quickcard__eyebrow {
  ${MICRO_LABEL}
  color: var(--mtg-accent);
}
.mtg-lib-quickcard__title {
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
}
.mtg-lib-quickcard__detail {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-quickcard__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
}
.mtg-lib-filter-row__label {
    min-inline-size: 100%;
  }
  .mtg-lib-sheet-backdrop {
    align-items: flex-end;
    padding: 0;
  }
  .mtg-lib-sheet {
    width: 100%;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border-inline: 0;
  }
  .mtg-lib-sheet__head {
    padding-block-start: max(var(--mtg-space-3), env(safe-area-inset-top));
  }
}
`;
