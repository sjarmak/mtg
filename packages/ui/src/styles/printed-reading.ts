import { CARD_TRIM_MM } from '@mtg/card-geometry';
import { cssNumber } from '@mtg/render-spec';
import { PACK_FIT_QUERY, SCREEN_MAX_REM } from './panel';

/** Full printed cards get a reading-sized face; compact and game cards stay unchanged. */
const CONTEXT =
  ':is(.mtg-gallery, .mtg-builder-screen .mtg-deck__pane-scroll, .mtg-draft .mtg-work__scroll > .mtg-thumbs:has([data-presentation="printed-card"][data-size="full"]))';
const NESTED_FACE = `${CONTEXT} .mtg-card[data-presentation='printed-card'][data-size='full']`;
const FIT = [1, 1, 1, 0.96, 0.9, 0.84, 0.78, 0.74, 0.74, 0.74] as const;

export const PRINTED_READING_CSS = `
@media (min-width: 40.001rem) {
  .mtg-gallery .mtg-card[data-presentation='printed-card'][data-size='full'] {
    --card-w: 18rem;
  }
}
@media (min-width: 40.001rem) and (height > ${String(SCREEN_MAX_REM)}rem) {
  .mtg-draft .mtg-work__scroll > .mtg-thumbs:has([data-presentation='printed-card']) {
    --thumb-w: 17.5rem;
    --thumb-max: 17.5rem;
  }
}
/* Growing the pool must not cut through the first row of printed cards.
   Reserve one complete face, not the old 214px square thumbnail floor. The
   pool keeps its own scrollport when the remaining height is short. Use the
   largest desktop face so crossing the dense-grid threshold cannot trim it. */
@media ${PACK_FIT_QUERY} {
  .mtg-draft .mtg-work__main:has(> .mtg-draft__pool) > .mtg-work__scroll:has(> .mtg-thumbs [data-presentation='printed-card']) {
    flex-basis: var(--split-a, 60%);
    min-block-size: calc(17.5rem * ${cssNumber(CARD_TRIM_MM.height / CARD_TRIM_MM.width)} + 2 * var(--mtg-space-2) + 2px);
  }
  .mtg-draft .mtg-work__main:has(> .mtg-work__scroll [data-presentation='printed-card']) > .mtg-draft__pool,
  .mtg-draft .mtg-work__main:has(> .mtg-work__scroll [data-presentation='printed-card']) > .mtg-draft__pool > .mtg-draft__poolbox {
    min-block-size: 0;
  }
}
/* The builder's pool keeps no printed override at all (\`mtg-84703\`).
 *
 * It had two, both 18rem, and they were the reason a drafted pool drew its cards
 * 23% larger than the deck being built out of them: the deck pane's faces are
 * strips at \`@mtg/card-geometry\`'s \`FULL_FACE_WIDTH_REM\` -- 15.25rem, the width
 * the rules text is measured readable at -- and the pool's columns were 18rem
 * against them, side by side in one window. the playtester read the pair and said
 * which one was right: "the cards in the drafted pool should be the same size as
 * the ones in the deck (deck size of cards looks correct here, drafted pool
 * cards are too large)".
 *
 * So the pool falls back to \`./views.ts\`'s 15.25rem, which is that same
 * constant, and the two panes draw one card size. What it costs is the container
 * ladder below: a 15.25rem face has about a 14.4rem content box and stops short
 * of the 16rem rung, so its rules text is sized by \`--rules-type\` instead of by
 * \`cqi\`. That is not a new state to check -- it is exactly the path the deck
 * pane's faces have always taken, measured at 9.62px with no overflow across
 * this cube's positions in test/deck/builder-density.browser.test.ts, which is
 * the drawing she was calling correct. */
/* The commit is drawn once there is something to commit. Idle, it is a gray
   "Pick a card" pinned under an empty viewer, which reads as a control that is
   waiting on you. On a phone it stays, so that a tap does not move the controls
   beside it (routes/draft/DraftPack.ts), and a phone held sideways is wide but
   not tall, so the rule asks for both; it is a rule rather than a change to
   what is rendered, and every test that finds the idle button still does. */
@media (min-width: 40.001rem) and (min-height: 40.001rem) {
  .mtg-draft .mtg-rail > .mtg-rail__foot:has(> button:disabled) {
    display: none;
  }
}
/* Container units scale type with the actual face, including full-width phones.
 * Smaller draft tiles retain their compact ladder and enlarged reading panel. */
@container (min-width: 16rem) {
  ${NESTED_FACE} > .mtg-card__bar {
    min-height: 0;
    padding: 2px 6px;
  }
  ${FIT.map((scale, step) => `${NESTED_FACE} .mtg-card__text[data-fit='${String(step)}'] { font-size: calc(5.65cqi * ${String(scale)}); }`).join('\n')}
  ${NESTED_FACE} .mtg-card__text {
    --face-space-1: var(--printed-paragraph-space, 0.1em);
    --face-space-2: var(--printed-text-inset, 0.25em);
    line-height: var(--printed-leading, 1.1);
  }
  ${NESTED_FACE}[data-loyalty-frame='true'] .mtg-card__text {
    --face-space-1: var(--printed-paragraph-space, 0.08em);
    --face-space-2: var(--printed-text-inset, 0.12em);
    margin-block-end: 0;
  }
  ${NESTED_FACE}[data-loyalty-frame='true'] .mtg-card__line[data-loyalty] {
    column-gap: 1.5%;
    line-height: var(--printed-leading, 1.1);
  }
  ${NESTED_FACE} .mtg-card__stats:has(.mtg-card__shield) {
    inset-block-end: calc(var(--pad) - var(--frame-band) + 6px);
  }
}
`;
