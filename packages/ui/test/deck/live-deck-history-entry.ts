/**
 * The Constructed builder as `ConstructedGame` owns it, mounted live so a rig
 * can press Undo and Redo and type the shortcuts (issue 328).
 *
 * `ConstructedGame` rather than `ConstructedBuilder`, because the history lives
 * in the host: a builder mounted with stub handlers would draw the buttons and
 * prove nothing about what they do.
 */
import { createElement as h } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { mount } from '../../src/mount';
import { ConstructedGame } from '../../src/routes/deck/ConstructedGame';

const pool = (setJson as { readonly cards: readonly unknown[] }).cards.map((card) => parseCard(card));

mount(
  'root',
  h(
    'div',
    { className: 'mtg-shell' },
    h(
      'main',
      { className: 'mtg-shell__main' },
      h(ConstructedGame, { pool, seed: 'lab/constructed/history' }),
    ),
  ),
);
