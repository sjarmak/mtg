import { createElement as h, useState } from 'react';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import catalogJson from '../../../data/data/legacy-cube-2021-card-catalog-v1.json';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { PrintedCardsGallery } from '../../src/routes/printed/PrintedCardsGallery';

const catalog = parsePrintedCardCatalog(catalogJson);
const delver = catalog.cards.find((card) => card.name.startsWith('Delver of Secrets'));
if (delver === undefined) throw new Error('the pinned catalog is missing Delver of Secrets');
const cards = [...catalog.cards.slice(0, 3), delver];

function App(): ReturnType<typeof h> {
  const [params, setParams] = useState<Readonly<Record<string, string>>>({});
  return h(Shell, {
    mode: 'cards',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: h(PrintedCardsGallery, {
      cards,
      title: 'Printed gallery',
      description: 'Four printed cards',
      route: { mode: 'cards', sub: 'gallery', params },
      onSetParams: (next) => {
        setParams({ ...params, ...next });
      },
    }),
  });
}

mount('root', h(App));
