import { createElement as h } from 'react';
import { exampleCard } from '@mtg/dsl';
import { ArtSlot } from '../../src/card/ArtSlot';
import { Card } from '../../src/card/Card';
import { mount } from '../../src/mount';

const card = exampleCard('slc-skywatch-sentinel');
const waiting = { src: '__HELD_SRC__', alt: 'an illustration that has not arrived' };
const arrived = { src: '__LOADED_SRC__', alt: 'an illustration that has arrived' };
const sizes = [
  ['full', 280],
  ['board', 120],
  ['art', 80],
] as const;

mount(
  'root',
  h(
    'div',
    {
      style: { display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start' },
    },
    ...[false, true].flatMap((loaded) => [
      ...sizes.map(([size, width]) =>
        h(
          'div',
          {
            key: `${String(loaded)}-${size}`,
            'data-probe': `${loaded ? 'loaded' : 'loading'}-${size}`,
            style: { width: `${String(width)}px` },
          },
          h(Card, { card, size, art: loaded ? arrived : waiting, deferArt: !loaded }),
        ),
      ),
      h(
        'div',
        {
          key: `${String(loaded)}-bare`,
          'data-probe': `${loaded ? 'loaded' : 'loading'}-bare`,
          style: { width: '200px' },
        },
        h(ArtSlot, { art: loaded ? arrived : waiting, subject: card.id, defer: !loaded }),
      ),
    ]),
  ),
);
