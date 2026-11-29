// @vitest-environment jsdom
/**
 * The after-draft review: every pick, the pack it was taken from, and the
 * rating each card had.
 *
 * The expected packs are not read from the field the review reads. Each one is
 * re-derived by replaying the draft's pick log up to that pick, which is what
 * the review would have had to do without `DraftPick.offered`, so a loop that
 * stored the wrong pack (the pack after the pick, or the neighbor's) fails here.
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DRAFTMANCER_SIMPLE_BOT_POLICY, runHumanDraft } from '@mtg/draft-export';
import { DraftRoute, encodePickLog } from '../../src/routes/DraftRoute';
import type { DraftRouteParams } from '../../src/routes/DraftRoute';
import { draftReview, reviewInputsOf } from '../../src/routes/draft/review';
import {
  BACK_TO_BUILD_LABEL,
  DRAFT_REVIEW_TITLE,
  REVIEW_PICKS_LABEL,
} from '../../src/routes/draft/DraftReview';

interface ElementLike {
  readonly querySelectorAll: (selector: string) => ArrayLike<ElementLike>;
  readonly getAttribute: (name: string) => string | null;
  readonly textContent: string | null;
}
const el = (value: unknown): ElementLike => value as ElementLike;

afterEach(cleanup);

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);
const SET: readonly Card[] = (
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { cards: unknown[] }
).cards.map((card) => parseCard(card));
const SEED = 'review/one';
const BOT = DRAFTMANCER_SIMPLE_BOT_POLICY;

/** A whole draft taking the last card of each pack, so the taken card is rarely the first. */
function finishedLog(): readonly string[] {
  const picks: string[] = [];
  for (;;) {
    const progress = runHumanDraft(SET, { seed: SEED, picks, botPolicy: BOT });
    if (progress.nextPick === null) return picks;
    const card = progress.nextPick.cards.at(-1);
    if (card === undefined) throw new Error('an owed pick with an empty pack');
    picks.push(card.id);
  }
}

const LOG = finishedLog();

describe('the review model', () => {
  it('holds each pick with exactly the pack a replay offers at that point', () => {
    const done = runHumanDraft(SET, { seed: SEED, picks: LOG, botPolicy: BOT });
    const inputs = reviewInputsOf(done.seats[done.humanSeat]?.picks ?? []);
    if (inputs === null) throw new Error('the draft loop kept no packs');
    expect(inputs).toHaveLength(LOG.length);
    for (const [at, input] of inputs.entries()) {
      const owed = runHumanDraft(SET, { seed: SEED, picks: LOG.slice(0, at), botPolicy: BOT }).nextPick;
      if (owed === null) throw new Error(`no pick owed at ${String(at)}`);
      expect(input.offered.map((card) => card.id)).toEqual(owed.cards.map((card) => card.id));
      expect(input.round).toBe(owed.round);
      expect(input.pickNumber).toBe(owed.pickNumber);
      expect(input.offered[input.takenIndex]?.id).toBe(LOG[at]);
    }
    // Pack sizes count down inside a round and start over with the next.
    const sizes = inputs.map((input) => input.offered.length);
    expect(sizes[0]).toBeGreaterThan(sizes[1] ?? 0);
    expect(sizes.at(-1)).toBe(1);
  });

  it('lists the rest of the pack, rated best first, and counts higher-rated cards passed', () => {
    const [a, b, c, d] = SET;
    if (a === undefined || b === undefined || c === undefined || d === undefined)
      throw new Error('set too small');
    const value = new Map<string, number | null>([
      [a.id, 2],
      [b.id, 4.5],
      [c.id, null],
      [d.id, 3],
    ]);
    const rows = draftReview([{ round: 1, pickNumber: 1, offered: [a, b, c, d], takenIndex: 0 }], {
      ratingOf: (card) => ({ value: value.get(card.id) ?? null, source: 'test source' }),
      rarityOf: () => null,
    });
    const row = rows[0];
    expect(row?.taken.card).toBe(a);
    expect(row?.others.map((other) => other.card)).toEqual([b, d, c]);
    // b and d are above 2; the unrated c is not counted as better.
    expect(row?.passedHigher).toBe(2);
    expect(row?.others[0]?.rating).toEqual({ value: 4.5, source: 'test source' });
  });

  it('keeps two copies of one card apart and names the one taken', () => {
    const [a, b] = SET;
    if (a === undefined || b === undefined) throw new Error('set too small');
    const rows = draftReview([{ round: 1, pickNumber: 1, offered: [a, b, a], takenIndex: 2 }], {
      rarityOf: () => null,
    });
    expect(rows[0]?.taken.index).toBe(2);
    expect(rows[0]?.others.map((other) => other.index)).toEqual([0, 1]);
    expect(rows[0]?.passedHigher).toBe(0);
  });

  it('offers no review for picks built without their pack', () => {
    const [a] = SET;
    if (a === undefined) throw new Error('set too small');
    expect(reviewInputsOf([{ round: 1, pickNumber: 1, card: a }])).toBeNull();
  });
});

function Route(props: { readonly initial: DraftRouteParams }): ReturnType<typeof DraftRoute> {
  const [params, setParams] = useState<DraftRouteParams>(props.initial);
  return h(DraftRoute, {
    set: { status: 'ready', cards: SET },
    params,
    onSetParams: (next) => setParams((current) => ({ ...current, ...next })),
  });
}

describe('the review screen', () => {
  it('opens from the finished draft, lists every pick, and goes back to the build', () => {
    render(h(Route, { initial: { seed: SEED, picks: encodePickLog(LOG), bot: BOT } }));
    expect(screen.getByText(/Draft finished/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: REVIEW_PICKS_LABEL }));

    expect(screen.getByRole('heading', { name: DRAFT_REVIEW_TITLE })).toBeTruthy();
    const list = el(screen.getByRole('region', { name: 'Picks in order' }));
    const rows = list.querySelectorAll('details');
    expect(rows).toHaveLength(LOG.length);
    // The first row names the first pick, the card taken, and its rating source.
    const first = SET.find((card) => card.id === LOG[0]);
    expect(rows[0]?.textContent).toContain('Pack 1 · Pick 1');
    expect(rows[0]?.textContent).toContain(first?.name ?? '?');
    expect(rows[0]?.textContent).toContain('our evaluator');
    // The last card of a pack has nothing beside it.
    expect(rows[rows.length - 1]?.textContent).toContain('The last card in the pack.');
    // Read-only: no pick control anywhere on the screen.
    expect(screen.queryByRole('button', { name: /^Pick / })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: BACK_TO_BUILD_LABEL }));
    expect(screen.getByText(/Draft finished/i)).toBeTruthy();
  });

  it('reopens as a review from a link that says so', () => {
    render(h(Route, { initial: { seed: SEED, picks: encodePickLog(LOG), bot: BOT, view: 'review' } }));
    expect(screen.getByRole('heading', { name: DRAFT_REVIEW_TITLE })).toBeTruthy();
  });
});
