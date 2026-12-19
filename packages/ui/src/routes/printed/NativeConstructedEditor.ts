import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card } from '@mtg/dsl';
import {
  NativeConstructedSavedDeckSchema,
  cardBelongsToFormat,
  validateNativeConstructedDeck,
} from '../../lab/native-constructed';
import type { NativeConstructedSavedDeck } from '../../lab/native-constructed';
import { deckSelect } from '../play/DeckMatchSetup';

interface Props {
  readonly cards: ReadonlyMap<string, Card>;
  readonly formatId: string;
  readonly initial: NativeConstructedSavedDeck | undefined;
  readonly onSave: (deck: NativeConstructedSavedDeck) => string | null;
  readonly onCancel: () => void;
}

function button(label: string, onClick: () => void, disabled = false): ReactElement {
  return h('button', { type: 'button', className: 'mtg-btn', onClick, disabled }, label);
}

export function NativeConstructedEditor({ cards, formatId, initial, onSave, onCancel }: Props): ReactElement {
  const [name, setName] = useState(initial?.name ?? '');
  const [slots, setSlots] = useState<NativeConstructedSavedDeck['slots']>(initial?.slots ?? []);
  const [selected, select] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pool = [...cards.values()].filter((card) => cardBelongsToFormat(card, formatId));
  const printingName = (card: Card): string =>
    `${card.name} · ${card.set.code} #${String(card.set.collectorNumber)}`;
  const save = (): void => {
    const parsed = NativeConstructedSavedDeckSchema.safeParse({
      schemaVersion: 1,
      formatId,
      name: name.trim(),
      slots,
    });
    if (!parsed.success) return setError('Name your deck before saving.');
    const verdict = validateNativeConstructedDeck(cards, formatId, parsed.data);
    if (!verdict.ok) {
      return setError(
        verdict.findings
          .map(({ code, detail }) => {
            switch (code) {
              case 'deck-size':
                return 'Add at least 60 cards.';
              case 'copy-limit':
                return `Too many copies of ${detail}.`;
              case 'unsupported-card':
                return `Printing ${detail} is unavailable.`;
              case 'invalid-count':
                return 'Enter a valid positive count for each printing.';
              case 'wrong-format':
                return 'This deck belongs to another format.';
            }
          })
          .join(' '),
      );
    }
    setError(onSave(parsed.data));
  };
  return h(
    'section',
    { 'aria-label': `${formatId.toUpperCase()} deck editor`, onChange: () => setError(null) },
    h(
      'h2',
      { className: 'mtg-page-title' },
      `${initial === undefined ? 'New' : 'Edit'} ${formatId.toUpperCase()} deck`,
    ),
    h(
      'label',
      { className: 'mtg-field' },
      'Deck name',
      h('input', {
        className: 'mtg-input',
        value: name,
        onChange: (event: { target: { value: string } }) => setName(event.target.value),
      }),
    ),
    h(
      'div',
      { className: 'mtg-printed-pool-status' },
      deckSelect(
        'Add printing',
        selected,
        [
          { id: '', name: 'Choose a printing' },
          ...pool.map((card) => ({ id: card.id, name: printingName(card) })),
        ],
        select,
      ),
      button(
        'Add card',
        () => {
          setSlots([...slots, { cardId: selected, count: 1 }]);
          select('');
          setError(null);
        },
        selected === '',
      ),
    ),
    h('p', null, `${String(slots.reduce((total, slot) => total + slot.count, 0))} cards`),
    h(
      'ol',
      { 'aria-label': 'Deck list' },
      slots.map(({ cardId, count }, index) => {
        const card = cards.get(cardId);
        const label = card === undefined ? cardId : printingName(card);
        return h(
          'li',
          { key: index },
          h(
            'div',
            { className: 'mtg-printed-pool-status' },
            h(
              'label',
              { className: 'mtg-field' },
              label,
              h('input', {
                type: 'number',
                min: 1,
                max: 65535,
                className: 'mtg-input mtg-num',
                style: { width: '6rem', minWidth: '6rem' },
                value: count || '',
                'aria-label': `Copies of ${label} in slot ${String(index + 1)}`,
                onChange: (event: { target: { value: string } }) =>
                  setSlots(
                    slots.map((slot, at) =>
                      at === index ? { cardId, count: Number(event.target.value) } : slot,
                    ),
                  ),
              }),
            ),
            button(`Remove slot ${String(index + 1)}`, () => {
              setSlots(slots.filter((_, at) => at !== index));
              setError(null);
            }),
          ),
        );
      }),
    ),
    h('div', { className: 'mtg-printed-pool-status' }, button('Save deck', save), button('Cancel', onCancel)),
    error === null ? null : h('p', { role: 'alert' }, error),
  );
}
