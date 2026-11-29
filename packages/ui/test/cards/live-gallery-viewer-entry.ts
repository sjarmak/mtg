import { createElement as h, useState } from 'react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { CardsRoute } from '../../src/routes/CardsRoute';

const deepColumn = Array.from({ length: 36 }, (_, index) => ({
  ...EXAMPLE_CARDS[0]!,
  id: `gallery-copy-${String(index)}`,
  name: `Gallery entry ${String(index).padStart(2, '0')}`,
}));

function App(): ReturnType<typeof h> {
  const [params, setParams] = useState<Readonly<Record<string, string>>>({});
  return h(Shell, {
    mode: 'cards',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: h(CardsRoute, {
      cards: [...EXAMPLE_CARDS, ...deepColumn],
      route: { mode: 'cards', sub: 'gallery', params },
      onSetParams: (next) => {
        setParams({ ...params, ...next });
      },
    }),
  });
}

mount('root', h(App));
