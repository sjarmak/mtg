/** A finished draft pool through the existing manual builder and Play table. */
import { createElement, Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { COLORS } from '@mtg/dsl';
import type { Card, Color } from '@mtg/dsl';
import type { PackCollation } from '@mtg/deckbuild';
import { buildDeck, buildFromSpells, spellCount } from '@mtg/deckbuild';
import type { DraftPick, HumanDraftProgress, SupremeDraftProgress } from '@mtg/draft-export';
import { draftedPool, runSupremeDraftBot } from '@mtg/draft-export';
import { gameplayReport } from '../../net/gameplay';
import { LiveGame } from '../play/LiveGame';
import { PLAY_DRAFTED_DECK_LABEL, SealedBuilder } from '../play/SealedBuilder';
import type { DeckSetRef } from '../deck/library';
import { dealDraftGame } from '../play/deal';
import { BotChoice, useOpponent } from '../play/opponent';
import type { PositionArt } from '../play/position';
import {
  adjustBasics,
  applySealedSwap,
  clearSelection,
  deckFor,
  resuggest,
  resuggestBasics,
  sealedTally,
  suggestSelection,
  toggle,
} from '../play/sealed';
import type { SealedBuild, SealedSwap } from '../play/sealed';
import { useEditHistory } from '../deck/edit-history';
import { readStored, writeStored } from '../deck/local-store';
import type { PlayConfig } from '../play/use-session';
import { dslPresentation, useGeneratedRatingOf } from './DraftPack';
import { DraftReview, REVIEW_PICKS_LABEL } from './DraftReview';
import { draftReview, reviewInputsOf } from './review';
import { mainDeckPositions } from './pick-split';

export interface DraftGameProps {
  readonly draft: HumanDraftProgress;
  /**
   * The set the pod drafted, which is what backs both decks' mana bases.
   *
   * `HumanDraftProgress` carries seats, picks and a seed and no set, so it has
   * to arrive beside the draft. `mtg-aqxi.9`: a drafted pool is 45 cards and a
   * mana base built by hunting a printed Swamp inside 45 cards mints one
   * instead, under an id the set's art manifest has never heard of.
   */
  readonly set: readonly Card[];
  readonly artFor?: PositionArt;
  /**
   * The set the pod drafted, named, so a kept deck shelves under it.
   *
   * The same fact as `set` above said in the words the deck library keeps —
   * a name and where the set came from — and absent where the page cannot
   * name one (`../deck/library.ts`).
   */
  readonly setRef?: DeckSetRef;
  /**
   * Whether the review (`./DraftReview.ts`) is drawn instead of the builder,
   * and how to move between the two. Held by the route in the link rather than
   * here, so a review can be linked; the builder's state lives in this
   * component and survives the trip because the route keeps it mounted.
   */
  readonly reviewing?: boolean;
  readonly onReview?: (open: boolean) => void;
  /** Optional override for the builder's summary line (e.g., Chaos Draft pack lineup). */
  readonly contextNote?: string;
}

/** Where a kernel draft's deck and sideboard split is kept (`./pick-split.ts`). */
export function kernelSplitKey(seed: string): string {
  return `kernel:${seed}`;
}

export function draftBuildStorageKey(seed: string): string {
  return `mtg.draft.build:${kernelSplitKey(seed)}`;
}

const StoredDraftBasicsSchema = z
  .object({
    W: z.number().int().min(0),
    U: z.number().int().min(0),
    B: z.number().int().min(0),
    R: z.number().int().min(0),
    G: z.number().int().min(0),
  })
  .partial()
  .strict();

const StoredDraftBuildSchema = z.object({
  version: z.literal(1),
  poolIds: z.array(z.string()),
  chosen: z.array(z.number().int().min(0)),
  basics: StoredDraftBasicsSchema.nullable(),
});

function hasMatchingPoolIds(pool: readonly Card[], storedIds: readonly string[]): boolean {
  return pool.length === storedIds.length && pool.every((card, index) => card.id === storedIds[index]);
}

function readStoredDraftBuild(seed: string, pool: readonly Card[], set: readonly Card[]): SealedBuild | null {
  const raw = readStored(draftBuildStorageKey(seed));
  if (raw === null) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = StoredDraftBuildSchema.safeParse(parsedJson);
  if (!parsed.success || !hasMatchingPoolIds(pool, parsed.data.poolIds)) return null;
  const seen = new Set<number>();
  const chosen: number[] = [];
  for (const index of parsed.data.chosen) {
    if (index < 0 || index >= pool.length || seen.has(index)) return null;
    seen.add(index);
    chosen.push(index);
  }
  const basics =
    parsed.data.basics === null
      ? null
      : (Object.fromEntries(COLORS.map((color) => [color, parsed.data.basics![color] ?? 0])) as Record<
          Color,
          number
        >);
  return { pool, chosen, basics, set, foils: null };
}

function persistDraftBuild(seed: string, build: SealedBuild): void {
  writeStored(
    draftBuildStorageKey(seed),
    JSON.stringify({
      version: 1,
      poolIds: build.pool.map((card) => card.id),
      chosen: build.chosen,
      basics: build.basics,
    }),
  );
}

function buildDraftGameUtilities(onRematch: () => void, onReturnToBuilder: () => void): ReactElement {
  return createElement(
    Fragment,
    null,
    createElement('button', { type: 'button', className: 'mtg-btn', onClick: onRematch }, 'Rematch'),
    createElement(
      'button',
      { type: 'button', className: 'mtg-btn', onClick: onReturnToBuilder },
      'Back to draft deckbuilding',
    ),
  );
}

function seatPool(draft: HumanDraftProgress, seat: number): readonly Card[] {
  const found = draft.seats[seat];
  if (found === undefined) throw new Error(`the draft has no seat ${String(seat)}`);
  return draftedPool(found);
}

/**
 * A bot always registers a legal list when its pool holds 23 cards.
 * `buildDeck` supplies its judgment; if that judgment chose a shallow pair,
 * the remaining drafted cards fill only the empty spell slots before the
 * ordinary manual builder validates and supplies basics.
 */
export function legalBotDraftDeck(
  pool: readonly Card[],
  set: readonly Card[] | null = null,
): readonly Card[] {
  const suggested = buildDeck(pool, { set });
  if (suggested.complete) return suggested.deck;
  const spells = [...suggested.spells];
  const used = new Set<number>();
  for (const spell of spells) {
    const index = pool.findIndex((card, at) => !used.has(at) && card.id === spell.id);
    if (index >= 0) used.add(index);
  }
  for (const [index, card] of pool.entries()) {
    if (spells.length >= spellCount(suggested.config)) break;
    if (card.kind !== 'land' && !used.has(index)) spells.push(card);
  }
  return buildFromSpells(spells, pool, { set }).deck;
}

function initialBuild(draft: HumanDraftProgress, set: readonly Card[]): SealedBuild {
  const pool = seatPool(draft, draft.humanSeat);
  const restored = readStoredDraftBuild(draft.seed, pool, set);
  if (restored !== null) return restored;
  // A drafted pool is a seat's picks rather than a pack of dealt slots: the
  // draft loop hands back cards and keeps no record of which sheet each pick
  // came off. So this build declines the question the way a remote room's does.
  //
  // The deck it opens with is the one drafted (issue 343): every pick the
  // draft screen kept in the main deck. The suggestion is the floor only for a
  // draft with no split on record, and stays one press away as `Suggest a
  // build` for everybody else.
  const split = mainDeckPositions(
    kernelSplitKey(draft.seed),
    pool.map((card) => card.id),
  );
  return { pool, chosen: split ?? suggestSelection(pool, set), basics: null, set, foils: null };
}

export function DraftGame(props: DraftGameProps): ReactElement {
  const opponent = useOpponent();
  const history = useEditHistory<SealedBuild>(() => initialBuild(props.draft, props.set), sealedTally);
  const { value: build, edit: setBuild } = history;
  const [playing, setPlaying] = useState<PlayConfig | null>(null);
  const gameCountRef = useRef(0);
  const opponentDeckRef = useRef<{ readonly key: string; readonly deck: readonly Card[] } | null>(null);
  const deck = useMemo(() => deckFor(build), [build]);
  useEffect(() => {
    persistDraftBuild(props.draft.seed, build);
  }, [props.draft.seed, build.chosen, build.basics, build]);

  const onToggle = useCallback(
    (index: number): void => setBuild((current) => toggle(current, index)),
    [setBuild],
  );
  const onSuggest = useCallback(
    (): void => setBuild((current) => resuggestBasics(resuggest(current))),
    [setBuild],
  );
  const onClear = useCallback((): void => setBuild(clearSelection), [setBuild]);
  const onAdjustBasics = useCallback(
    (color: Color, delta: number): void => setBuild((current) => adjustBasics(current, color, delta)),
    [setBuild],
  );
  const onSuggestBasics = useCallback((): void => setBuild(resuggestBasics), [setBuild]);
  const ratingOf = useGeneratedRatingOf(props.set);
  const hasReview = useMemo(
    () => (props.draft.seats[props.draft.humanSeat]?.picks ?? []).some((pick) => pick.offered !== undefined),
    [props.draft],
  );
  const reviewRows = useMemo(() => {
    if (props.reviewing !== true) return null;
    const inputs = reviewInputsOf(props.draft.seats[props.draft.humanSeat]?.picks ?? []);
    return inputs === null
      ? null
      : draftReview(inputs, {
          ...(ratingOf === undefined ? {} : { ratingOf }),
          rarityOf: (card) => card.rarity,
        });
  }, [props.reviewing, props.draft, ratingOf]);
  const onPlay = useCallback((): void => {
    const cacheKey = props.draft.seed;
    let botDeck: readonly Card[];
    if (opponentDeckRef.current !== null && opponentDeckRef.current.key === cacheKey) {
      botDeck = opponentDeckRef.current.deck;
    } else {
      const opponentSeat = props.draft.seats.find((seat) => seat.seat !== props.draft.humanSeat);
      if (opponentSeat === undefined) throw new Error('the draft has no bot seat');
      botDeck = legalBotDraftDeck(draftedPool(opponentSeat), props.set);
      opponentDeckRef.current = { key: cacheKey, deck: botDeck };
    }
    gameCountRef.current += 1;
    const round = gameCountRef.current;
    const seed =
      round === 1
        ? `${props.draft.seed}/game`
        : `${props.draft.seed}/game-${String(round)}-${Date.now().toString(36)}`;
    setPlaying(dealDraftGame(deck.deck, botDeck, { seed, opponent: opponent.kind }).config);
  }, [deck.deck, props.draft, props.set, opponent.kind]);

  if (playing !== null) {
    const controls = buildDraftGameUtilities(onPlay, (): void => setPlaying(null));
    return createElement(
      'div',
      { className: 'mtg-play-route' },
      createElement(LiveGame, {
        config: playing,
        report: gameplayReport('draft'),
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
        toolbar: controls,
        gameUtilities: controls,
      }),
    );
  }

  const onReview = props.onReview;
  if (props.reviewing === true && reviewRows !== null && onReview !== undefined) {
    return createElement(DraftReview<Card>, {
      rows: reviewRows,
      presentation: dslPresentation(props.artFor, ratingOf),
      onClose: (): void => onReview(false),
    });
  }

  return createElement(SealedBuilder, {
    botChoice: createElement(BotChoice, { engine: 'kernel', opponent }),
    // The head bar the screen frame draws, rather than a bar of its own above
    // it: since `mtg-sk1c` the builder is a `.mtg-screen`, and a screen nested
    // inside a plain wrapper is handed no height to fill.
    // Spoken, not drawn (`mtg-i195`). The shell's tab bar above this already
    // reads Draft and the pane heads say what the two halves are, so the word
    // cost the workspace a row to repeat what three other things on the screen
    // say. The heading stays in the document because a screen without one is a
    // screen a reader cannot name.
    head: createElement('h1', { className: 'mtg-page-title mtg-sr-only' }, 'Draft'),
    build,
    deck,
    history: history.controls,
    onToggle,
    onAdd: (indexes): void => setBuild((current) => indexes.reduce(toggle, current)),
    onSuggest,
    onClear,
    onAdjustBasics,
    onSuggestBasics,
    onApplySwap: (swap: SealedSwap): void => setBuild((current) => applySealedSwap(current, swap)),
    onPlay,
    seed: props.draft.seed,
    poolLabel: 'Drafted pool',
    playLabel: PLAY_DRAFTED_DECK_LABEL,
    source: 'draft',
    // A draft whose picks kept their packs can be read back. Older picks built
    // without one (`DraftPick.offered`) simply offer no review.
    ...(!hasReview || onReview === undefined
      ? {}
      : {
          // The builder's host-chrome box rather than its toolbar, which is the
          // builder's own: the review is the draft's business, not the build's.
          banner: createElement(
            'p',
            { className: 'mtg-review__entry' },
            createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: (): void => onReview(true) },
              REVIEW_PICKS_LABEL,
            ),
          ),
        }),
    ...(props.setRef === undefined ? {} : { setRef: props.setRef }),
    contextNote:
      props.contextNote ??
      `Draft finished · ${String(props.draft.picks.length)} picks · Opponent: bot-drafted deck.`,
    ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
  });
}

export interface SupremeDraftGameProps {
  readonly supreme: SupremeDraftProgress;
  readonly set: readonly Card[];
  readonly collation?: PackCollation;
  readonly artFor?: PositionArt;
  readonly setRef?: DeckSetRef;
  readonly reviewing?: boolean;
  readonly onReview?: (open: boolean) => void;
}

function initialSupremeBuild(supreme: SupremeDraftProgress, set: readonly Card[]): SealedBuild {
  const pool = supreme.pool;
  const restored = readStoredDraftBuild(supreme.seed, pool, set);
  if (restored !== null) return restored;
  const split = mainDeckPositions(
    kernelSplitKey(supreme.seed),
    pool.map((card) => card.id),
  );
  return { pool, chosen: split ?? suggestSelection(pool, set), basics: null, set, foils: null };
}

/** Finished 18×2 Supreme Draft pool through the manual builder and Play table vs Strong Bot. */
export function SupremeDraftGame(props: SupremeDraftGameProps): ReactElement {
  const opponent = useOpponent();
  const history = useEditHistory<SealedBuild>(
    () => initialSupremeBuild(props.supreme, props.set),
    sealedTally,
  );
  const { value: build, edit: setBuild } = history;
  const [playing, setPlaying] = useState<PlayConfig | null>(null);
  const gameCountRef = useRef(0);
  const opponentDeckRef = useRef<{ readonly key: string; readonly deck: readonly Card[] } | null>(null);
  const deck = useMemo(() => deckFor(build), [build]);
  useEffect(() => {
    persistDraftBuild(props.supreme.seed, build);
  }, [props.supreme.seed, build.chosen, build.basics, build]);

  const onToggle = useCallback(
    (index: number): void => setBuild((current) => toggle(current, index)),
    [setBuild],
  );
  const onSuggest = useCallback(
    (): void => setBuild((current) => resuggestBasics(resuggest(current))),
    [setBuild],
  );
  const onClear = useCallback((): void => setBuild(clearSelection), [setBuild]);
  const onAdjustBasics = useCallback(
    (color: Color, delta: number): void => setBuild((current) => adjustBasics(current, color, delta)),
    [setBuild],
  );
  const onSuggestBasics = useCallback((): void => setBuild(resuggestBasics), [setBuild]);
  const ratingOf = useGeneratedRatingOf(props.set);
  const hasReview = useMemo(
    () => (props.supreme.picked as readonly DraftPick[]).some((pick) => pick.offered !== undefined),
    [props.supreme.picked],
  );
  const reviewRows = useMemo(() => {
    if (props.reviewing !== true) return null;
    const inputs = reviewInputsOf(props.supreme.picked as readonly DraftPick[]);
    return inputs === null
      ? null
      : draftReview(inputs, {
          ...(ratingOf === undefined ? {} : { ratingOf }),
          rarityOf: (card) => card.rarity,
        });
  }, [props.reviewing, props.supreme.picked, ratingOf]);
  const onPlay = useCallback((): void => {
    const cacheKey = `${props.supreme.seed}/${String(props.supreme.totalPacks)}/${String(props.supreme.picksPerPack)}`;
    let botDeck: readonly Card[];
    if (opponentDeckRef.current !== null && opponentDeckRef.current.key === cacheKey) {
      botDeck = opponentDeckRef.current.deck;
    } else {
      const botPool = runSupremeDraftBot(props.set, {
        seed: `${props.supreme.seed}/opponent`,
        packs: props.supreme.totalPacks,
        picksPerPack: props.supreme.picksPerPack,
        ...(props.collation === undefined ? {} : { collation: props.collation }),
      });
      botDeck = legalBotDraftDeck(botPool, props.set);
      opponentDeckRef.current = { key: cacheKey, deck: botDeck };
    }
    gameCountRef.current += 1;
    const round = gameCountRef.current;
    const seed =
      round === 1
        ? `${props.supreme.seed}/game`
        : `${props.supreme.seed}/game-${String(round)}-${Date.now().toString(36)}`;
    setPlaying(dealDraftGame(deck.deck, botDeck, { seed, opponent: opponent.kind }).config);
  }, [
    deck.deck,
    props.set,
    props.supreme.seed,
    props.supreme.totalPacks,
    props.supreme.picksPerPack,
    props.collation,
    opponent.kind,
  ]);

  if (playing !== null) {
    const controls = buildDraftGameUtilities(onPlay, (): void => setPlaying(null));
    return createElement(
      'div',
      { className: 'mtg-play-route' },
      createElement(LiveGame, {
        config: playing,
        report: gameplayReport('draft'),
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
        toolbar: controls,
        gameUtilities: controls,
      }),
    );
  }

  const onReview = props.onReview;
  if (props.reviewing === true && reviewRows !== null && onReview !== undefined) {
    return createElement(DraftReview<Card>, {
      rows: reviewRows,
      presentation: dslPresentation(props.artFor, ratingOf),
      onClose: (): void => onReview(false),
    });
  }

  return createElement(SealedBuilder, {
    botChoice: createElement(BotChoice, { engine: 'kernel', opponent }),
    head: createElement('h1', { className: 'mtg-page-title mtg-sr-only' }, 'Supreme Draft'),
    build,
    deck,
    history: history.controls,
    onToggle,
    onAdd: (indexes): void => setBuild((current) => indexes.reduce(toggle, current)),
    onSuggest,
    onClear,
    onAdjustBasics,
    onSuggestBasics,
    onApplySwap: (swap: SealedSwap): void => setBuild((current) => applySealedSwap(current, swap)),
    onPlay,
    seed: props.supreme.seed,
    poolLabel: 'Drafted pool',
    playLabel: PLAY_DRAFTED_DECK_LABEL,
    source: 'draft',
    ...(!hasReview || onReview === undefined
      ? {}
      : {
          banner: createElement(
            'p',
            { className: 'mtg-review__entry' },
            createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: (): void => onReview(true) },
              REVIEW_PICKS_LABEL,
            ),
          ),
        }),
    ...(props.setRef === undefined ? {} : { setRef: props.setRef }),
    contextNote: `Supreme Draft finished · ${String(props.supreme.picks.length)} picks (${String(props.supreme.totalPacks)}×${String(props.supreme.picksPerPack)}) · Opponent: bot-drafted Supreme deck.`,
    ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
  });
}
