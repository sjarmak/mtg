import { createElement as h } from 'react';
import { exampleCard } from '@mtg/dsl';
import cube from '../../../data/data/legacy-cube-2021-card-catalog-v1.json';
import commander from '../../../data/data/commander-precons/c17-printed-catalog-v1.json';
import { printedCardArt, printedDisplayCard } from '../../src/card/printed-card-art';
import type { PrintedCardPresentation } from '../../src/card/printed-card-art';
import { mount } from '../../src/mount';
import { FullCardView } from '../../src/routes/play/full-view';

const catalog = [...cube.cards, ...commander.cards] as readonly PrintedCardPresentation[];
const names = [
  'Wurmcoil Engine',
  'Emrakul, the Promised End',
  'Emrakul, the Aeons Torn',
  'Elspeth, Knight-Errant',
  "Vivien, Monsters' Advocate",
  'Atarka, World Render',
];
const printed = names.map((name) => {
  const printing = catalog.find((card) => card.name === name);
  if (printing === undefined) throw new Error(`missing printed fixture ${name}`);
  const object = { oid: name, name, typeLine: printing.typeLine, power: null, toughness: null };
  return {
    key: name,
    card: printedDisplayCard(printing, object),
    art: { ...printedCardArt(printing, object), src: '' },
  };
});
const generated = exampleCard('slc-skywatch-sentinel');
mount(
  'root',
  h(
    'div',
    null,
    ...[...printed, { key: generated.id, card: generated, art: null }].map((card) =>
      h(FullCardView, { key: card.key, card, onClose(): void {} }),
    ),
  ),
);
