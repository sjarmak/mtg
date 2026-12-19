/**
 * The builders' sample hand and role counts, both drawn in a deck pane's
 * `above` slot (`../routes/deck/SampleHandPanel.ts`, `../routes/deck/RoleCounts.ts`).
 *
 * Each slot takes its face's own width rather than imposing one: a compact
 * face has a width of its own, and a narrower slot let it spill over its
 * neighbor. The hand is a row that scrolls sideways rather than wrapping: seven compact
 * faces wrapped onto three lines on a phone would push the deck itself a page
 * down, and the deck is what the pane is for. A card going to the bottom is
 * dimmed and outlined, so the kept hand reads at a glance.
 */
export const SAMPLE_HAND_CSS = `
.mtg-sample { border-block: 1px solid var(--mtg-line); padding-block: var(--mtg-space-1); font-size: var(--mtg-text-sm); }
.mtg-sample__summary {
  all: unset; cursor: pointer; color: var(--mtg-ink-muted); padding-block: var(--mtg-space-1);
  border-radius: var(--mtg-radius-sm);
}
.mtg-sample__summary::before { content: '\\25B8\\00A0'; }
.mtg-sample__summary[aria-expanded='true'] { color: var(--mtg-ink); }
.mtg-sample__summary[aria-expanded='true']::before { content: '\\25BE\\00A0'; }
.mtg-sample__summary:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 1px; }
@media (pointer: coarse) {
  .mtg-sample__summary { display: inline-flex; align-items: center; box-sizing: border-box; min-block-size: 44px; }
}
.mtg-sample__controls { flex-wrap: wrap; gap: var(--mtg-space-1); }
.mtg-sample__seed .mtg-input { inline-size: 14rem; max-inline-size: 100%; font-family: var(--mtg-font-mono); font-size: var(--mtg-text-xs); }
.mtg-sample__body { display: grid; gap: var(--mtg-space-2); padding-block-start: var(--mtg-space-2); }
.mtg-sample__prompt, .mtg-sample__reading { margin: 0; }
.mtg-sample__reading[data-castable='false'] { color: var(--mtg-negative); }
.mtg-sample__hand {
  display: flex; gap: var(--mtg-space-1); list-style: none; margin: 0; padding: 0;
  overflow-x: auto; overscroll-behavior-x: contain;
}
.mtg-sample__card { flex: 0 0 auto; display: flex; }
.mtg-sample__card > *, .mtg-sample__choose > * { flex: 0 0 auto; }
.mtg-sample__card[data-bottom='true'] { opacity: 0.45; outline: 2px solid var(--mtg-line-strong); outline-offset: 1px; border-radius: var(--mtg-radius-sm); }
.mtg-sample__choose { all: unset; display: flex; cursor: pointer; border-radius: var(--mtg-radius-sm); }
.mtg-sample__choose:focus-visible { outline: 2px solid var(--mtg-accent); outline-offset: 1px; }
.mtg-sample__basic {
  display: grid; place-items: center; inline-size: 9.5rem; min-block-size: 4rem; padding: var(--mtg-space-1);
  font-weight: 600;
  border: 1px solid var(--mtg-line); border-radius: var(--mtg-radius-sm); background: var(--mtg-surface-inset);
}
.mtg-sample__draw { display: flex; align-items: center; gap: var(--mtg-space-2); }
.mtg-roles { display: grid; gap: var(--mtg-space-1); padding-block: var(--mtg-space-1); font-size: var(--mtg-text-sm); }
.mtg-roles__list { display: flex; flex-wrap: wrap; gap: var(--mtg-space-3); list-style: none; margin: 0; padding: 0; }
.mtg-roles__count { display: inline-flex; gap: var(--mtg-space-1); }
.mtg-roles__name { color: var(--mtg-ink-muted); }
.mtg-roles__value { font-variant-numeric: tabular-nums; }
.mtg-roles__note { margin: 0; color: var(--mtg-ink-faint); font-size: var(--mtg-text-xs); }
`;
