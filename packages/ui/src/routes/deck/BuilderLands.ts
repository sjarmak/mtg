import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import { Card } from '../../card/Card';
import type { PositionArt } from '../play/position';

interface BuilderLandsProps {
  readonly lands: readonly DslCard[];
  readonly artFor?: PositionArt | undefined;
  readonly children?: ReactNode;
}

export function BuilderLands(props: BuilderLandsProps): ReactElement {
  const distinct = [...new Map(props.lands.map((card) => [card.id, card])).values()];
  return createElement(
    'section',
    { className: 'mtg-builder-lands', 'aria-label': 'Lands in this deck' },
    createElement('h3', null, `Lands · ${String(props.lands.length)}`),
    props.children,
    ...distinct.map((card) =>
      createElement(
        'div',
        { key: card.id, className: 'mtg-builder-lands__card' },
        createElement(Card, { card, size: 'art', art: props.artFor?.(card) ?? null }),
        createElement(
          'span',
          null,
          card.name,
          ' ×',
          String(props.lands.filter((land) => land.id === card.id).length),
        ),
      ),
    ),
  );
}
