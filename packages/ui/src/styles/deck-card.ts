import { TOUCH_TARGET_PX } from './touch';

const DECK_CARD = `
.mtg-deckcards {
  display: grid; gap: var(--mtg-space-3);
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: auto;
}
@media (min-width: 40rem) { .mtg-deckcards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 75rem) { .mtg-deckcards { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (min-width: 112rem) { .mtg-deckcards { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.mtg-deckcard {
  appearance: none; cursor: pointer; font: inherit; text-align: left; text-decoration: none;
  display: flex; flex-direction: column; align-items: stretch; gap: var(--mtg-space-2);
  position: relative; isolation: isolate;
  padding: 15px 17px; min-inline-size: 0;
  border: 2px solid var(--mtg-card-edge); border-radius: 12px;
  background: var(--color-trim, linear-gradient(var(--identity), var(--identity))) padding-box;
  color: var(--mtg-ink);
  box-shadow: var(--mtg-shadow-raised);
  transition: outline-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-deckcard::before {
  content: ''; position: absolute; inset: 4px; z-index: -1; pointer-events: none;
  border-radius: 7px; background: var(--mtg-surface-raised);
}
.mtg-deckcard:hover { outline: 1px solid var(--mtg-line-strong); outline-offset: 1px; }
article.mtg-deckcard { cursor: default; }
.mtg-deckcard[data-opponent='true'] { outline: 1px solid var(--mtg-line-strong); outline-offset: 2px; }
.mtg-deckcard[data-selected='true'] {
  outline: 2px solid var(--mtg-accent); outline-offset: 2px;
}
.mtg-deckcard[data-unavailable='true'] {
  background: var(--mtg-line) padding-box;
  border-color: var(--mtg-line);
  box-shadow: none;
  color: var(--mtg-ink-muted);
  opacity: 0.62;
  filter: saturate(0.2);
}
.mtg-deckcard[data-unavailable='true']::before { background: var(--mtg-surface-sunken); }
.mtg-deckcard[data-unavailable='true']:hover { outline: none; }
.mtg-deckcard[data-unavailable='true'] .mtg-deckcard__name { color: var(--mtg-ink-muted); }
.mtg-deckcard[data-unavailable='true'] .mtg-deckcard__colors { opacity: 0.65; }
.mtg-deckcard:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 5px; }
.mtg-deckcard:not(article)[data-selected='true'] .mtg-deckcard__name::before { content: '✓ ' / ''; }
.mtg-deckcard[data-has-art='true'] { overflow: hidden; }
.mtg-deckcard__hero {
  position: relative;
  display: flex;
  flex-direction: column;
  block-size: 6.25rem;
  margin: -11px -13px 0;
  border-radius: 7px 7px 0 0;
  overflow: hidden;
  background: linear-gradient(
    135deg,
    color-mix(in oklab, var(--identity, var(--mtg-accent)) 28%, var(--mtg-surface-sunken)) 0%,
    var(--mtg-surface-sunken) 85%
  );
}
.mtg-deckcard__hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 22%;
  display: block;
}
.mtg-deckcard__hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    color-mix(in oklch, var(--mtg-surface-sunken) 30%, transparent) 0%,
    color-mix(in oklch, var(--mtg-surface-sunken) 52%, transparent) 55%,
    var(--mtg-surface-raised) 100%
  );
}
.mtg-deckcard__hero-top {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mtg-space-2);
  padding: 8px 11px;
}
.mtg-deckcard__hero-top > .mtg-deckcard__colors { margin-inline-start: auto; }
.mtg-deckcard__set-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--mtg-radius-sm);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--mtg-accent);
  background: color-mix(in oklch, var(--mtg-surface-sunken) 76%, transparent);
}
.mtg-deckcard__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--mtg-space-2); }
.mtg-deckcard__name {
  font-family: var(--mtg-font-card); font-size: 16px; font-weight: 700;
  letter-spacing: 0.01em; overflow-wrap: anywhere; line-height: 1.25;
}
.mtg-deckcard__colors {
  display: inline-flex; flex: none; align-items: center; gap: 3px;
  font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted);
}
.mtg-deckcard__kind {
  font-size: 10px; font-weight: 600; border-radius: var(--mtg-radius-pill);
  padding: 1px 7px; background: var(--mtg-surface-inset); color: var(--mtg-ink-muted);
}
.mtg-deckcard[data-kind='saved'] .mtg-deckcard__kind { color: var(--mtg-accent); background: var(--mtg-accent-soft); }
.mtg-deckcard[data-kind='variation'] .mtg-deckcard__kind { color: var(--mtg-positive); }
.mtg-deckcard__meta {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
  gap: 6px 8px; margin-block-start: auto; padding-block-start: var(--mtg-space-2);
  border-block-start: 1px solid var(--mtg-line);
}
.mtg-deckcard__roles { display: flex; flex-wrap: wrap; gap: var(--mtg-space-1); }
.mtg-deckcard__role {
  font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: var(--mtg-radius-pill);
  background: var(--mtg-accent); color: var(--mtg-accent-ink);
}
.mtg-deckcard__role[data-seat='opponent'] { background: var(--mtg-surface-inset); color: var(--mtg-ink); }
.mtg-deckcard__role[data-seat='unavailable'] {
  background: var(--mtg-surface-inset); color: var(--mtg-ink-muted);
  border: 1px solid var(--mtg-line);
}
.mtg-deckcard__actions { display: flex; flex-wrap: wrap; gap: 6px; padding-block-start: var(--mtg-space-1); }
.mtg-deckcard__actions .mtg-btn { min-block-size: 30px; padding: 4px 9px; font-size: 12px; }
.mtg-deckcard__actions a {
  display: inline-flex; align-items: center; justify-content: center;
  margin-inline-start: auto; text-decoration: none;
}
.mtg-deckcard__actions [aria-pressed='true'] { border-color: var(--mtg-accent); background: var(--mtg-accent-soft); color: var(--mtg-accent); }
.mtg-deckcard__actions [aria-pressed='true']::before { content: '✓ ' / ''; }
.mtg-deckcard__actions [aria-pressed='true']:nth-child(2) { border-color: var(--mtg-line-strong); background: var(--mtg-surface-inset); color: var(--mtg-ink); }
@media (pointer: coarse) {
  .mtg-deckcard__actions .mtg-btn { min-block-size: 44px; }
}
/* A precon's plan is one clause its author wrote to fit a tile. A variation's is
   the person's own prompt, which is however long they typed: measured on the
   running lab, Alaric-v1's ran 396 characters and drew a tile twice the height of
   the two beside it in the same grid row, which is what breaks a grid of tiles.
   Clamped rather than truncated in the markup, so the tile keeps the whole
   sentence for a screen reader and for anyone who opens the deck, where the form
   shows it in full. */
.mtg-deckcard__plan {
  font-size: var(--mtg-text-sm); color: var(--mtg-ink-muted);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3;
  line-clamp: 3; overflow: hidden;
}
.mtg-deckcard__payoff { font-size: var(--mtg-text-sm); color: var(--mtg-ink); }
.mtg-deckcard__counts { font-size: 11px; color: var(--mtg-ink-muted); }

.mtg-chips { display: flex; flex-wrap: wrap; gap: var(--mtg-space-2); }
.mtg-chip {
  appearance: none; cursor: pointer; font: inherit; font-size: var(--mtg-text-sm);
  display: inline-flex; align-items: center; min-block-size: 2rem;
  padding: 0 var(--mtg-space-3);
  border: 1px solid var(--mtg-line-strong); border-radius: var(--mtg-radius-pill);
  background: var(--mtg-surface-raised); color: var(--mtg-ink-muted);
  transition: border-color var(--mtg-duration-fast) var(--mtg-ease);
}
.mtg-chip:hover:not(:disabled) { border-color: var(--mtg-accent); }
.mtg-chip:disabled {
  cursor: not-allowed; border-color: var(--mtg-line);
  background: var(--mtg-surface-sunken); color: var(--mtg-ink-faint);
}
.mtg-chip[data-selected='true'] {
  border-color: var(--mtg-accent); background: var(--mtg-accent-soft);
  color: var(--mtg-ink); font-weight: 600;
}
.mtg-precon-picker {
  display: flex; flex: none; flex-direction: column; gap: var(--mtg-space-3);
  padding-block-end: var(--mtg-space-2);
}
.mtg-precon-picker__setup {
  display: flex; flex-direction: column; gap: 10px; padding: 12px 14px;
  background: var(--mtg-surface-rail); border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-md);
}
.mtg-precon-picker__summary {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--mtg-space-2);
  padding-block-start: var(--mtg-space-2); border-block-start: 1px solid var(--mtg-line);
  font-size: 12px; color: var(--mtg-ink-muted);
}
.mtg-precon-picker__matchup { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--mtg-ink); }
.mtg-deck-setup {
  display: flex; flex-wrap: wrap;
  align-items: flex-end; gap: var(--mtg-space-2);
}
.mtg-deck-setup > .mtg-field {
  flex: 0 1 18rem; min-inline-size: min(14rem, 100%); max-inline-size: 100%;
  flex-direction: column; align-items: stretch; gap: var(--mtg-space-1);
}
.mtg-deck-setup .mtg-select { inline-size: 100%; min-inline-size: 0; }
.mtg-deck-setup__actions {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--mtg-space-2);
  min-inline-size: 0;
}
.mtg-precon-picker .mtg-deck-setup > .mtg-field { flex: 1 1 170px; }
.mtg-precon-picker .mtg-field { font-size: 11px; }
.mtg-precon-picker .mtg-select { font-size: 13px; }
.mtg-precon-picker .mtg-deck-setup__actions > .mtg-field { flex-wrap: nowrap; white-space: nowrap; }
.mtg-precon-picker .mtg-deck-setup__actions .mtg-select { max-inline-size: 150px; }
@media (max-width: 40rem) {
  .mtg-deck-setup > .mtg-field { flex-basis: 100%; }
  .mtg-precon-picker .mtg-deck-setup > .mtg-field { flex-basis: 100%; }
  .mtg-deckcard__actions .mtg-btn { flex: 1; min-block-size: 40px; }
  .mtg-deckcard__actions a { margin-inline-start: 0; }
}
/* iOS & iPadOS native Constructed lobby: 1-row Matchup Dock + scannable tavern deck showcase. */
@media (pointer: coarse) {
  [data-mtg-sub='constructed'] .mtg-playsection:not([data-playing='true']) > .mtg-playsection__title {
    position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%);
  }
  .mtg-precon-picker { gap: var(--mtg-space-2); }
  .mtg-precon-picker .mtg-deckcards { padding: 6px 6px var(--mtg-space-4); overflow: visible; }
  .mtg-precon-picker__setup {
    flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 8px 12px; padding: 8px 12px;
    border-radius: var(--mtg-radius-lg);
    box-shadow: var(--mtg-shadow-raised);
  }
  .mtg-precon-picker:not([data-saved-decks]) .mtg-deck-setup > .mtg-field { display: none; }
  .mtg-precon-picker .mtg-deck-setup {
    flex: none; align-items: center; gap: 6px;
  }
  .mtg-precon-picker[data-saved-decks] .mtg-deck-setup { flex: 1 1 100%; align-items: flex-end; }
  .mtg-precon-picker[data-saved-decks] .mtg-deck-setup > .mtg-field {
    flex: 1 1 12rem; min-inline-size: min(12rem, 100%);
  }
  .mtg-precon-picker[data-saved-decks] .mtg-deck-setup > .mtg-field > .mtg-select {
    min-block-size: ${String(TOUCH_TARGET_PX)}px;
  }
  .mtg-precon-picker .mtg-deck-setup__actions {
    flex-wrap: nowrap; align-items: center; gap: 6px;
    max-inline-size: 100%; overflow-x: auto; scrollbar-width: none;
  }
  .mtg-precon-picker .mtg-deck-setup__actions::-webkit-scrollbar { display: none; }
  .mtg-precon-picker .mtg-deck-setup__actions > .mtg-btn[data-variant='primary'] { order: -1; }
  .mtg-precon-picker .mtg-deck-setup__actions > .mtg-field { font-size: 0; gap: 0; }
  .mtg-precon-picker .mtg-deck-setup__actions .mtg-select {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; padding-block: 4px; max-inline-size: 162px; font-size: var(--mtg-text-xs);
  }
  .mtg-precon-picker .mtg-deck-setup__actions .mtg-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; min-inline-size: ${String(TOUCH_TARGET_PX)}px;
    padding: 4px 12px; font-size: var(--mtg-text-xs); white-space: nowrap;
  }
  .mtg-precon-picker__summary {
    order: -1; flex: 1 1 auto; min-inline-size: 0;
    padding-block-start: 0; border-block-start: 0;
    font-size: var(--mtg-text-sm);
  }
  .mtg-precon-picker__matchup { gap: 5px; }
  .mtg-precon-picker__matchup strong { font-family: var(--mtg-font-card); font-size: 15px; }
  .mtg-precon-picker .mtg-deckcard[data-kind='precon'] .mtg-deckcard__kind,
  .mtg-precon-picker .mtg-deckcard__roles,
  .mtg-precon-picker .mtg-deckcard__plan,
  .mtg-precon-picker .mtg-deckcard__payoff,
  .mtg-precon-picker .mtg-deckcard__meta,
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__kind,
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__plan,
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__payoff,
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__meta { display: none; }
  [data-mtg-sub='decks'] .mtg-group:has(> .mtg-decklib__sets) > .mtg-group__title,
  .mtg-decklib__sets .mtg-group__title {
    position: fixed; inset-block-start: 0; inset-inline-start: 0;
    inline-size: 1px; block-size: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
  }
  .mtg-decklib__sets .mtg-deckcards { padding: 5px; }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] {
    justify-content: center; min-block-size: 68px; padding: 14px 16px;
  }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon']::before {
    background: linear-gradient(
      160deg,
      color-mix(in oklab, var(--identity, var(--mtg-surface-inset)) 18%, var(--mtg-surface-raised)) 0%,
      var(--mtg-surface-raised) 58%,
      var(--mtg-surface-sunken) 100%
    );
  }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__head { align-items: center; gap: 8px; }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__name { font-size: 17px; line-height: 1.2; }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__colors { font-size: var(--mtg-text-base); gap: 4px; }
  .mtg-precon-picker .mtg-deckcard {
    justify-content: space-between; gap: 12px; min-block-size: 112px; padding: 14px 16px;
  }
  .mtg-precon-picker .mtg-deckcard[data-has-art='true'] .mtg-deckcard__hero {
    margin: -10px -12px 0;
  }
  .mtg-precon-picker .mtg-deckcard::before {
    background: linear-gradient(
      160deg,
      color-mix(in oklab, var(--identity, var(--mtg-surface-inset)) 18%, var(--mtg-surface-raised)) 0%,
      var(--mtg-surface-raised) 58%,
      var(--mtg-surface-sunken) 100%
    );
  }
  .mtg-precon-picker .mtg-deckcard__head { align-items: center; gap: 8px; }
  .mtg-precon-picker .mtg-deckcard__name { font-size: 17px; line-height: 1.2; }
  .mtg-precon-picker .mtg-deckcard__colors { font-size: var(--mtg-text-base); gap: 4px; }
  .mtg-precon-picker .mtg-deckcard__actions { margin-block-start: auto; padding-block-start: 0; }
  .mtg-precon-picker .mtg-deckcard__actions .mtg-btn { min-block-size: ${String(TOUCH_TARGET_PX)}px; padding: 4px 10px; font-size: var(--mtg-text-xs); }
}
@media (pointer: coarse) and (min-width: 60rem) {
  .mtg-precon-picker .mtg-deckcards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .mtg-precon-picker .mtg-deckcard { min-block-size: 124px; padding: 15px 17px; }
}
@media (pointer: coarse) and (max-height: 30rem) {
  .mtg-shell__main:has(.mtg-precon-picker) { padding-block: 4px var(--mtg-space-4); }
  [data-mtg-mode='customize'][data-mtg-sub='decks'] .mtg-shell__main:has(.mtg-decklib__sets) {
    padding-block: 6px;
  }
  [data-mtg-mode='customize'][data-mtg-sub='decks'] .mtg-shell__main:has(.mtg-decklib__sets) .mtg-page-head {
    align-items: center; gap: 6px 10px; margin-block-end: 6px;
  }
  [data-mtg-mode='customize'][data-mtg-sub='decks'] .mtg-shell__main:has(.mtg-decklib__sets) .mtg-page-title {
    font-size: var(--mtg-text-md); line-height: 1.2;
  }
  [data-mtg-mode='customize'][data-mtg-sub='decks'] .mtg-shell__main:has(.mtg-decklib__sets) .mtg-page-note {
    font-size: var(--mtg-text-xs);
  }
  [data-mtg-mode='customize'][data-mtg-sub='decks'] .mtg-shell__main:has(.mtg-decklib__sets) .mtg-page-head .mtg-btn {
    min-height: 34px; min-block-size: 34px; padding: 3px 10px; font-size: var(--mtg-text-xs);
  }
  [data-mtg-sub='decks'] .mtg-decklib__sets { gap: var(--mtg-space-2); }
  .mtg-decklib__sets .mtg-deckcards { gap: 8px; padding: 4px; }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] {
    min-block-size: 52px; padding: 10px 14px; gap: var(--mtg-space-1);
  }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__name { font-size: 15px; }
  .mtg-decklib__sets .mtg-deckcard[data-kind='precon'] .mtg-deckcard__colors { font-size: var(--mtg-text-sm); }
  .mtg-precon-picker { gap: 4px; }
  .mtg-precon-picker__setup { padding: 4px 10px; gap: 4px 10px; }
  .mtg-precon-picker__matchup strong { font-size: 13px; }
  .mtg-precon-picker .mtg-deck-setup__actions .mtg-select,
  .mtg-precon-picker .mtg-deck-setup__actions .mtg-btn { min-block-size: ${String(TOUCH_TARGET_PX)}px; padding-block: 2px; }
  .mtg-precon-picker .mtg-deckcards {
    display: flex; flex-direction: row; flex-wrap: nowrap; align-items: stretch;
    overflow-x: auto; overflow-y: visible; overscroll-behavior-inline: contain;
    scroll-snap-type: x mandatory; scroll-padding-inline: 6px; scrollbar-width: none;
    gap: 10px; padding: 6px 6px 14px;
  }
  .mtg-precon-picker .mtg-deckcards::-webkit-scrollbar { display: none; }
  .mtg-precon-picker .mtg-deckcard {
    flex: 0 0 264px; min-block-size: 102px; scroll-snap-align: start;
    padding: 12px 13px; gap: 10px;
  }
  .mtg-precon-picker .mtg-deckcard[data-has-art='true'] .mtg-deckcard__hero {
    block-size: 4.5rem;
    margin: -8px -9px 0;
  }
  .mtg-precon-picker .mtg-deckcard__name { font-size: 15px; }
  .mtg-precon-picker .mtg-deckcard__actions { flex-wrap: nowrap; gap: 4px; }
  .mtg-precon-picker .mtg-deckcard__actions .mtg-btn {
    min-block-size: ${String(TOUCH_TARGET_PX)}px; padding: 2px 7px; font-size: 11px; white-space: nowrap;
  }
}
@media (pointer: coarse) and (max-height: 30rem) and (min-width: 48rem) {
  .mtg-decklib__sets .mtg-deckcards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
`;

export const DECK_CARD_CSS = DECK_CARD;
