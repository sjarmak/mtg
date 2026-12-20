import { createElement as h } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';

export interface DeckSelectOption {
  readonly id: string;
  readonly name: string;
  readonly disabled?: boolean;
}

/** Dark in-app option sheet keeping accessible combobox semantics for short deck lists. */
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
    h(OptionSheetSelect, {
      label,
      value,
      options: decks.map((deck) => ({
        value: deck.id,
        label: deck.name,
        ...(deck.disabled === true && deck.id !== value ? { disabled: true } : {}),
      })),
      onChange: change,
    }),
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
