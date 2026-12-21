/**
 * Battle Box Land Station strip/drawer layout across desktop, mobile portrait,
 * mobile landscape, and handheld (Retroid Pocket 6) viewports.
 */
import { SHORT_VIEWPORT_QUERY } from './geometry';

export const LAND_STATION_CSS = `
.mtg-land-station {
  display: flex;
  align-items: center;
  gap: var(--mtg-space-1);
  padding: 3px var(--mtg-space-2);
  border-block-start: 1px solid var(--mtg-line);
  background: color-mix(in oklch, var(--mtg-surface-rail) 88%, var(--mtg-surface));
  min-width: 0;
  max-width: 100%;
  flex: 0 0 auto;
}
.mtg-land-station[data-ready='true'] {
  border-block-start-color: color-mix(in oklch, var(--mtg-ready) 65%, var(--mtg-line));
  background: color-mix(in oklch, var(--mtg-ready) 7%, var(--mtg-surface-rail));
}
.mtg-land-station__toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 32px;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink);
  background: var(--mtg-surface-raised);
  border-color: var(--mtg-line);
  white-space: nowrap;
}
.mtg-land-station__toggle[data-ready='true'] {
  border-color: var(--mtg-ready);
  box-shadow: inset 2px 0 0 0 var(--mtg-ready);
}
.mtg-land-station__count {
  color: var(--mtg-ink-muted);
  font-variant-numeric: tabular-nums;
}
.mtg-land-station__dot {
  color: var(--mtg-ready);
  font-size: 0.65em;
  line-height: 1;
}
.mtg-land-station__chevron {
  color: var(--mtg-ink-muted);
  font-size: 0.85em;
}
.mtg-land-station__drawer {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  min-width: 0;
  flex: 1 1 auto;
  padding-block: 1px;
  -webkit-overflow-scrolling: touch;
}
.mtg-land-station__item {
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
}
.mtg-land-station__card {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 32px;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 500;
  white-space: nowrap;
  color: var(--mtg-ink);
  background: var(--mtg-surface-raised);
  border-color: var(--mtg-line);
  transition: border-color 110ms ease, background 110ms ease, transform 90ms ease;
}
.mtg-land-station__card[data-ready='true'] {
  cursor: pointer;
  border-color: var(--mtg-ready);
  background: color-mix(in oklch, var(--mtg-ready) 14%, var(--mtg-surface-raised));
}
.mtg-land-station__card[data-ready='true']:hover,
.mtg-land-station__card[data-ready='true']:focus-visible {
  background: color-mix(in oklch, var(--mtg-ready) 24%, var(--mtg-surface-raised));
  transform: translateY(-1px);
}
.mtg-land-station__card[data-ready='false'] {
  opacity: 0.52;
  cursor: default;
}
.mtg-land-station__card[data-tapped-entry='true'] {
  border-style: dashed;
}
.mtg-land-station__pips {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  line-height: 1;
}
.mtg-land-station__name {
  line-height: 1.1;
}
.mtg-land-station__etb {
  font-size: 0.8em;
  color: var(--mtg-ink-muted);
  line-height: 1;
}
.mtg-land-station__empty {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  padding-inline: 4px;
}
.mtg-land-station--compact {
  padding: 2px 8px;
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-sm);
  background: var(--mtg-surface-rail);
  justify-content: space-between;
}
.mtg-land-station__summary {
  font-size: var(--mtg-text-xs);
  color: var(--mtg-ink-muted);
  font-variant-numeric: tabular-nums;
}
.mtg-play[data-opening-hand='true'] .mtg-land-station {
  display: none;
}
.mtg-land-station[data-seat='you'][data-open='false'] {
  align-self: flex-end;
  width: fit-content;
  height: auto;
  min-height: 0;
  padding: 2px var(--mtg-space-1);
  border: 0;
  background: transparent;
}
@media (pointer: coarse) {
  .mtg-land-station__toggle,
  .mtg-land-station__card {
    min-block-size: 40px;
    padding: 4px 10px;
  }
}
@media ${SHORT_VIEWPORT_QUERY} {
  .mtg-land-station {
    padding: 1px var(--mtg-space-1);
    gap: 4px;
  }
  .mtg-land-station__toggle,
  .mtg-land-station__card {
    min-block-size: 28px;
    padding: 1px 7px;
    font-size: 0.7rem;
  }
  .mtg-land-station__name {
    max-width: 5.5rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Collapsed Battle Box Land Station gives its vertical track back to the battlefield
     and docks the reopen pill cleanly onto the right edge of the near hand rail
     so it never collides with the Phase Bar tail controls above it. */
  .mtg-board__side[data-seat='you']:has(> .mtg-land-station[data-seat='you'][data-open='false']) {
    position: relative;
  }
  .mtg-board__side[data-seat='you']:has(> .mtg-land-station[data-seat='you'][data-open='false']) > .mtg-zone[data-tone='rail'] {
    padding-inline-end: 8.5rem;
  }
  .mtg-land-station[data-seat='you'][data-open='false'] {
    align-self: stretch;
    width: auto;
    height: 0;
    min-height: 0;
    padding: 0;
    margin: 0;
    border: 0;
    background: transparent;
    overflow: visible;
    pointer-events: none;
    position: relative;
    z-index: 6;
  }
  .mtg-land-station[data-seat='you'][data-open='false'] > .mtg-land-station__toggle {
    pointer-events: auto;
    position: absolute;
    inset-inline-end: 4px;
    inset-block-start: 4px;
    inset-block-end: auto;
    min-block-size: 26px;
    padding: 2px 8px;
    box-shadow: var(--mtg-shadow-card);
  }
}
@media (max-width: 48rem) and (orientation: portrait) {
  .mtg-land-station {
    padding: 2px var(--mtg-space-1);
    gap: 4px;
  }
  .mtg-land-station__toggle {
    min-block-size: 32px;
    padding: 2px 7px;
    font-size: 0.7rem;
  }
  .mtg-land-station__name {
    display: none;
  }
  .mtg-land-station__card {
    min-block-size: 32px;
    padding: 2px 7px;
  }
}
`;
