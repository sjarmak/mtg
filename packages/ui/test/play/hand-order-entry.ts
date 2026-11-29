/**
 * The page `./hand-order.browser.test.ts` drives: a live table whose viewer
 * holds five cards, so a real mouse and a real finger can move one.
 *
 * Every choice the view submits is recorded on `window.mtgChosen`, because the
 * claim under test is that a reorder submits none.
 */
import { createElement as h } from 'react';
import { exampleCard } from '@mtg/dsl';
import { DEFAULT_AUTO_PASS, humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import type { GameSession } from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { PlayView } from '../../src/routes/play/PlayView';

const HAND = [
  exampleCard('slc-skywatch-sentinel'),
  exampleCard('slc-windrider-drake'),
  exampleCard('slc-lifebound-cleric'),
  exampleCard('slc-emberflow-raider'),
  exampleCard('slc-ironclad-golem'),
];

const built = scenario({ seed: 'ui/hand-order', battlefield: [], hands: [HAND, HAND], active: 0, turn: 4 });
const session: GameSession = {
  seats: [humanSeat('You'), humanSeat('Bot')],
  state: built.state,
  events: built.events,
  result: null,
  pending: pendingDecision(built.state),
  choices: [],
  decisions: 0,
  beat: null,
  committed: null,
};

const page = globalThis as unknown as { mtgChosen: unknown[] };
page.mtgChosen = [];

mount(
  'root',
  h(Shell, {
    mode: 'play',
    onSelectMode: () => undefined,
    children: h(PlayView, {
      session,
      viewer: 0,
      names: ['You', 'Bot'],
      onChoose: (choice: unknown) => {
        page.mtgChosen.push(choice);
      },
      autoPass: DEFAULT_AUTO_PASS,
      onAutoPass: () => undefined,
      onYield: () => undefined,
    }),
  }),
);
