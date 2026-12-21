/**
 * Play Library (`Play -> Browse`) and inline Detail Sheet / Drawer styles.
 *
 * Native iOS/iPadOS app-hub layout across 390x844 (iPhone portrait), 844x390
 * (iPhone landscape), 820x1180 (iPad portrait), and 1180x820 (iPad landscape).
 * Uses semantic `--mtg-*` tokens only.
 */
import { MICRO_LABEL } from '@mtg/render-spec';
import { TOUCH_TARGET_PX } from './touch';

export const PLAY_LIBRARY_CSS = `
.mtg-lib-route {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-inline-size: 0;
  position: relative;
}
.mtg-lib-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-inline-size: 0;
  overflow-y: auto;
  padding-block-end: calc(var(--mtg-space-6) + env(safe-area-inset-bottom, 0px));
}
.mtg-lib-content {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  width: 100%;
  min-inline-size: 0;
  max-inline-size: 76rem;
  margin-inline: auto;
}

/* Header: compact native app title + search + Filter trigger */
.mtg-lib-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  min-inline-size: 0;
}
.mtg-lib-head__titles {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}
.mtg-lib-head__title {
  margin: 0;
  font-size: var(--mtg-text-xl);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--mtg-ink);
}
.mtg-lib-head__summary {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-head__actions {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mtg-space-2);
  flex: 1 1 20rem;
  min-inline-size: 0;
  justify-content: flex-end;
}
.mtg-lib-search {
  flex: 1 1 12rem;
  min-inline-size: 0;
  max-inline-size: 26rem;
  padding-inline: var(--mtg-space-3);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-sunken);
  border-color: color-mix(in oklch, var(--mtg-line) 85%, transparent);
}
.mtg-lib-tracked-toggle,
.mtg-lib-filters-toggle {
  white-space: nowrap;
  flex: none;
}
.mtg-lib-filters-toggle[data-has-active='true'],
.mtg-lib-filters-toggle[aria-expanded='true'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 48%, var(--mtg-line-strong));
}

/* Native underline segment strip (replaces floating website pill row) */
.mtg-lib-categories {
  display: flex;
  flex-wrap: nowrap;
  align-items: stretch;
  gap: var(--mtg-space-1);
  max-inline-size: 100%;
  min-inline-size: 0;
  overflow-x: auto;
  scrollbar-width: none;
  scroll-snap-type: x proximity;
  border-bottom: 1px solid var(--mtg-line);
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-categories::-webkit-scrollbar { display: none; }
.mtg-lib-category-pill {
  appearance: none;
  cursor: pointer;
  font: inherit;
  font-size: var(--mtg-text-sm);
  font-weight: 500;
  flex: none;
  white-space: nowrap;
  scroll-snap-align: start;
  padding: var(--mtg-space-2) var(--mtg-space-3);
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--mtg-ink-muted);
  transition: color var(--mtg-duration-fast) var(--mtg-ease), border-color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-category-pill:hover {
  color: var(--mtg-ink);
  background: color-mix(in oklch, var(--mtg-surface-raised) 35%, transparent);
}
.mtg-lib-category-pill[aria-pressed='true'] {
  color: var(--mtg-accent);
  border-bottom-color: var(--mtg-accent);
  font-weight: 700;
}

/* Contextual Classics sub-bars (Format, Era, Group by) */
.mtg-lib-classics-bars {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  margin-block-start: calc(var(--mtg-space-2) * -1);
  min-inline-size: 0;
}
.mtg-lib-substrip {
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  align-self: flex-start;
  gap: 2px;
  max-inline-size: 100%;
  min-inline-size: 0;
  padding: 3px;
  overflow-x: auto;
  scrollbar-width: none;
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-sunken);
  margin-block-start: calc(var(--mtg-space-2) * -1);
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-classics-bars .mtg-lib-substrip {
  margin-block-start: 0;
}
.mtg-lib-substrip::-webkit-scrollbar { display: none; }
.mtg-lib-subpill {
  appearance: none;
  cursor: pointer;
  font: inherit;
  font-size: var(--mtg-text-xs);
  font-weight: 500;
  flex: none;
  white-space: nowrap;
  padding: 5px var(--mtg-space-3);
  border: 1px solid transparent;
  border-radius: calc(var(--mtg-radius-md) - 2px);
  background: transparent;
  color: var(--mtg-ink-muted);
  transition: color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease), border-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-subpill:hover {
  color: var(--mtg-ink);
}
.mtg-lib-subpill[aria-pressed='true'] {
  color: var(--mtg-accent);
  background: var(--mtg-surface-raised);
  border-color: color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line-strong));
  box-shadow: var(--mtg-shadow-raised);
  font-weight: 600;
}

/* Collapsible Filter Sheet */
.mtg-lib-filters {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  background: var(--mtg-surface-rail);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
  box-shadow: var(--mtg-shadow-card);
}
.mtg-lib-filters[data-open='false'] {
  display: none;
}
.mtg-lib-filters__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding-block-end: var(--mtg-space-2);
  border-bottom: 1px solid color-mix(in oklch, var(--mtg-line) 70%, transparent);
}
.mtg-lib-filters__title {
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-filters__head-actions {
  display: flex;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-filters__reset,
.mtg-lib-filters__done {
  font-size: var(--mtg-text-xs);
  padding: 4px var(--mtg-space-3);
}
.mtg-lib-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-filter-row--tracked {
  padding-block-start: var(--mtg-space-2);
  border-top: 1px solid color-mix(in oklch, var(--mtg-line) 65%, transparent);
}
.mtg-lib-filter-row__hint {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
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
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-filter-row__pills::-webkit-scrollbar { display: none; }
.mtg-lib-pill {
  appearance: none;
  cursor: pointer;
  font: inherit;
  font-size: var(--mtg-text-xs);
  font-weight: 500;
  flex: none;
  white-space: nowrap;
  padding: 5px var(--mtg-space-3);
  border-radius: var(--mtg-radius-md);
  border: 1px solid color-mix(in oklch, var(--mtg-line) 80%, transparent);
  background: var(--mtg-surface-sunken);
  color: var(--mtg-ink-muted);
  transition: color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease), border-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-pill:hover {
  color: var(--mtg-ink);
  border-color: var(--mtg-line-strong);
}
.mtg-lib-pill[aria-pressed='true'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 52%, var(--mtg-line-strong));
  font-weight: 700;
}

/* Conditional Continue / Unfinished Saves Strip */
.mtg-lib-quickband {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-lib-quickband__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-lib-quickband__title {
  margin: 0;
  ${MICRO_LABEL}
  color: var(--mtg-ink-muted);
}
.mtg-lib-quickband__head-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-quickband__grid {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(17.5rem, 86%);
  gap: var(--mtg-space-3);
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding-inline: 2px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-quickband__grid::-webkit-scrollbar { display: none; }
.mtg-lib-quickcard {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  border: 1px solid color-mix(in oklch, var(--mtg-line) 82%, transparent);
  border-inline-start: 3px solid var(--mtg-accent);
  border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-raised);
  box-shadow: var(--mtg-shadow-raised);
  scroll-snap-align: start;
}
.mtg-lib-quickcard__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
  flex: 1 1 11rem;
}
.mtg-lib-quickcard__eyebrow {
  ${MICRO_LABEL}
  color: var(--mtg-accent);
}
.mtg-lib-quickcard__title {
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
  overflow-wrap: break-word;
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
.mtg-lib-quickcard__clear[data-confirming='true'] {
  color: var(--mtg-negative);
  border-color: color-mix(in oklch, var(--mtg-negative) 45%, var(--mtg-line-strong));
}

/* Active filter summary strip */
.mtg-lib-active-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: var(--mtg-surface-rail);
  border: 1px solid color-mix(in oklch, var(--mtg-line) 75%, transparent);
  border-radius: var(--mtg-radius-md);
}
.mtg-lib-active-filters__count {
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink-muted);
}
.mtg-lib-active-filters__chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
}
.mtg-lib-active-chip {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line));
  cursor: pointer;
}
.mtg-lib-active-filters__reset {
  font-size: var(--mtg-text-xs);
}

/* Editorial Shelves & Bento Grids */
.mtg-lib-shelves {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-6);
  min-inline-size: 0;
}
.mtg-lib-shelf {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
  min-inline-size: 0;
}
.mtg-lib-shelf__head {
  display: flex;
  flex-wrap: nowrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-lib-shelf__titles {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mtg-space-1) var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-lib-shelf__title {
  margin: 0;
  font-size: var(--mtg-text-lg);
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--mtg-ink);
}
.mtg-lib-shelf__caption {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-shelf__count {
  font-family: var(--mtg-font-mono);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}
.mtg-lib-shelf__more {
  flex: none;
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-accent);
  background: transparent;
  border: 1px solid transparent;
  box-shadow: none;
  padding: 4px var(--mtg-space-2);
  white-space: nowrap;
}
.mtg-lib-shelf__more:hover:not(:disabled) {
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 32%, transparent);
}

/* iPhone portrait horizontal snap-scroll shelves with next-card peek */
.mtg-lib-rail {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(16.5rem, 84%);
  gap: var(--mtg-space-3);
  max-inline-size: 100%;
  min-inline-size: 0;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding-inline: 2px;
  scrollbar-width: none;
  padding-block: 2px 4px;
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-rail::-webkit-scrollbar { display: none; }
.mtg-lib-rail--featured {
  grid-auto-columns: minmax(18rem, 86%);
}
.mtg-lib-rail > .mtg-lib-card {
  scroll-snap-align: start;
}

.mtg-lib-era-spotlight {
  display: flex;
  flex-direction: column;
}
.mtg-lib-completed-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  color: var(--mtg-positive);
  background: color-mix(in oklch, var(--mtg-positive) 14%, transparent);
  border: 1px solid color-mix(in oklch, var(--mtg-positive) 40%, transparent);
}
.mtg-lib-learn-guide {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: color-mix(in oklch, var(--mtg-surface-sunken) 65%, transparent);
  border-inline-start: 2px solid color-mix(in oklch, var(--mtg-accent) 45%, var(--mtg-line));
  border-radius: 0 var(--mtg-radius-sm) var(--mtg-radius-sm) 0;
}
.mtg-lib-learn-guide__heading {
  margin: 0;
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
}
.mtg-lib-learn-list {
  margin: 0;
  padding-inline-start: 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink);
  line-height: 1.4;
}
.mtg-lib-learn-win {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.4;
}
.mtg-lib-card__complete[aria-pressed='true'] {
  color: var(--mtg-positive);
  border-color: color-mix(in oklch, var(--mtg-positive) 45%, var(--mtg-line-strong));
}
.mtg-lib-era-groups {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-5);
}
.mtg-lib-era-group {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
}
.mtg-lib-era-group__head {
  display: flex;
  align-items: baseline;
  gap: var(--mtg-space-2);
  padding-block-end: var(--mtg-space-1);
  border-bottom: 1px solid color-mix(in oklch, var(--mtg-line) 65%, transparent);
}
.mtg-lib-era-group__title {
  margin: 0;
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-provenance-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: color-mix(in oklch, var(--mtg-surface-inset) 55%, transparent);
  color: var(--mtg-ink-muted);
  border: 0;
}
.mtg-lib-provenance-pill[data-pairing='documented-pairing'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
}
.mtg-lib-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mtg-space-3);
}

/* WUBRG Identity-tinted Card Surfaces & Accent Bars */
.mtg-lib-card {
  position: relative;
  overflow: hidden;
  min-inline-size: 0;
  text-align: left;
  border: 1px solid color-mix(in oklch, var(--mtg-line) 78%, transparent);
  border-radius: var(--mtg-radius-lg);
  background: linear-gradient(
    155deg,
    color-mix(in oklab, var(--lib-identity, var(--mtg-surface-inset)) 13%, var(--mtg-surface-raised)) 0%,
    var(--mtg-surface-raised) 58%,
    var(--mtg-surface-sunken) 100%
  );
  color: var(--mtg-ink);
  cursor: pointer;
  font: inherit;
  box-shadow: var(--mtg-shadow-raised);
  transition: border-color var(--mtg-duration-fast) var(--mtg-ease), transform var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-card::before {
  content: '';
  position: absolute;
  inset-block-start: 0;
  inset-inline: 0;
  block-size: 3px;
  z-index: 2;
  background: var(--lib-trim, var(--mtg-line-strong));
  pointer-events: none;
}
.mtg-lib-card[data-identity='w'] { --lib-identity: var(--mtg-color-w); --lib-trim: var(--mtg-color-w); }
.mtg-lib-card[data-identity='u'] { --lib-identity: var(--mtg-color-u); --lib-trim: var(--mtg-color-u); }
.mtg-lib-card[data-identity='b'] { --lib-identity: var(--mtg-color-b); --lib-trim: var(--mtg-color-b); }
.mtg-lib-card[data-identity='r'] { --lib-identity: var(--mtg-color-r); --lib-trim: var(--mtg-color-r); }
.mtg-lib-card[data-identity='g'] { --lib-identity: var(--mtg-color-g); --lib-trim: var(--mtg-color-g); }
.mtg-lib-card[data-identity='c'] { --lib-identity: var(--mtg-color-c); --lib-trim: var(--mtg-color-c); }
.mtg-lib-card[data-identity='m'] {
  --lib-identity: var(--mtg-color-m);
  --lib-trim: var(--color-trim, var(--mtg-color-m));
}
.mtg-lib-card:hover {
  border-color: color-mix(in oklch, var(--mtg-accent) 60%, var(--mtg-line-strong));
}
.mtg-lib-card:focus-visible {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 2px;
}
.mtg-lib-card[data-playable='false'] {
  background: var(--mtg-surface-sunken);
  border-style: dashed;
}
.mtg-lib-card[data-playable='false']::before {
  opacity: 0.45;
}

/* Compact 2-line scannable card with left art / set-emblem frame */
.mtg-lib-card:not(.mtg-lib-card--featured) {
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mtg-space-3);
  padding: calc(var(--mtg-space-3) + 2px) var(--mtg-space-3) var(--mtg-space-3);
}
.mtg-lib-card__thumb {
  inline-size: 4.5rem;
  block-size: 5rem;
  border-radius: var(--mtg-radius-md);
  overflow: hidden;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid color-mix(in oklch, var(--lib-identity, var(--mtg-line-strong)) 34%, var(--mtg-line));
  background: radial-gradient(
    circle at 30% 25%,
    color-mix(in oklab, var(--lib-identity, var(--mtg-accent)) 28%, var(--mtg-surface-sunken)) 0%,
    var(--mtg-surface-sunken) 85%
  );
}
.mtg-lib-card__thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 20%;
  display: block;
}
.mtg-lib-card__set-icon {
  inline-size: 2.25rem;
  block-size: 2.25rem;
  background-color: color-mix(in oklab, var(--lib-identity, var(--mtg-accent)) 45%, var(--mtg-ink));
  -webkit-mask: var(--mtg-set-icon) center / contain no-repeat;
  mask: var(--mtg-set-icon) center / contain no-repeat;
}
.mtg-lib-card__monogram {
  font-family: var(--mtg-font-card);
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  letter-spacing: 0.06em;
  color: color-mix(in oklab, var(--lib-identity, var(--mtg-accent)) 45%, var(--mtg-ink));
}
.mtg-lib-card__info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-inline-size: 0;
}
.mtg-lib-card__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-lib-card__top .mtg-deckcard__colors {
  margin-inline-start: auto;
  flex: none;
}
.mtg-lib-card__eyebrow {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mtg-lib-status-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: color-mix(in oklch, var(--mtg-surface-inset) 70%, transparent);
  color: var(--mtg-ink-muted);
  border: 1px solid color-mix(in oklch, var(--mtg-line) 70%, transparent);
}
.mtg-lib-status-pill[data-status='playable'] {
  color: var(--mtg-positive);
  background: color-mix(in oklch, var(--mtg-positive) 12%, transparent);
  border-color: color-mix(in oklch, var(--mtg-positive) 38%, transparent);
}
.mtg-lib-status-pill[data-status='compiled-unqualified'] {
  color: var(--mtg-pending);
  background: var(--mtg-status-pending);
  border-color: color-mix(in oklch, var(--mtg-pending) 42%, transparent);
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
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  background: var(--mtg-accent-soft);
  color: var(--mtg-accent);
  border: 1px solid color-mix(in oklch, var(--mtg-accent) 45%, transparent);
}
.mtg-lib-card__title {
  margin: 0;
  font-size: var(--mtg-text-base);
  font-weight: 700;
  line-height: 1.25;
  color: var(--mtg-ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: break-word;
}
.mtg-lib-card__subtitle {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Featured Matchup & Lesson Cards with Art-Backed Banner */
.mtg-lib-card--featured {
  display: flex;
  flex-direction: column;
  padding: 0;
  gap: 0;
  cursor: default;
}
.mtg-lib-card__hero {
  position: relative;
  block-size: 6.25rem;
  overflow: hidden;
  background: linear-gradient(
    135deg,
    color-mix(in oklab, var(--lib-identity, var(--mtg-accent)) 30%, var(--mtg-surface-sunken)) 0%,
    var(--mtg-surface-sunken) 85%
  );
}
.mtg-lib-card__hero[data-has-art='false'] {
  block-size: 3.75rem;
}
.mtg-lib-card__hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 22%;
  display: block;
}
.mtg-lib-card__hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    color-mix(in oklch, var(--mtg-surface-sunken) 32%, transparent) 0%,
    color-mix(in oklch, var(--mtg-surface-sunken) 52%, transparent) 52%,
    var(--mtg-surface-raised) 100%
  );
}
.mtg-lib-card__hero-top {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: calc(var(--mtg-space-2) + 4px) var(--mtg-space-3) var(--mtg-space-2);
}
.mtg-lib-card__hero-badges {
  display: inline-flex;
  align-items: center;
  gap: var(--mtg-space-1);
  flex: none;
}
.mtg-lib-card__hero-icon {
  position: absolute;
  inset-inline-end: var(--mtg-space-3);
  inset-block-end: var(--mtg-space-2);
  inline-size: 2rem;
  block-size: 2rem;
  opacity: 0.35;
  background-color: var(--mtg-ink);
  -webkit-mask: var(--mtg-set-icon) center / contain no-repeat;
  mask: var(--mtg-set-icon) center / contain no-repeat;
}
.mtg-lib-card__body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3) var(--mtg-space-4) var(--mtg-space-4);
  min-inline-size: 0;
}
.mtg-lib-card__event {
  margin: 0;
  ${MICRO_LABEL}
  color: var(--mtg-accent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mtg-lib-card__hero[data-has-art='true'] .mtg-lib-card__event {
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  background: color-mix(in oklch, var(--mtg-surface-sunken) 74%, transparent);
}
.mtg-lib-card__matchup {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink-muted);
  line-height: 1.35;
}
.mtg-lib-card__matchup strong {
  color: var(--mtg-ink);
}
.mtg-lib-card__caption {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
  line-height: 1.35;
}
.mtg-lib-card__blurb {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.mtg-lib-card__actions {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  margin-block-start: auto;
  padding-block-start: var(--mtg-space-2);
}
.mtg-lib-card__play {
  width: 100%;
  justify-content: center;
}
.mtg-lib-card__actions-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-lib-card__actions-row > .mtg-btn {
  flex: 1 1 auto;
  min-inline-size: max-content;
  padding-inline: var(--mtg-space-2);
  justify-content: center;
  white-space: nowrap;
  font-size: var(--mtg-text-xs);
}
.mtg-lib-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  background: color-mix(in oklch, var(--mtg-surface-inset) 65%, transparent);
  color: var(--mtg-ink-muted);
  border: 0;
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
  padding-block-start: max(var(--mtg-space-4), env(safe-area-inset-top, 0px));
  padding-block-end: max(var(--mtg-space-4), env(safe-area-inset-bottom, 0px));
  padding-inline-start: max(var(--mtg-space-4), var(--shell-safe-left, env(safe-area-inset-left, 0px)));
  padding-inline-end: max(var(--mtg-space-4), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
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
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  border-bottom: 1px solid var(--mtg-line);
  background: var(--mtg-surface-rail);
  flex: none;
}
.mtg-lib-sheet__head[data-has-art='true'] {
  padding-block: var(--mtg-space-4);
}
.mtg-lib-sheet__hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 22%;
  opacity: 0.36;
  pointer-events: none;
}
.mtg-lib-sheet__hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    color-mix(in oklch, var(--mtg-surface-rail) 88%, transparent) 0%,
    color-mix(in oklch, var(--mtg-surface-rail) 68%, transparent) 60%,
    color-mix(in oklch, var(--mtg-surface-rail) 84%, transparent) 100%
  );
  pointer-events: none;
}
.mtg-lib-sheet__title-wrap {
  position: relative;
  z-index: 1;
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
  position: relative;
  z-index: 1;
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
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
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
.mtg-lib-detail__missing {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
  padding-block-start: var(--mtg-space-2);
  border-top: 1px dashed var(--mtg-line);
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
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  border: 1px solid color-mix(in oklch, var(--mtg-line) 75%, transparent);
  color: var(--mtg-ink-faint);
}
.mtg-lib-axis[data-active='true'] {
  color: var(--mtg-positive);
  background: color-mix(in oklch, var(--mtg-positive) 10%, transparent);
  border-color: color-mix(in oklch, var(--mtg-positive) 38%, transparent);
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
  display: inline-flex;
  flex-wrap: nowrap;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-page);
  max-inline-size: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}
.mtg-lib-detail__side-switch::-webkit-scrollbar { display: none; }
.mtg-lib-detail__side-switch > .mtg-btn {
  flex: none;
  white-space: nowrap;
  border: 1px solid transparent;
  border-radius: calc(var(--mtg-radius-md) - 2px);
  background: transparent;
  box-shadow: none;
  color: var(--mtg-ink-muted);
}
.mtg-lib-detail__side-switch > .mtg-btn[aria-pressed='true'] {
  background: var(--mtg-surface-raised);
  color: var(--mtg-accent);
  border-color: color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line-strong));
  box-shadow: var(--mtg-shadow-raised);
  font-weight: 600;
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
.mtg-lib-detail__grouped-lists {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
}
.mtg-lib-detail__subgroup {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mtg-lib-detail__subgroup-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-block-end: 2px;
  border-bottom: 1px dashed color-mix(in oklch, var(--mtg-line) 65%, transparent);
}
.mtg-lib-detail__subgroup-title {
  ${MICRO_LABEL}
  color: var(--mtg-ink-muted);
}
/* Constructed Explorer bar */
.mtg-lib-explorer {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
  background: var(--mtg-surface-rail);
}
.mtg-lib-explorer__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2) var(--mtg-space-3);
}
.mtg-lib-explorer__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
  flex: 1 1 20rem;
}
.mtg-lib-explorer__label {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
  min-inline-size: 5rem;
}
.mtg-lib-explorer__pills {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mtg-space-1);
  overflow-x: auto;
  scrollbar-width: none;
  max-inline-size: 100%;
  flex: 1 1 auto;
  -webkit-overflow-scrolling: touch;
}
.mtg-lib-explorer__pills::-webkit-scrollbar { display: none; }
.mtg-lib-explorer__selects,
.mtg-lib-explorer__set-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-lib-explorer__field {
  flex-direction: row;
  align-items: center;
  gap: var(--mtg-space-1);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-lib-explorer__clear {
  font-size: var(--mtg-text-xs);
  padding: 5px var(--mtg-space-3);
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
  align-items: stretch;
  font-size: var(--mtg-text-sm);
}
.mtg-lib-detail__slot-btn {
  display: flex;
  align-items: baseline;
  gap: var(--mtg-space-2);
  width: 100%;
  text-align: left;
  padding: 4px 6px;
  border: 1px solid transparent;
  border-radius: var(--mtg-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition: background var(--mtg-duration-fast) var(--mtg-ease), border-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-lib-detail__slot-btn:hover {
  background: var(--mtg-surface-raised);
  border-color: var(--mtg-line);
}
.mtg-lib-detail__slot-btn:focus-visible {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 1px;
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
.mtg-lib-detail__curve {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-page);
  border: 1px solid var(--mtg-line);
}
.mtg-lib-detail__curve-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__curve .mtg-curve {
  margin: 0;
}
.mtg-lib-detail__curve .mtg-curve__bar {
  block-size: 2.25rem;
}
.mtg-lib-briefing {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-rail);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-md);
}
.mtg-lib-briefing__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-lib-briefing__head .mtg-lib-detail__section-title {
  margin: 0;
}
.mtg-lib-briefing__record {
  margin: 0;
  padding: var(--mtg-space-2);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.45;
}
.mtg-lib-briefing__why {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mtg-lib-briefing__label {
  ${MICRO_LABEL}
  color: var(--mtg-accent);
}
.mtg-lib-briefing__text {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
  line-height: 1.45;
}
.mtg-lib-briefing__decks {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr));
  gap: var(--mtg-space-3);
}
.mtg-lib-briefing__deck {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-lib-briefing__deck-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
}
.mtg-lib-briefing__deck-title {
  margin: 0;
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-lib-briefing__points {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-lib-briefing__points dt {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
  margin-top: var(--mtg-space-1);
}
.mtg-lib-briefing__points dd {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink);
  line-height: 1.45;
}
.mtg-lib-briefing__keycards {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-lib-briefing__card-chip {
  font-size: var(--mtg-text-xs);
  cursor: pointer;
}
.mtg-lib-briefing__popular {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  border-top: 1px dashed var(--mtg-line);
  padding-block-start: var(--mtg-space-2);
}
.mtg-lib-briefing__popular-toggle {
  align-self: flex-start;
}
.mtg-lib-briefing__popular-body {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-lib-briefing__popular-list {
  margin: 0;
  padding-inline-start: 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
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
.mtg-lib-sheet__mode-note {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  text-align: right;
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
.mtg-lib-cardpeek-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(var(--mtg-space-4), env(safe-area-inset-top, 0px)) max(var(--mtg-space-4), env(safe-area-inset-right, 0px)) max(var(--mtg-space-4), env(safe-area-inset-bottom, 0px)) max(var(--mtg-space-4), env(safe-area-inset-left, 0px));
  background: color-mix(in oklch, var(--mtg-surface-sunken) 82%, transparent);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.mtg-lib-cardpeek {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mtg-space-3);
  max-width: min(26rem, 100%);
  max-height: 92dvh;
  overflow-y: auto;
}
.mtg-lib-cardpeek__fallback {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-4);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
}
.mtg-lib-cardpeek__title {
  margin: 0;
  font-size: var(--mtg-text-lg);
  color: var(--mtg-ink);
}
.mtg-lib-cardpeek__close {
  align-self: stretch;
  justify-content: center;
}

@media (pointer: coarse) {
  .mtg-lib-card,
  .mtg-lib-card__actions > .mtg-btn,
  .mtg-lib-card__actions-row > .mtg-btn,
  .mtg-lib-category-pill,
  .mtg-lib-subpill,
  .mtg-lib-shelf__more,
  .mtg-lib-quickcard > .mtg-btn,
  .mtg-lib-quickcard__actions > .mtg-btn,
  .mtg-lib-quickband__head-actions > .mtg-btn,
  .mtg-lib-active-chip,
  .mtg-lib-active-filters__reset,
  .mtg-lib-detail__swap,
  .mtg-lib-detail__slot-btn,
  .mtg-lib-briefing__card-chip,
  .mtg-lib-briefing__popular-toggle,
  .mtg-lib-pill,
  .mtg-lib-explorer__clear,
  .mtg-lib-filters__reset,
  .mtg-lib-filters__done,
  .mtg-lib-filters-toggle,
  .mtg-lib-tracked-toggle,
  .mtg-lib-sheet__close,
  .mtg-lib-sheet__actions > .mtg-btn,
  .mtg-lib-cardpeek__close,
  .mtg-lib-detail__side-switch > .mtg-btn,
  .mtg-lib-detail__learn .mtg-lib-card__complete,
  .mtg-era-tour__banner-btn,
  .mtg-era-tour__deck-btn,
  .mtg-era-tour__opp-play,
  .mtg-era-tour__inspect-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}

/* iPad portrait & phone landscape (700px+): balanced 2-column bento grids with 16px gap */
@media (min-width: 700px) {
  .mtg-lib-quickband__grid {
    grid-auto-flow: row;
    grid-auto-columns: unset;
    grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
    overflow-x: visible;
  }
  .mtg-lib-rail,
  .mtg-lib-rail--featured,
  .mtg-lib-grid,
  .mtg-lib-grid--classic {
    grid-auto-flow: row;
    grid-auto-columns: unset;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--mtg-space-4);
    overflow-x: visible;
  }
  .mtg-lib-card__hero {
    block-size: 7rem;
  }
}

/* iPad landscape & desktop (1024px+): calm 3-column bento grids (2-up when shelf has 2 items) */
@media (min-width: 1024px) {
  .mtg-lib-rail,
  .mtg-lib-rail--featured,
  .mtg-lib-grid,
  .mtg-lib-grid--classic {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--mtg-space-4);
  }
  .mtg-lib-rail[data-count='2'],
  .mtg-lib-rail--featured[data-count='2'] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* Native 3-match Era Tour banner and sheet */
.mtg-era-tour-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line-strong));
  border-radius: var(--mtg-radius-lg);
}
.mtg-era-tour-banner__body {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
  flex: 1 1 18rem;
  min-inline-size: 0;
}
.mtg-era-tour-banner__badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
}
.mtg-era-tour-banner__title {
  margin: 0;
  font-size: var(--mtg-text-md);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-era-tour-banner__status {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink);
}
.mtg-era-tour-banner__note,
.mtg-era-tour__honest {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-era-tour-banner__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-era-tour__stepper {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--mtg-space-2);
}
.mtg-era-tour__step {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--mtg-space-2);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-era-tour__step[data-status='current'] {
  border-color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
}
.mtg-era-tour__step[data-status='won'] {
  border-color: color-mix(in oklch, var(--mtg-positive) 45%, var(--mtg-line));
}
.mtg-era-tour__step[data-status='lost'] {
  border-color: color-mix(in oklch, var(--mtg-negative) 45%, var(--mtg-line));
}
.mtg-era-tour__step-num,
.mtg-era-tour__step-state {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-era-tour__step-name {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink);
}
.mtg-era-tour__stage {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
}
.mtg-era-tour__deck-grid,
.mtg-era-tour__opp-choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
  gap: var(--mtg-space-3);
}
.mtg-era-tour__deck-card,
.mtg-era-tour__opp-card {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
}
.mtg-era-tour__deck-card[data-selected='true'] {
  border-color: var(--mtg-accent);
  box-shadow: inset 0 0 0 1px var(--mtg-accent);
}
.mtg-era-tour__opp-head {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-era-tour__opp-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
}
.mtg-era-tour__opp-title {
  margin: 0;
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-era-tour__opp-summary,
.mtg-era-tour__opp-scout {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  line-height: 1.45;
}
.mtg-era-tour__opp-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
}
.mtg-era-tour__your-deck {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-era-tour__your-deck-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink);
}
.mtg-era-tour__decklist {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding-top: var(--mtg-space-2);
  border-top: 1px solid var(--mtg-line);
}
.mtg-era-tour__results {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
}
.mtg-era-tour__result-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-era-tour__result-opp {
  flex: 1 1 12rem;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink);
}
.mtg-lib-quick-emblems-bar {
  padding: var(--mtg-space-2) var(--mtg-space-3);
  border-bottom: 1px solid var(--mtg-line);
  background: var(--mtg-surface-sunken);
}
.mtg-quick-emblems {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-quick-emblems__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-quick-emblems__title {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
}
.mtg-quick-emblems__clear {
  min-block-size: 28px;
  padding: 2px 8px;
  font-size: var(--mtg-text-xs);
}
.mtg-quick-emblems__pills {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-quick-emblems__pill {
  min-block-size: 38px;
  padding: 6px 12px;
  font-size: var(--mtg-text-sm);
  font-weight: 600;
}
.mtg-quick-emblems[data-compact='true'] .mtg-quick-emblems__pill {
  min-block-size: 36px;
  padding: 4px 10px;
  font-size: var(--mtg-text-xs);
}
.mtg-quick-emblems__note {
  margin: 0;
  font-size: var(--mtg-text-xs);
  line-height: 1.4;
  color: var(--mtg-ink-muted);
}
.mtg-battle-box-landing {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__jumpstart {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
}
.mtg-lib-detail__jumpstart-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-jumpstart {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  padding: var(--mtg-space-4);
  max-inline-size: 72rem;
  margin-inline: auto;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.mtg-jumpstart__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--mtg-space-3);
}
.mtg-jumpstart__titles {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
}
.mtg-jumpstart__title {
  margin: 0;
  font-size: var(--mtg-text-xl);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-jumpstart__subtitle {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink-muted);
}
.mtg-jumpstart__head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-2);
}
.mtg-jumpstart__pickers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: var(--mtg-space-4);
}
.mtg-jumpstart__column {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
}
.mtg-jumpstart__column-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-jumpstart__column-title {
  margin: 0;
  font-size: var(--mtg-text-base);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-jumpstart__pack-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--mtg-space-2);
}
.mtg-jumpstart__pack-btn {
  display: flex;
  align-items: center;
  gap: var(--mtg-space-2);
  min-block-size: 48px;
  padding: var(--mtg-space-2);
  text-align: left;
  justify-content: flex-start;
}
.mtg-jumpstart__pack-thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: var(--mtg-radius-sm);
  flex: 0 0 auto;
}
.mtg-jumpstart__pack-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
  flex: 1 1 auto;
}
.mtg-jumpstart__pack-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-1);
}
.mtg-jumpstart__pack-name {
  font-size: var(--mtg-text-sm);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mtg-jumpstart__pack-style {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-jumpstart__preview {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
}
.mtg-jumpstart__preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-jumpstart__preview-title {
  margin: 0;
  font-size: var(--mtg-text-base);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-jumpstart__preview-meta {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-jumpstart__slot-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: var(--mtg-space-1) var(--mtg-space-3);
}
.mtg-jumpstart__slot {
  display: flex;
  align-items: baseline;
  gap: var(--mtg-space-2);
  font-size: var(--mtg-text-xs);
}
.mtg-jumpstart__slot-count {
  font-family: var(--mtg-font-mono);
  font-weight: 600;
  color: var(--mtg-ink-faint);
}
.mtg-jumpstart__slot-name {
  flex: 1 1 auto;
  color: var(--mtg-ink);
}
.mtg-jumpstart__slot-cat {
  color: var(--mtg-ink-muted);
}

/* Mobile portrait & short landscape (e.g. 390x844 phone, 844x390 landscape): full-height bottom sheet */
@media (max-width: 48rem), (max-height: 36rem) {
  .mtg-lib-shelf__caption {
    display: none;
  }
  .mtg-lib-head__actions {
    justify-content: stretch;
  }
  .mtg-lib-search {
    max-inline-size: none;
  }
  .mtg-lib-filters:not([data-open='true']) {
    display: none;
  }
  .mtg-lib-quickband:has(.mtg-lib-quickband__empty) {
    display: none;
  }
  .mtg-lib-filter-row__label {
    min-inline-size: 100%;
  }
  .mtg-lib-sheet__mode-note {
    text-align: left;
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
    padding-block-start: max(var(--mtg-space-3), env(safe-area-inset-top, 0px));
    padding-inline-start: max(var(--mtg-space-4), var(--shell-safe-left, env(safe-area-inset-left, 0px)));
    padding-inline-end: max(var(--mtg-space-4), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  }
  .mtg-lib-sheet__body {
    padding-inline-start: max(var(--mtg-space-4), var(--shell-safe-left, env(safe-area-inset-left, 0px)));
    padding-inline-end: max(var(--mtg-space-4), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
  }
  .mtg-lib-sheet__foot {
    padding-inline-start: max(var(--mtg-space-4), var(--shell-safe-left, env(safe-area-inset-left, 0px)));
    padding-inline-end: max(var(--mtg-space-4), var(--shell-safe-right, env(safe-area-inset-right, 0px)));
    padding-block-end: max(var(--mtg-space-3), env(safe-area-inset-bottom, 0px));
  }
}

/* Explorable Card-Art Commander Hub (#/play/commander) */
.mtg-cmd-hub {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  width: 100%;
  min-inline-size: 0;
  max-inline-size: 76rem;
  margin-inline: auto;
  padding-block-end: calc(var(--mtg-space-6) + env(safe-area-inset-bottom, 0px));
}
.mtg-cmd-hub__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-3);
  min-inline-size: 0;
}
.mtg-cmd-hub__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-cmd-hub__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  flex: 1 1 20rem;
  justify-content: flex-end;
  min-inline-size: 0;
}
.mtg-cmd-hub__colors {
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mtg-space-1);
  overflow-x: auto;
  scrollbar-width: none;
  max-inline-size: 100%;
}
.mtg-cmd-hub__colors::-webkit-scrollbar {
  display: none;
}
.mtg-cmd-filter-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 2.25rem;
}
.mtg-cmd-hub__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-6);
  background: var(--mtg-surface-raised);
  border: 1px dashed var(--mtg-line-strong);
  border-radius: var(--mtg-radius-lg);
}
.mtg-cmd-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mtg-space-3);
  min-inline-size: 0;
}
.mtg-cmd-card__hero {
  block-size: 8.5rem;
}
.mtg-cmd-card__hero[data-has-art='false'] {
  block-size: 4.5rem;
}
.mtg-cmd-card__monogram {
  position: absolute;
  inset-inline-end: var(--mtg-space-3);
  inset-block-end: var(--mtg-space-2);
  font-family: var(--mtg-font-card);
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  letter-spacing: 0.08em;
  color: color-mix(in oklab, var(--lib-identity, var(--mtg-accent)) 50%, var(--mtg-ink-muted));
}
.mtg-cmd-card__commander {
  margin: 0;
  font-size: var(--mtg-text-sm);
  font-weight: 600;
  color: var(--mtg-ink-muted);
}
.mtg-cmd-card__plan {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}
.mtg-cmd-card__leaders {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-cmd-card__leader {
  display: inline-flex;
  align-items: center;
  gap: var(--mtg-space-2);
  padding: 4px var(--mtg-space-2);
  font-size: var(--mtg-text-xs);
  background: var(--mtg-surface-sunken);
  border-color: var(--mtg-line);
  color: var(--mtg-ink-muted);
}
.mtg-cmd-card__leader[aria-pressed='true'],
.mtg-cmd-card__leader[aria-pressed='true']:hover:not(:disabled) {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 48%, var(--mtg-line-strong));
  font-weight: 600;
}
.mtg-cmd-card__leader-kind {
  font-size: 0.6875rem;
  color: var(--mtg-ink-faint);
}
.mtg-cmd-sheet__leaders {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
}
.mtg-cmd-sheet-icon {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  background-color: var(--mtg-ink-muted);
  -webkit-mask: var(--mtg-set-icon) center / contain no-repeat;
  mask: var(--mtg-set-icon) center / contain no-repeat;
}
.mtg-cmd-opp-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mtg-space-2);
}
.mtg-cmd-opp-card {
  position: relative;
  overflow: hidden;
  width: 100%;
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mtg-space-3);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  text-align: left;
  font: inherit;
  cursor: pointer;
  color: var(--mtg-ink);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  transition: border-color var(--mtg-duration-fast) var(--mtg-ease), background var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-cmd-opp-card:hover {
  background: var(--mtg-surface-raised);
  border-color: color-mix(in oklch, var(--mtg-accent) 55%, var(--mtg-line-strong));
}
.mtg-cmd-opp-card:focus-visible {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 2px;
}
.mtg-cmd-opp-card__thumb {
  inline-size: 4.5rem;
  block-size: 4.5rem;
  border-radius: var(--mtg-radius-sm);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
}
.mtg-cmd-opp-card__info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}
.mtg-cmd-opp-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
}
.mtg-cmd-opp-card__title {
  font-size: var(--mtg-text-sm);
  font-weight: 700;
  color: var(--mtg-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mtg-cmd-opp-card__commander {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-cmd-opp-card__meta {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-faint);
}

@media (pointer: coarse) {
  .mtg-cmd-filter-pill,
  .mtg-cmd-card__leader,
  .mtg-cmd-opp-card {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}

@media (min-width: 700px) {
  .mtg-cmd-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--mtg-space-4);
  }
  .mtg-cmd-card__hero {
    block-size: 9.5rem;
  }
  .mtg-cmd-opp-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1024px) {
  .mtg-cmd-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .mtg-cmd-grid[data-count='2'] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* Wave 3 Popular Cubes Draft Hub (Draft & Play Library) */
.mtg-playsection[data-boxed='true'].mtg-cube-browser,
.mtg-cube-browser {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-3);
  margin-block-start: var(--mtg-space-3);
  inline-size: 100%;
  max-inline-size: 76rem;
  box-sizing: border-box;
}
.mtg-cube-browser__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2) var(--mtg-space-3);
}
.mtg-cube-browser__titles {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}
.mtg-cube-browser__hint {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-cube-browser__head-actions {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mtg-space-2);
  flex: 1 1 18rem;
  justify-content: flex-end;
  min-inline-size: 0;
}
.mtg-cube-browser__search {
  flex: 1 1 12rem;
  min-inline-size: 0;
  max-inline-size: 24rem;
}
.mtg-cube-filters {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-cube-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-cube-filter-row__label {
  ${MICRO_LABEL}
  color: var(--mtg-ink-faint);
  min-inline-size: 6rem;
}
.mtg-cube-filter-row__pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-1);
  flex: 1 1 14rem;
  min-inline-size: 0;
}
.mtg-cube-pill[data-favorite='true'] {
  border-color: color-mix(in oklch, var(--mtg-accent) 28%, var(--mtg-line));
}
.mtg-cube-set-select {
  min-inline-size: 7.5rem;
  font-size: var(--mtg-text-xs);
}
.mtg-cube-filter-reset {
  display: flex;
  justify-content: flex-end;
}
.mtg-cube-origin-groups {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-4);
  min-inline-size: 0;
}
.mtg-cube-origin-group {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-cube-origin-group__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-block-end: var(--mtg-space-1);
  border-block-end: 1px solid var(--mtg-line);
}
.mtg-cube-origin-group__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
}
.mtg-cube-origin-group__badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 10px;
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  font-weight: 700;
  letter-spacing: 0.02em;
  background: var(--mtg-surface-sunken);
  color: var(--mtg-ink);
  border: 1px solid var(--mtg-line-strong);
}
.mtg-cube-origin-group__badge[data-origin='taproom-curated'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 45%, var(--mtg-line));
}
.mtg-cube-origin-group__badge[data-origin='mtgo-official'] {
  color: #f6d58e;
  background: rgba(180, 128, 32, 0.2);
  border-color: rgba(246, 213, 142, 0.42);
}
.mtg-cube-origin-group__badge[data-origin='community'] {
  color: #9ed9c8;
  background: rgba(45, 138, 114, 0.2);
  border-color: rgba(158, 217, 200, 0.4);
}
.mtg-cube-origin-group__meta {
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink-faint);
}
.mtg-cube-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mtg-space-3);
  min-inline-size: 0;
}
.mtg-cube-card {
  display: flex;
  flex-direction: column;
  min-inline-size: 0;
  overflow: hidden;
  background: var(--mtg-surface-raised);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
  box-shadow: var(--mtg-shadow-card);
}
.mtg-cube-card[data-selected='true'] {
  border-color: var(--mtg-accent);
  box-shadow: 0 0 0 1px color-mix(in oklch, var(--mtg-accent) 45%, transparent), var(--mtg-shadow-card);
}
.mtg-cube-card__hero {
  position: relative;
  block-size: 7.75rem;
  overflow: hidden;
  background: linear-gradient(135deg, var(--mtg-surface-sunken), var(--mtg-surface-rail));
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: var(--mtg-space-2) var(--mtg-space-3);
}
.mtg-cube-card__hero[data-has-art='false'] {
  block-size: 4.5rem;
}
.mtg-cube-card__hero-img {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  object-fit: cover;
  object-position: center 22%;
}
.mtg-cube-card__hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    rgba(10, 12, 16, 0.72) 0%,
    rgba(10, 12, 16, 0.25) 48%,
    rgba(10, 12, 16, 0.84) 100%
  );
}
.mtg-cube-card__hero-top,
.mtg-cube-card__hero-bottom {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-1);
}
.mtg-cube-card__hero-bottom {
  justify-content: flex-start;
}
.mtg-cube-card__tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: rgba(15, 18, 24, 0.76);
  color: #f4f6fa;
  border: 1px solid rgba(255, 255, 255, 0.16);
}
.mtg-cube-card__tag[data-badge='power-level'][data-power-level='vintage'] {
  background: rgba(164, 114, 24, 0.85);
  border-color: rgba(247, 214, 134, 0.52);
  color: #fff5dc;
}
.mtg-cube-card__tag[data-badge='power-level'][data-power-level='legacy'] {
  background: rgba(74, 108, 178, 0.82);
  border-color: rgba(176, 204, 255, 0.48);
  color: #eef4ff;
}
.mtg-cube-card__tag[data-badge='origin'][data-origin='taproom-curated'] {
  background: rgba(112, 82, 34, 0.82);
  border-color: rgba(232, 196, 128, 0.46);
  color: #fbead0;
}
.mtg-cube-card__tag[data-badge='origin'][data-origin='mtgo-official'] {
  background: rgba(62, 92, 140, 0.82);
  border-color: rgba(166, 198, 248, 0.46);
  color: #edf4ff;
}
.mtg-cube-card__tag[data-badge='origin'][data-origin='community'] {
  background: rgba(34, 112, 92, 0.82);
  border-color: rgba(146, 224, 202, 0.46);
  color: #e6fbf5;
}
.mtg-cube-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3);
  flex: 1 1 auto;
  min-inline-size: 0;
}
.mtg-cube-card__title {
  margin: 0;
  font-size: var(--mtg-text-base);
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-cube-card__meta {
  margin: 0;
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
}
.mtg-cube-card__blurb {
  margin: 0;
  font-size: var(--mtg-text-sm);
  line-height: 1.4;
  color: var(--mtg-ink);
}
.mtg-cube-card__sets,
.mtg-cube-sheet__sets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.mtg-cube-sheet__sets-label {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  font-weight: 600;
}
.mtg-cube-set-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: var(--mtg-surface-sunken);
  color: var(--mtg-ink-muted);
  border: 1px solid var(--mtg-line);
}
.mtg-cube-set-chip[data-favorite='true'] {
  color: var(--mtg-accent);
  border-color: color-mix(in oklch, var(--mtg-accent) 40%, var(--mtg-line));
  background: var(--mtg-accent-soft);
}
.mtg-cube-card__archetypes,
.mtg-cube-card__build {
  margin: 0;
  font-size: var(--mtg-text-xs);
  line-height: 1.4;
  color: var(--mtg-ink-muted);
}
.mtg-cube-card__arch-label {
  font-weight: 700;
  color: var(--mtg-ink);
}
.mtg-cube-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  margin-block-start: auto;
  padding-block-start: var(--mtg-space-1);
}
.mtg-cube-card__inspect-only {
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink-muted);
}
.mtg-cube-sheet__body {
  grid-template-columns: minmax(0, 1fr);
}
.mtg-cube-sheet__blurb {
  margin: 0;
  font-size: var(--mtg-text-sm);
  color: var(--mtg-ink);
  line-height: 1.45;
}
.mtg-cube-sheet__stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtg-space-1);
}
.mtg-cube-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-pill);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  color: var(--mtg-ink-muted);
}
.mtg-cube-badge[data-playable='true'] {
  color: var(--mtg-accent);
  background: var(--mtg-accent-soft);
  border-color: color-mix(in oklch, var(--mtg-accent) 42%, var(--mtg-line));
}
.mtg-cube-build-box {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-1);
  padding: var(--mtg-space-2) var(--mtg-space-3);
  background: var(--mtg-surface-sunken);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
}
.mtg-cube-build-box__line {
  margin: 0;
  font-size: var(--mtg-text-xs);
  line-height: 1.45;
  color: var(--mtg-ink);
}
.mtg-cube-sheet__foot {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mtg-space-2);
  padding: var(--mtg-space-3) var(--mtg-space-4);
  border-block-start: 1px solid var(--mtg-line);
  background: var(--mtg-surface-rail);
}
.mtg-lib-detail__cube-guide {
  display: flex;
  flex-direction: column;
  gap: var(--mtg-space-2);
  margin-block-start: var(--mtg-space-3);
}

@media (pointer: coarse) {
  .mtg-cube-pill,
  .mtg-cube-set-select,
  .mtg-cube-card__actions > .mtg-btn,
  .mtg-cube-sheet__foot > .mtg-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
}

@media (max-width: 48rem) {
  .mtg-cube-browser {
    padding: var(--mtg-space-2);
  }
  .mtg-cube-filter-row__label {
    min-inline-size: 100%;
  }
  .mtg-cube-filter-row__pills {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    max-inline-size: 100%;
  }
  .mtg-cube-filter-row__pills::-webkit-scrollbar {
    display: none;
  }
  .mtg-cube-pill {
    flex: 0 0 auto;
    white-space: nowrap;
  }
}

@media (min-width: 700px) {
  .mtg-cube-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1120px) {
  .mtg-cube-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
`;
