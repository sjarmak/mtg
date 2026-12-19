import { createElement as h } from 'react';
import type { ReactElement, ReactNode } from 'react';

export interface DeckSelectOption {
  readonly id: string;
  readonly name: string;
  readonly disabled?: boolean;
}

/** Native controls keep platform picking and keyboard type-ahead for short deck lists. */
export function deckSelect(
  label: string,
  value: string,
  decks: readonly DeckSelectOption[],
  change: (value: string) => void,
): ReactElement {
  return h(
    'label',
    { className: 'mtg-field' },
    label,
    h(
      'select',
      {
        className: 'mtg-select',
        value,
        onChange: (event: { target: { value: string } }) => change(event.target.value),
      },
      decks.map((deck) =>
        h(
          'option',
          { key: deck.id, value: deck.id, disabled: deck.disabled === true && deck.id !== value },
          deck.name,
        ),
      ),
    ),
  );
}

export function DeckMatchSetup(props: {
  readonly decks: readonly DeckSelectOption[];
  readonly yourDeckId: string;
  readonly opponentDeckId: string | null;
  readonly onChooseYours: (id: string) => void;
  readonly onChooseTheirs: (id: string) => void;
  readonly children: ReactNode;
}): ReactElement {
  return h(
    'div',
    { className: 'mtg-deck-setup', role: 'group', 'aria-label': 'Match setup' },
    deckSelect('Your deck', props.yourDeckId, props.decks, props.onChooseYours),
    props.opponentDeckId === null
      ? null
      : deckSelect('Opponent deck', props.opponentDeckId, props.decks, props.onChooseTheirs),
    h('div', { className: 'mtg-deck-setup__actions' }, props.children),
  );
}
