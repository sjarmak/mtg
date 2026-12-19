/**
 * Live SealedBuilder host for testing unforced Pool & Deck Expand/Restore taps
 * and clicks at 1024x768 (touch) and 1440x900 (mouse) (#486).
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { mount } from '../../src/mount';
import { Shell } from '../../src/app/Shell';
import { SealedBuilder } from '../../src/routes/play/SealedBuilder';
import {
  adjustBasics,
  clearSelection,
  deckFor,
  openSealed,
  resuggest,
  resuggestBasics,
  toggle,
} from '../../src/routes/play/sealed';

const cards = (setJson as { readonly cards: readonly unknown[] }).cards.map((card) => parseCard(card));

function Host(): ReactElement {
  const [build, setBuild] = useState(() => openSealed(cards, 'lab/test/sealed-expand-486'));
  return h(SealedBuilder, {
    build,
    deck: deckFor(build),
    onToggle: (index) => setBuild((current) => toggle(current, index)),
    onSuggest: () => setBuild((current) => resuggest(current)),
    onClear: () => setBuild((current) => clearSelection(current)),
    onAdjustBasics: (color, delta) => setBuild((current) => adjustBasics(current, color, delta)),
    onSuggestBasics: () => setBuild((current) => resuggestBasics(current)),
    onPlay: () => undefined,
    contextNote: 'A sealed pool, mounted live for expand testing.',
    seed: 'lab/test/sealed-expand-486',
    source: 'sealed',
  });
}

mount(
  'root',
  h(Shell, {
    mode: 'play',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: h(Host),
  }),
);
