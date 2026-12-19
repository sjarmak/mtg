/**
 * Empty Customize > Decks library mounted live for the Import deck browser test (#536).
 */
import { createElement as h } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { mount } from '../../src/mount';
import { Shell } from '../../src/app/Shell';
import { DeckRoute } from '../../src/routes/DeckRoute';

const pool = (setJson as { readonly cards: readonly unknown[] }).cards.map((card) => parseCard(card));

mount(
  'root',
  h(Shell, {
    mode: 'customize',
    sub: 'decks',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: h(DeckRoute, {
      state: { status: 'absent' },
      cards: pool,
    }),
  }),
);
