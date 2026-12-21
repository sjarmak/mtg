/**
 * The Cards tab on a phone or portrait tablet, and how it trades dead gutter
 * and giant single-column scroll height for a dense, readable browsing grid.
 *
 * `mtg-dcxg.9`, 2026-08-23, updated for mobile WebKit perf & portrait density:
 *
 *  - **Collapsed filter bank on phones:** 321.6px of chrome above the first card
 *    at 390x844 is avoided by putting the eight identity pills, selects, and
 *    density toggle behind a disclosure control (`data-open`) while keeping
 *    Search visible on the top line.
 *  - **Two-column phone portrait grid (`<= 40rem`) & three-column tablet
 *    portrait grid (`<= 48rem`):** instead of 366x511px giant single-column
 *    faces (134,000px+ scroll height across 250+ cards), phone portrait draws
 *    two faces per row (`~179px` wide at 390px, matching landscape legibility)
 *    and tablet portrait draws three faces per row, using `cqi` units of
 *    `.mtg-gallery` so `--card-w` stays a CSS length for every proportional
 *    frame calculation in `./card.ts`.
 *  - **Chunked paging:** `../routes/CardsRoute.ts` renders an incremental
 *    slice (60 cards) with automatic `IntersectionObserver` expansion and an
 *    explicit "Show more cards" button, keeping initial DOM size bounded even on
 *    12,000+ card multi-set libraries.
 */
import { PHONE_MAX_REM } from './mobile';
import { SCREEN_MAX_REM } from './panel';
import { viewScope } from './tokens';

const CARDS = viewScope('cards', 'gallery');

export const CARDS_MOBILE_CSS = `
/* Above a phone the bank is the bar, laid out by \`./views.ts\` as though this
   file did not exist: \`display: contents\` puts its six controls back in the
   bar's own flex flow, each wrapping on its own the way it always has, and the
   control that would open them is not drawn. Stated outside the query rather
   than inside a mirrored one, so every width that is not a phone is a width
   this file has answered. */
.mtg-cardbar__bank { display: contents; }
.mtg-cardbar__toggle { display: none; }
.mtg-gallery__pager {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
  gap: var(--mtg-space-3);
  margin-block-start: var(--mtg-space-4);
  padding-block: var(--mtg-space-3);
}
.mtg-gallery__more {
  min-block-size: 44px;
  padding-inline: var(--mtg-space-4);
}
@media (max-width: ${String(PHONE_MAX_REM)}rem), (max-height: ${String(SCREEN_MAX_REM)}rem) {
  /* The bank becomes a block of its own under the bar's first line, so opening
     it does not interleave its controls with the search box. */
  .mtg-cardbar__bank {
    display: flex; flex-wrap: wrap; align-items: center;
    gap: var(--mtg-space-2); flex: 1 1 100%; min-inline-size: 0;
  }
  .mtg-cardbar__bank[data-open='false'] { display: none; }
  /* Search and the control that opens the rest share the one line a shut bar
     costs: the search takes what is left, the toggle keeps its own width. */
  ${CARDS} .mtg-cardbar__search { flex: 1 1 auto; min-inline-size: 8rem; }
  .mtg-cardbar__toggle { display: inline-flex; flex: 0 0 auto; }
}
@media (max-width: ${String(PHONE_MAX_REM)}rem) {
  /* Two columns on phone portrait: matches landscape legibility (~179px at
     390px) while cutting vertical scroll height by ~4x. The face's width is a
     length everything inside it is a share of (\`./card.ts\`), so \`cqi\`
     resolves against the gallery's inline size without percentage ambiguities. */
  ${CARDS} .mtg-gallery {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--mtg-space-2);
    container-type: inline-size;
  }
  ${CARDS} .mtg-gallery > .mtg-card,
  ${CARDS} .mtg-gallery .mtg-card[data-size='full'],
  ${CARDS} .mtg-gallery .mtg-card[data-size='compact'] {
    --card-w: calc((100cqi - var(--mtg-space-2)) / 2);
    width: 100%;
  }
}
@media (min-width: 40.0625rem) and (max-width: 48rem) and (orientation: portrait) {
  ${CARDS} .mtg-gallery {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--mtg-space-3);
    container-type: inline-size;
  }
  ${CARDS} .mtg-gallery > .mtg-card,
  ${CARDS} .mtg-gallery .mtg-card[data-size='full'],
  ${CARDS} .mtg-gallery .mtg-card[data-size='compact'] {
    --card-w: calc((100cqi - 2 * var(--mtg-space-3)) / 3);
    width: 100%;
  }
}
`;
