import { createElement as h, Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { PrintedConstructedDeck } from '@mtg/printed-card';
import { DECK_CARD_GRID_CLASS, DeckCard, deckColorPips } from '../deck/DeckCard';
import { PRECON_LABEL } from '../play/PreconPicker';
import { DeckMatchSetup } from '../play/DeckMatchSetup';
import { viewDeckLabel } from './PrintedPreconDeckView';
import { printedCountsLine } from './printed-precon-facts';
import type { PrintedPreconFacts } from './printed-precon-facts';

export interface PrintedPreconPickerProps {
  readonly decks: readonly PrintedConstructedDeck[];
  readonly facts: ReadonlyMap<string, PrintedPreconFacts>;
  readonly yourDeckId: string;
  readonly opponentDeckId: string | null;
  readonly onChooseYours: (deckId: string) => void;
  readonly onChooseTheirs: (deckId: string) => void;
  readonly onOpenDeck: (deckId: string) => void;
  readonly setLabel?: string;
  readonly savedDecks?: readonly { readonly id: string; readonly name: string }[];
  readonly unavailableDeckIds?: ReadonlySet<string>;
  readonly shelfActions?: ReactNode;
  readonly children: ReactNode;
}

function factsOf(props: PrintedPreconPickerProps, deck: PrintedConstructedDeck): PrintedPreconFacts {
  const facts = props.facts.get(deck.id);
  if (facts === undefined) throw new Error(`${deck.name} has no measured facts`);
  return facts;
}

function deckTile(props: PrintedPreconPickerProps, deck: PrintedConstructedDeck): ReactElement {
  const facts = factsOf(props, deck);
  const yours = props.yourDeckId === deck.id;
  const theirs = props.opponentDeckId === deck.id;
  const unavailable = props.unavailableDeckIds?.has(deck.id) === true;
  return h(DeckCard, {
    key: deck.id,
    name: deck.name,
    kind: 'precon',
    colors: facts.colors,
    counts: printedCountsLine(facts),
    ...(facts.artSrc === undefined || facts.artSrc === null ? {} : { artSrc: facts.artSrc }),
    ...(props.setLabel === undefined ? {} : { setLabel: props.setLabel }),
    actionLabel: viewDeckLabel(deck),
    selected: yours,
    opponentSelected: theirs,
    unavailable,
    ...(unavailable ? { unavailableLabel: 'Not on DSL yet' } : {}),
    actions: h(
      Fragment,
      null,
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': yours,
          disabled: unavailable,
          onClick: () => props.onChooseYours(deck.id),
        },
        yours ? 'Your deck' : 'Use this deck',
      ),
      props.opponentDeckId === null
        ? null
        : h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'aria-pressed': theirs,
              disabled: unavailable,
              onClick: () => props.onChooseTheirs(deck.id),
            },
            theirs ? 'Opponent' : 'vs Opponent',
          ),
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-label': viewDeckLabel(deck),
          onClick: () => props.onOpenDeck(deck.id),
        },
        'View',
      ),
    ),
  });
}

export function PrintedPreconPicker(props: PrintedPreconPickerProps): ReactElement {
  const savedDecks = props.savedDecks ?? [];
  const deckNamed = (id: string) => {
    const precon = props.decks.find((entry) => entry.id === id);
    if (precon !== undefined) return { name: precon.name, colors: factsOf(props, precon).colors };
    const saved = savedDecks.find((entry) => entry.id === id);
    return saved === undefined ? undefined : { name: saved.name, colors: undefined };
  };
  const yours = deckNamed(props.yourDeckId);
  const theirs = props.opponentDeckId === null ? undefined : deckNamed(props.opponentDeckId);
  const setupDecks = [
    ...props.decks.map((deck) =>
      props.unavailableDeckIds?.has(deck.id) === true
        ? { id: deck.id, name: `${deck.name} (not on DSL yet)`, disabled: true }
        : deck,
    ),
    ...savedDecks,
  ];
  return h(
    'div',
    { className: 'mtg-precon-picker', 'data-saved-decks': savedDecks.length > 0 ? '' : undefined },
    h(
      'div',
      { className: 'mtg-precon-picker__setup' },
      h(DeckMatchSetup, {
        ...props,
        decks: setupDecks,
        children: h(Fragment, null, props.shelfActions, props.children),
      }),
      yours === undefined || theirs === undefined
        ? null
        : h(
            'div',
            {
              className: 'mtg-precon-picker__summary',
              role: 'status',
              'aria-label': 'Selected matchup',
            },
            h(
              'span',
              { className: 'mtg-precon-picker__matchup' },
              h('strong', null, yours.name),
              yours.colors === undefined ? null : deckColorPips(yours.colors),
              h('span', null, 'vs'),
              h('strong', null, theirs.name),
              theirs.colors === undefined ? null : deckColorPips(theirs.colors),
            ),
          ),
    ),
    h(
      'div',
      { className: DECK_CARD_GRID_CLASS, role: 'group', 'aria-label': PRECON_LABEL },
      ...props.decks.map((deck) => deckTile(props, deck)),
    ),
  );
}
