import { createElement as h, Fragment, useState } from 'react';
import { BASIC_LANDS, EXAMPLE_CARDS, isLand } from '@mtg/dsl';
import { Shell } from '../../src/app/Shell';
import { Board } from '../../src/board/Board';
import { mount } from '../../src/mount';

const land = BASIC_LANDS[0];
const spell = EXAMPLE_CARDS.find((card) => !isLand(card));
if (land === undefined || spell === undefined) throw new Error('Missing board fixture cards');

function Entry(): ReturnType<typeof h> {
  const [density, setDensity] = useState<'sparse' | 'lands' | 'spells' | number>('sparse');
  const [reveal, setReveal] = useState(false);
  const permanents = [
    ...Array.from(
      { length: typeof density === 'number' ? density : density === 'lands' ? 30 : 1 },
      (_, index) => ({
        key: `land-${String(index)}`,
        card: land!,
      }),
    ),
    ...Array.from({ length: density === 'spells' ? 100 : 1 }, (_, index) => ({
      key: `spell-${String(index)}`,
      card: spell!,
      counters: index,
    })),
  ];
  const status = { name: 'You', life: 20, handCount: 0, libraryCount: 30, graveyardCount: 0 };
  return h(
    Fragment,
    null,
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(
        'div',
        { className: 'mtg-live' },
        h(
          'div',
          { className: 'mtg-play' },
          h(
            'div',
            { className: 'mtg-play__table' },
            h(Board, {
              you: {
                status,
                battlefield: {
                  label: 'Your battlefield',
                  permanents,
                  collapsibleLands: true,
                  revealLands: reveal,
                },
              },
              opponent: {
                status: { ...status, name: 'Bot' },
                battlefield: { label: 'Bot battlefield', permanents: [] },
              },
              stack: { entries: [] },
            }),
          ),
        ),
      ),
    }),
    h(
      'div',
      { style: { position: 'fixed', top: 0, right: 0 } },
      ...(['sparse', 'lands', 'spells'] as const).map((value) =>
        h('button', { key: value, onClick: () => setDensity(value) }, value),
      ),
      h(
        'select',
        {
          'aria-label': 'Land count',
          onChange: (event: { readonly currentTarget: { readonly value: string } }) =>
            setDensity(Number(event.currentTarget.value)),
        },
        ...Array.from({ length: 12 }, (_, index) =>
          h('option', { key: index, value: index + 1 }, `${String(index + 1)} lands`),
        ),
      ),
      h('button', { onClick: () => setReveal((value) => !value) }, 'Reveal target'),
    ),
  );
}

mount('root', h(Entry));
