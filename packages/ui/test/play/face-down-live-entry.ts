/**
 * The browser entry for `./face-down.browser.test.ts`: the real app shell,
 * mounted live, with two routes.
 *
 * `#/play` builds the board from a Forge projection inside render, the way
 * `../../src/routes/play/BackendGame.ts` does. The projection is the one real
 * Forge 2.0.14 produced at the end step after Whisperwood Elemental's trigger
 * manifested the top card (mtg-lab issue 349): the face-down permanent comes
 * through with an empty name, a bare `Creature` type line and 2/2. No catalog
 * is supplied, which is the state a face-down card is always in, since no
 * printing is named "". The bridge also names the card for its controller
 * (`faceDownCard`, issue 354), and the rail's card reader is open on it, which
 * is where that controller reads it; the board still draws the 2/2.
 *
 * `#/analysis` renders a view that throws, which is what any object the board
 * cannot draw does, and is there to prove the shell degrades to a message
 * rather than a white page.
 *
 * Built through `packages/ui/vite.config.ts` by `../support/live-page.ts`.
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import type { ObjectView, TableView } from '@mtg/engine';
import { DEFAULT_AUTO_PASS } from '@mtg/kernel';
import { App } from '../../src/app/App';
import type { UiViews } from '../../src/app/App';
import { Board } from '../../src/board/Board';
import { mount } from '../../src/mount';
import { backendBoardPosition } from '../../src/routes/play/backend-position';
import { findInspected } from '../../src/routes/play/inspect';
import { PlayContextRail } from '../../src/routes/play/PlayRail';
import { stepBar } from '../../src/routes/play/toolbar';
import type { PrintedCardPresentation } from '../../src/card/printed-card-art';
import { presentation } from '../support/presentation-fixture';

function permanent(
  object: Omit<ObjectView, 'tapped' | 'attacking' | 'damage' | 'controller' | 'counters'>,
): ObjectView {
  return { ...object, tapped: false, attacking: false, damage: 0, controller: 0, counters: {}, keywords: [] };
}

const VIEW: TableView = {
  version: 4,
  turn: { number: 1, active: 0, phase: 'END_OF_TURN', step: 'END_OF_TURN' },
  priority: 0,
  stack: [],
  seats: [
    {
      id: 0,
      name: 'You',
      life: 20,
      hand: [],
      handSize: 0,
      librarySize: 19,
      graveyard: [],
      exile: [],
      battlefield: [
        permanent({
          oid: 'forge-card-101',
          name: 'Forest',
          typeLine: 'Basic Land - Forest',
          power: null,
          toughness: null,
          characteristics: { colors: [], manaCost: null, token: false },
        }),
        permanent({
          oid: 'forge-card-102',
          name: 'Whisperwood Elemental',
          typeLine: 'Creature - Elemental',
          power: 4,
          toughness: 4,
          characteristics: { colors: ['G'], manaCost: '{3}{G}{G}', token: false },
        }),
        permanent({
          oid: 'forge-card-81',
          name: '',
          typeLine: 'Creature',
          power: 2,
          toughness: 2,
          characteristics: { colors: [], manaCost: null, token: false },
          faceDownCard: { name: 'Stratus Dancer', typeLine: 'Creature — Djinn Monk', manaCost: '{1}{U}' },
        }),
      ],
    },
    {
      id: 1,
      name: 'Forge bot',
      life: 20,
      hand: null,
      handSize: 7,
      librarySize: 33,
      graveyard: [],
      exile: [],
      battlefield: [],
    },
  ],
};

/**
 * The manifested card's printing, the way a printed format's catalog carries
 * it, so the reader draws the card its controller would see. The face-down
 * object itself matches no printing, as on a real table.
 */
const STRATUS_DANCER: PrintedCardPresentation = {
  ...presentation(1, 'Stratus Dancer'),
  manaCost: '{1}{U}',
  typeLine: 'Creature — Djinn Monk',
  oracleText: 'Flying\nMegamorph {1}{U}',
  power: '2',
  toughness: '1',
  colors: ['U'],
  colorIdentity: ['U'],
  faces: [
    {
      name: 'Stratus Dancer',
      manaCost: '{1}{U}',
      typeLine: 'Creature — Djinn Monk',
      oracleText: 'Flying\nMegamorph {1}{U}',
      power: '2',
      toughness: '1',
      loyalty: null,
      colors: ['U'],
    },
  ],
};

function ForgeTable(): ReactElement {
  const position = backendBoardPosition(VIEW, 0, [STRATUS_DANCER]);
  return h(
    'div',
    { className: 'mtg-live' },
    h(
      'div',
      { className: 'mtg-play' },
      h(
        'div',
        { className: 'mtg-play__table', role: 'region', 'aria-label': 'Game table' },
        h(Board, {
          ...position,
          prompt: h('p', null, 'End step.'),
          steps: stepBar({
            step: 'end',
            turnText: 'Turn 1: You',
            stepText: 'END_OF_TURN',
            autoPass: DEFAULT_AUTO_PASS,
            onAutoPass: () => undefined,
            canYield: false,
          }),
          rail: h(PlayContextRail, {
            entries: position.stack.entries,
            history: h('p', null, 'Whisperwood Elemental manifested the top card of the library.'),
            inspected: findInspected(position, 'forge-card-81'),
            reveal: 'forge-card-81:1',
          }),
        }),
      ),
    ),
  );
}

function Unrenderable(): ReactElement {
  throw new Error('this object cannot be drawn');
}

const views: UiViews = {
  play: () => h(ForgeTable),
  customize: () => null,
  cards: () => null,
  analysis: () => h(Unrenderable),
};

mount('root', h(App, { views, withFeedback: false }));
