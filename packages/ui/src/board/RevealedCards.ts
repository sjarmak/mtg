/**
 * Collapsible tray of opponent hidden-zone cards currently known to the viewer.
 *
 * Strictly presentational: renders only the cards the projection has verified
 * are revealed or known to the viewer, keeps normal turns uncrowded by hiding
 * completely when empty, and lets each card open full inspection on tap.
 */
import { createElement, useId, useState } from 'react';
import type { ReactElement } from 'react';
import { formatManaCost, isCastable } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import type { CardArt } from '../card/ArtSlot';
import { faceAccessibleName, faceDetailText } from '../card/Card';
import { cardColorIdentity } from '../card/identity';
import { symbolizeLine } from '../card/SymbolText';

export interface RevealedCard {
  readonly key: string;
  readonly card: DslCard;
  readonly art?: CardArt | null;
  /** Where the revealed card currently sits, for context and inspection. */
  readonly source?: 'hand' | 'library';
}

export interface RevealedCardsProps {
  readonly label: string;
  readonly cards: readonly RevealedCard[];
  readonly defaultOpen?: boolean;
  readonly pointed?: ReadonlySet<string>;
  readonly onInspect?: (card: RevealedCard) => void;
}

function manaCostString(entry: RevealedCard): string {
  if (isCastable(entry.card)) return formatManaCost(entry.card.manaCost);
  return entry.art?.printedFrame?.manaCost ?? '';
}

function revealedChip(entry: RevealedCard, props: RevealedCardsProps): ReactElement {
  const cost = manaCostString(entry);
  const topTag = entry.source === 'library' ? 'Top' : null;
  const ariaLabel =
    entry.source === 'library'
      ? `Inspect ${faceAccessibleName(entry.card)} (top of library)`
      : `Inspect ${faceAccessibleName(entry.card)}`;
  return createElement(
    'div',
    {
      key: entry.key,
      className: 'mtg-revealed-cards__item',
      'data-permanent-key': entry.key,
      ...(props.pointed?.has(entry.key) === true ? { 'data-pointed': 'true' } : {}),
    },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-revealed-cards__card',
        'data-inspect-full': 'true',
        'aria-label': ariaLabel,
        'aria-description': faceDetailText(entry.card, entry.art),
        title: entry.source === 'library' ? `${entry.card.name} (top of library)` : entry.card.name,
        onClick: (): void => {
          props.onInspect?.(entry);
        },
      },
      createElement('span', {
        className: 'mtg-swatch',
        'data-identity': cardColorIdentity(entry.card),
        'aria-hidden': true,
      }),
      createElement('span', { className: 'mtg-revealed-cards__name' }, entry.card.name),
      cost.length > 0
        ? createElement(
            'span',
            { className: 'mtg-revealed-cards__cost', 'aria-hidden': true },
            ...symbolizeLine(cost),
          )
        : null,
      topTag === null ? null : createElement('span', { className: 'mtg-revealed-cards__tag' }, topTag),
    ),
  );
}

export function RevealedCards(props: RevealedCardsProps): ReactElement | null {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const drawerId = useId();
  const count = props.cards.length;
  if (count === 0) return null;

  return createElement(
    'section',
    {
      className: 'mtg-revealed-cards',
      'aria-label': props.label,
      'data-open': open ? 'true' : 'false',
    },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-revealed-cards__toggle',
        'aria-expanded': open,
        'aria-controls': drawerId,
        onClick: (): void => setOpen((current) => !current),
      },
      createElement('span', { className: 'mtg-revealed-cards__title' }, `Revealed cards (${String(count)})`),
      createElement(
        'span',
        { className: 'mtg-revealed-cards__chevron', 'aria-hidden': true },
        open ? '▴' : '▾',
      ),
    ),
    open
      ? createElement(
          'div',
          {
            id: drawerId,
            className: 'mtg-revealed-cards__drawer',
            role: 'group',
            'aria-label': `${props.label} list`,
          },
          ...props.cards.map((entry) => revealedChip(entry, props)),
        )
      : null,
  );
}
