import { createElement, Fragment, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { DECK_CARD_GRID_CLASS, DeckCard, deckColorPips, preconCountsLine } from '../deck/DeckCard';
import { deckGalleryTileHref } from '../cards/DeckGallery';
import { DeckMatchSetup } from './DeckMatchSetup';
import type { PlayableDeck } from './playable-deck';
import type { PositionArt } from './position';

export interface PreconPickerProps {
  /**
   * Every deck that can be seated, whoever made it.
   *
   * `PlayableDeck` rather than `PreconFacts` since `mtg-pxdo`: the playtester asked
   * to pick a deck the workbench built here the same way she picks Sky Islands,
   * and this row is where a deck is picked. What a deck came from rides along as
   * a badge (`origin`) rather than as a type, because nothing on this screen
   * does anything different with one.
   */
  readonly decks: readonly PlayableDeck[];
  readonly yourDeckId: string;
  readonly opponentDeckId: string;
  readonly onChooseYours: (deckId: string) => void;
  readonly onChooseTheirs: (deckId: string) => void;
  readonly onPlay: () => void;
  readonly botChoice?: ReactNode;
  /** Keep a non-default staged set selected when opening its deck page. */
  readonly source?: string;
  /** Drawn above the decks when the caller has something to say about the set. */
  readonly note?: string;
  /** Optional art resolver for centerpiece / signature card hero headers. */
  readonly artFor?: PositionArt;
}

/**
 * The accessible name of the browsing grid, separate from the setup controls.
 */
export const PRECON_LABEL = 'Browse decks';
/** The filter row's own name, and the chip that clears it. */
export const SET_FILTER_LABEL = 'Decks from';
export const ALL_SETS_LABEL = 'All sets';
export const PRECON_PLAY_LABEL = 'Play against bot';

/** Browsing never starts a game or changes a selected deck. */
export function viewPlayableDeckLabel(name: string): string {
  return `Inspect ${name}`;
}

/**
 * One deck, as much as fits on a tile a person decides from.
 *
 * The plan sentence is the whole point of the tile and is drawn first: four
 * lists of card counts are indistinguishable, and four sentences are not.
 *
 * The tile itself is `../deck/DeckCard.ts`, shared with the Decks library. What
 * stays here is the translation from `PreconFacts` to it, because what a precon
 * knows about itself is this route's business and the tile's job is to draw a
 * deck.
 */
/** Resolves centerpiece or signature non-land card art for a playable deck tile. */
export function resolvePlayableDeckArt(deck: PlayableDeck, artFor: PositionArt | undefined): string | null {
  if (artFor === undefined || artFor === null || deck.cards.length === 0) return null;
  if (deck.centerpiece !== null) {
    const targetName = deck.centerpiece.trim().toLocaleLowerCase();
    const centerpieceCard = deck.cards.find((card) => card.name.trim().toLocaleLowerCase() === targetName);
    if (centerpieceCard !== undefined) {
      const art = artFor(centerpieceCard);
      if (art !== null && art.src.length > 0) return art.src;
    }
  }
  const preferred =
    deck.cards.find((card) => card.kind !== 'land' && (card.rarity === 'mythic' || card.rarity === 'rare')) ??
    deck.cards.find((card) => card.kind !== 'land');
  if (preferred !== undefined) {
    const art = artFor(preferred);
    if (art !== null && art.src.length > 0) return art.src;
  }
  for (const card of deck.cards) {
    if (card.kind === 'land') continue;
    const art = artFor(card);
    if (art !== null && art.src.length > 0) return art.src;
  }
  return null;
}

function deckTile(deck: PlayableDeck, props: PreconPickerProps): ReactElement {
  const yours = deck.id === props.yourDeckId;
  const theirs = deck.id === props.opponentDeckId;
  const artSrc = resolvePlayableDeckArt(deck, props.artFor);
  const setLabel = deck.sets.length > 0 ? deck.sets.join(' · ') : undefined;
  return createElement(DeckCard, {
    key: deck.id,
    name: deck.name,
    kind: deck.origin === 'precon' ? 'precon' : 'variation',
    colors: deck.colors,
    plan: deck.plan,
    ...(deck.centerpiece === null ? {} : { centerpiece: deck.centerpiece }),
    counts: preconCountsLine(deck),
    ...(artSrc === null ? {} : { artSrc }),
    ...(setLabel === undefined ? {} : { setLabel }),
    actionLabel: viewPlayableDeckLabel(deck.name),
    selected: yours,
    opponentSelected: theirs,
    actions: createElement(
      Fragment,
      null,
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': yours,
          onClick: () => props.onChooseYours(deck.id),
        },
        yours ? 'Your deck' : 'Use this deck',
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': theirs,
          onClick: () => props.onChooseTheirs(deck.id),
        },
        theirs ? 'Opponent' : 'vs Opponent',
      ),
      createElement(
        'a',
        {
          className: 'mtg-btn',
          'aria-label': viewPlayableDeckLabel(deck.name),
          href: deckGalleryTileHref(
            { kind: deck.origin === 'precon' ? 'precon' : 'variation', id: deck.id },
            props.source,
          ),
        },
        'Inspect',
      ),
    ),
  });
}

/** A small-caps label over a list, the treatment every short list on this app takes. */
export function group(label: string, body: ReactElement): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-group', key: label },
    createElement('h3', { className: 'mtg-group__title' }, label),
    body,
  );
}

/**
 * Every set any offered deck is cut from, in the order the decks introduce them.
 *
 * Derived rather than taken as a prop: the filter's job is to narrow *this row*,
 * so a set with no deck in it would be a chip that empties the screen, and the
 * staged index holds several of those.
 */
function setsOffered(decks: readonly PlayableDeck[]): readonly string[] {
  const seen: string[] = [];
  for (const deck of decks) {
    for (const code of deck.sets) if (!seen.includes(code)) seen.push(code);
  }
  return seen;
}

export function PreconPicker(props: PreconPickerProps): ReactElement {
  // Which set the row is narrowed to, or `null` for all of them. Held here
  // rather than lifted, because nothing outside this row acts on it: the two
  // chosen decks stay chosen while it moves, so filtering cannot lose a matchup
  // somebody has already set up.
  const [onlySet, setOnlySet] = useState<string | null>(null);
  const offered = setsOffered(props.decks);
  const shown = onlySet === null ? props.decks : props.decks.filter((deck) => deck.sets.includes(onlySet));
  const yours = props.decks.find((entry) => entry.id === props.yourDeckId);
  const theirs = props.decks.find((entry) => entry.id === props.opponentDeckId);
  // Every deck in the file is offered as an opponent, the viewer's own included:
  // a mirror is a legitimate and instructive game, and hiding it would make the
  // two rows disagree about which decks exist.
  const ready = yours !== undefined && yours.complete && theirs !== undefined;
  return createElement(
    'div',
    { className: 'mtg-precon-picker' },
    createElement(
      'div',
      { className: 'mtg-precon-picker__setup' },
      createElement(DeckMatchSetup, {
        decks: props.decks,
        yourDeckId: props.yourDeckId,
        opponentDeckId: props.opponentDeckId,
        onChooseYours: props.onChooseYours,
        onChooseTheirs: props.onChooseTheirs,
        children: createElement(
          Fragment,
          null,
          props.botChoice,
          createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'aria-label': 'Swap decks',
              onClick: () => {
                props.onChooseYours(props.opponentDeckId);
                props.onChooseTheirs(props.yourDeckId);
              },
            },
            '⇄ Swap',
          ),
          createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'data-variant': 'primary',
              disabled: !ready,
              onClick: props.onPlay,
            },
            PRECON_PLAY_LABEL,
          ),
        ),
      }),
      yours === undefined || theirs === undefined
        ? null
        : createElement(
            'div',
            {
              className: 'mtg-precon-picker__summary',
              role: 'status',
              'aria-label': 'Selected matchup',
            },
            createElement(
              'span',
              { className: 'mtg-precon-picker__matchup' },
              createElement('strong', null, yours.name),
              deckColorPips(yours.colors),
              createElement('span', null, 'vs'),
              createElement('strong', null, theirs.name),
              deckColorPips(theirs.colors),
            ),
          ),
    ),
    ...(props.note === undefined
      ? []
      : [createElement('p', { className: 'mtg-page-note', key: 'note' }, props.note)]),
    // Only when there is a choice to make. One staged set is the ordinary lab and
    // a filter with a single option is a control that cannot be used.
    ...(offered.length < 2
      ? []
      : [
          group(
            SET_FILTER_LABEL,
            createElement(
              'div',
              { className: 'mtg-chips', role: 'group', 'aria-label': SET_FILTER_LABEL, key: 'sets' },
              createElement(
                'button',
                {
                  key: 'all',
                  type: 'button',
                  className: 'mtg-chip',
                  'aria-pressed': onlySet === null,
                  'data-selected': onlySet === null ? 'true' : undefined,
                  onClick: (): void => {
                    setOnlySet(null);
                  },
                },
                ALL_SETS_LABEL,
              ),
              ...offered.map((code) =>
                createElement(
                  'button',
                  {
                    key: code,
                    type: 'button',
                    className: 'mtg-chip',
                    'aria-pressed': onlySet === code,
                    'data-selected': onlySet === code ? 'true' : undefined,
                    onClick: (): void => {
                      setOnlySet(onlySet === code ? null : code);
                    },
                  },
                  code,
                ),
              ),
            ),
          ),
        ]),
    createElement(
      'div',
      { className: DECK_CARD_GRID_CLASS, role: 'group', 'aria-label': PRECON_LABEL },
      ...shown.map((deck) => deckTile(deck, props)),
    ),
  );
}
