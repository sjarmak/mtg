// @vitest-environment jsdom
/**
 * Foil provenance flows from `@mtg/deckbuild`'s `foilSlots(provenance)` through
 * Draft pack rendering (`DraftPack`), duplicate-copy pick disambiguation,
 * `draft-session.ts`, and post-draft deckbuilding (`DraftGame` -> `SealedBuilder`).
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { withoutBasicLands } from '@mtg/deckbuild';
import type { PackCollation } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import { isLand, parseCard } from '@mtg/dsl';
import { runHumanDraft } from '@mtg/draft-export';
import { DraftRoute } from '../../src/routes/DraftRoute';
import type { DraftRouteParams } from '../../src/routes/DraftRoute';
import {
  clearDraftSession,
  DRAFT_SESSION_KEY,
  DRAFT_SESSION_VERSION,
  readDraftSession,
  resumeDraft,
} from '../../src/routes/draft/draft-session';
import { DraftGame } from '../../src/routes/draft/DraftGame';
import { writeStored } from '../../src/routes/deck/local-store';
import { FOIL_CONTROL_LABEL } from '../../src/routes/play/foil-preference';

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearDraftSession();
});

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
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { readonly cards: readonly unknown[] }
).cards.map((card) => parseCard(card));

const SPELLS = SET.filter((card) => !isLand(card));

interface ElementLike {
  readonly textContent: string | null;
  readonly getAttribute: (name: string) => string | null;
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly querySelectorAll: (selector: string) => ArrayLike<ElementLike>;
}

function el(value: unknown): ElementLike {
  return value as ElementLike;
}

/**
 * A 3-card pack where slot 0 and 1 come from a 2-card common sheet and slot 2
 * comes from a 1-card foil sheet of the first common — guaranteeing a duplicate
 * card inside every pack (one ordinary, one foil).
 */
function duplicateFoilCollation(): { readonly collation: PackCollation; readonly foilCard: Card } {
  const foilCard = SPELLS[0]!;
  const otherCard = SPELLS[1]!;
  return {
    foilCard,
    collation: {
      sheets: [
        { name: 'common', weights: { [foilCard.id]: 1, [otherCard.id]: 1 }, foil: false },
        { name: 'foil', weights: { [foilCard.id]: 1 }, foil: true },
      ],
      boosters: [{ contents: { common: 2, foil: 1 }, weight: 1 }],
    },
  };
}

function DraftTab(props: {
  readonly collation?: PackCollation;
  readonly initial: DraftRouteParams;
}): ReturnType<typeof h> {
  const [params, setParams] = useState<DraftRouteParams>(props.initial);
  const stagedCollation =
    props.collation === undefined
      ? undefined
      : (() => {
          const [dealt, basicLands] = withoutBasicLands(SET, props.collation);
          return { kind: 'ready' as const, collation: dealt, basicLands };
        })();
  return h(DraftRoute, {
    set: { status: 'ready', cards: SET },
    params,
    onSetParams: (next: Readonly<Record<string, string>>): void => {
      setParams((current) => ({ ...current, ...next }));
    },
    ...(stagedCollation === undefined ? {} : { collation: stagedCollation }),
  });
}

describe('draft foil sheen threading', () => {
  it('renders data-foil="true" on the foil copy in an active pack and disambiguates duplicate copies on pick', () => {
    const { collation, foilCard } = duplicateFoilCollation();
    const seed = 'draft-foil/duplicate-pack';
    const { container } = render(h(DraftTab, { collation, initial: { seed, picks: '' } }));
    const root = el(container);

    const pack = el(screen.getByRole('group', { name: /Draft pack 1, pick 1/ }));
    const foilFaces = Array.from(pack.querySelectorAll('.mtg-card[data-foil="true"]'));
    const nonFoilFaces = Array.from(pack.querySelectorAll('.mtg-card[data-foil="false"]'));
    expect(foilFaces).toHaveLength(1);
    expect(nonFoilFaces).toHaveLength(2);
    expect(pack.querySelectorAll('.mtg-card__sheen')).toHaveLength(1);

    // Both the foil copy and one ordinary copy share the same card name.
    const matchingButtons = Array.from(pack.querySelectorAll('button.mtg-card')).filter((btn) =>
      (btn.getAttribute('aria-label') ?? '').startsWith(foilCard.name),
    );
    expect(matchingButtons).toHaveLength(2);
    const foilButton = matchingButtons.find((btn) => btn.getAttribute('data-foil') === 'true');
    expect(foilButton).toBeDefined();

    // Selecting and picking the foil copy records its exact index & foil flag in draft-session.
    fireEvent.click(foilButton as unknown as Element);
    fireEvent.click(screen.getByRole('button', { name: `Pick ${foilCard.name}` }));

    const stored = readDraftSession();
    expect(stored).not.toBeNull();
    expect(stored?.picks).toEqual([foilCard.id]);
    expect(stored?.pickFoils).toEqual([true]);
    expect(stored?.pickIndices).toHaveLength(1);

    // Pool strip under the pack marks the drafted foil copy with data-foil="true".
    const pool = el(screen.getByRole('group', { name: 'Pool' }));
    expect(pool.querySelectorAll('.mtg-strips__card[data-foil="true"]')).toHaveLength(1);

    // Resuming the stored session preserves the foil flag on the picked copy.
    const resumed = resumeDraft(stored!, SET, collation);
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.pickFoils).toEqual([true]);
      expect(resumed.pickIndices).toEqual(stored?.pickIndices);
    }

    // Complete the remaining picks (3 packs × 3 cards => 8 remaining picks) and enter DraftGame.
    for (let step = 0; step < 8; step += 1) {
      const nextPack = el(screen.getByRole('group', { name: /^Draft pack / }));
      const firstCard = nextPack.querySelector('button.mtg-card');
      expect(firstCard).not.toBeNull();
      fireEvent.click(firstCard as unknown as Element);
      fireEvent.click(screen.getByRole('button', { name: /^Pick / }));
    }

    // DraftGame hands SealedBuilder the real foil positions and renders the Foil sheen toggle.
    expect(screen.getByRole('button', { name: FOIL_CONTROL_LABEL })).toBeTruthy();
    expect(root.querySelectorAll('[data-foil="true"]').length).toBeGreaterThanOrEqual(1);
  });

  it('threads foil indices into DraftGame / SealedBuilder and toggles sheen off cleanly', () => {
    const { collation } = duplicateFoilCollation();
    const seed = 'draft-foil/builder-handoff';
    // Pick the foil copy (index 2 in dealt pack) in all 3 rounds.
    const picks: string[] = [];
    const pickIndices: number[] = [];
    for (;;) {
      const progress = runHumanDraft(SET, { seed, collation, picks, pickIndices });
      if (progress.nextPick === null) break;
      const foilAt = progress.nextPick.foils?.findIndex(Boolean) ?? -1;
      const chosenAt = foilAt >= 0 ? foilAt : 0;
      const card = progress.nextPick.cards[chosenAt]!;
      picks.push(card.id);
      pickIndices.push(chosenAt);
    }

    const finished = runHumanDraft(SET, { seed, collation, picks, pickIndices });
    const { container } = render(h(DraftGame, { draft: finished, set: SET }));
    const root = el(container);

    const toggle = screen.getByRole('button', { name: FOIL_CONTROL_LABEL });
    expect(toggle).toBeTruthy();
    expect(root.querySelectorAll('[data-foil="true"]').length).toBeGreaterThan(0);

    fireEvent.click(toggle);
    expect(root.querySelectorAll('[data-foil]')).toHaveLength(0);
  });

  it('remains backward-compatible with legacy draft sessions that lack pickIndices/pickFoils', () => {
    const seed = 'draft-foil/legacy-session';
    const opened = runHumanDraft(SET, { seed }).nextPick?.cards.map((c) => c.id) ?? [];
    writeStored(
      DRAFT_SESSION_KEY,
      JSON.stringify({
        version: DRAFT_SESSION_VERSION,
        seed,
        picks: [opened[0]],
        packIds: opened,
        botPolicy: 'native-deck-conditioned/v1',
      }),
    );

    const session = readDraftSession();
    expect(session).not.toBeNull();
    expect(session?.pickIndices).toBeUndefined();
    expect(session?.pickFoils).toBeUndefined();

    const resumed = resumeDraft(session!, SET);
    expect(resumed.ok).toBe(true);
  });

  it('omits data-foil and Foil sheen toggle when drafting uncollated packs without foil provenance', () => {
    const seed = 'draft-foil/uncollated';
    const { container } = render(h(DraftTab, { initial: { seed, picks: '' } }));
    const root = el(container);
    expect(root.querySelectorAll('[data-foil]')).toHaveLength(0);

    const picks: string[] = [];
    for (;;) {
      const progress = runHumanDraft(SET, { seed, picks });
      if (progress.nextPick === null) break;
      picks.push(progress.nextPick.cards[0]!.id);
    }
    const finished = runHumanDraft(SET, { seed, picks });
    cleanup();

    const game = render(h(DraftGame, { draft: finished, set: SET }));
    expect(el(game.container).querySelectorAll('[data-foil]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: FOIL_CONTROL_LABEL })).toBeNull();
  });
});
