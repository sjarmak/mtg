import { createElement as h, useState } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { builderScreen } from '../../src/routes/deck/BuilderScreen';
import { ConstructedBuilder } from '../../src/routes/deck/ConstructedBuilder';
import { addCopy, adjustBasics, deckFor, emptyBuild, selectable } from '../../src/routes/deck/build';

function initialBuild(): ReturnType<typeof emptyBuild> {
  const pool = setJson.cards.map((card) => parseCard(card));
  let build = emptyBuild(pool);
  for (const card of selectable(pool).slice(0, 12)) {
    for (let copy = 0; copy < 3; copy += 1) build = addCopy(build, card.id);
  }
  return adjustBasics(build, 'W', 12);
}

function FirstLayout(): ReturnType<typeof ConstructedBuilder> {
  const [build, setBuild] = useState(initialBuild);
  return h(ConstructedBuilder, {
    build,
    deck: deckFor(build),
    onAdd: (id) => setBuild((current) => addCopy(current, id)),
    onCut: () => undefined,
    onClear: () => undefined,
    onAdjustBasics: (color, delta) => setBuild((current) => adjustBasics(current, color, delta)),
    onSuggestBasics: () => undefined,
    onLoad: () => undefined,
    onPlay: () => undefined,
  });
}

mount(
  'root',
  h(Shell, {
    mode: 'customize',
    sub: 'decks',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: builderScreen({ screen: 'mtg-builder-screen', head: null, body: h(FirstLayout) }),
  }),
);
