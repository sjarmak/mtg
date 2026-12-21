/**
 * Collapsible strip for opponent hidden-zone cards currently known to the viewer.
 */
import { SHORT_VIEWPORT_QUERY } from './geometry';

export const REVEALED_CARDS_CSS = `
.mtg-revealed-cards {
  display: flex;
  align-items: center;
  gap: var(--mtg-space-1);
  padding: 2px var(--mtg-space-2);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: color-mix(in oklch, var(--mtg-surface-rail) 88%, var(--mtg-surface));
  min-width: 0;
  max-width: 100%;
  flex: 0 0 auto;
}
.mtg-board__side[data-seat='opponent']:not([data-side-panel='true']) > .mtg-revealed-cards {
  order: -1;
}
.mtg-board__side[data-side-panel='true'] > .mtg-revealed-cards {
  grid-column: 1 / -1;
}
.mtg-revealed-cards[data-open='false'] {
  width: fit-content;
  align-self: flex-start;
}
.mtg-revealed-cards__toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 28px;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 600;
  color: var(--mtg-ink);
  background: var(--mtg-surface-raised);
  border-color: var(--mtg-line);
  white-space: nowrap;
}
.mtg-revealed-cards__title {
  font-variant-numeric: tabular-nums;
}
.mtg-revealed-cards__chevron {
  color: var(--mtg-ink-muted);
  font-size: 0.85em;
}
.mtg-revealed-cards__drawer {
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
.mtg-revealed-cards__item {
  flex: 0 0 auto;
  display: inline-flex;
}
.mtg-revealed-cards__item[data-pointed='true'] > .mtg-revealed-cards__card {
  border-color: var(--mtg-accent);
  box-shadow: 0 0 0 1px var(--mtg-accent);
}
.mtg-revealed-cards__card {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 28px;
  padding: 2px 8px;
  border-radius: var(--mtg-radius-sm);
  font-size: var(--mtg-text-xs);
  font-weight: 500;
  white-space: nowrap;
  color: var(--mtg-ink);
  background: var(--mtg-surface-raised);
  border-color: var(--mtg-line);
  cursor: pointer;
}
.mtg-revealed-cards__card:hover,
.mtg-revealed-cards__card:focus-visible {
  border-color: var(--mtg-accent);
  background: color-mix(in oklch, var(--mtg-accent) 12%, var(--mtg-surface-raised));
}
.mtg-revealed-cards__name {
  line-height: 1.15;
}
.mtg-revealed-cards__cost {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  line-height: 1;
}
.mtg-revealed-cards__tag {
  padding: 0 4px;
  border-radius: var(--mtg-radius-pill);
  background: var(--mtg-surface-sunken);
  color: var(--mtg-ink-muted);
  font-size: 0.625rem;
  font-weight: 600;
  line-height: 1.3;
}
@media (pointer: coarse) {
  .mtg-revealed-cards__toggle,
  .mtg-revealed-cards__card {
    min-block-size: 36px;
    padding: 3px 10px;
  }
}
@media ${SHORT_VIEWPORT_QUERY} {
  .mtg-revealed-cards {
    padding: 1px var(--mtg-space-1);
    gap: 4px;
  }
  .mtg-revealed-cards__toggle,
  .mtg-revealed-cards__card {
    min-block-size: 26px;
    padding: 1px 7px;
    font-size: 0.7rem;
  }
}
`;
