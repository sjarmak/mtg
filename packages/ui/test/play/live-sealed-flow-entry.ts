import { createElement as h } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { mount } from '../../src/mount';
import { Shell } from '../../src/app/Shell';
import { PlayRoute } from '../../src/routes/PlayRoute';

const cards = setJson.cards.map((card) => parseCard(card));
mount(
  'root',
  h(Shell, {
    mode: 'play',
    sub: 'sealed',
    onSelectMode: () => undefined,
    children: h(PlayRoute, {
      sub: 'sealed',
      seed: 'ui/sealed-direct-flow',
      set: { status: 'ready', cards },
    }),
  }),
);
