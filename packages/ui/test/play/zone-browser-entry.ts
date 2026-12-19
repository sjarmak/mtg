import { createElement as h } from 'react';
import { exampleCard } from '@mtg/dsl';
import { Shell } from '../../src/app/Shell';
import { Exile } from '../../src/board/Exile';
import { Graveyard } from '../../src/board/Graveyard';
import { mount } from '../../src/mount';

const cards = ['slc-mountain', 'slc-lightning-lash', 'slc-emberflow-raider'].map((id) => ({
  key: id,
  card: exampleCard(id),
}));

mount(
  'root',
  h(Shell, {
    mode: 'play',
    onSelectMode: () => undefined,
    children: h(
      'div',
      null,
      h(Graveyard, { label: 'Your graveyard', cards }),
      h(Exile, { label: 'Your exile', cards }),
    ),
  }),
);
