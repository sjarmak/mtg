/**
 * The browser entry for `./ignore-stops.browser.test.ts` (issues 333 and 334).
 *
 * One table: Copperwick Lantern (`{1}, {T}: 1 damage to any target`), two
 * Mountains and a Mountain in hand, main phase, stops on Main 1, Begin combat
 * and Main 2. The Lantern makes Begin combat a stop; ignored, the pass goes on
 * to Main 2.
 *
 * The component below holds the session the way `use-session.ts` does for the
 * parts this rig reads: every move settles through `settlePlay` with the
 * ignored set, and the pass label comes from `passStopOf` over that same
 * settle. The rule itself is `./ignored-cards.test.ts`'s; this page is for the
 * controls, the dim and the panel.
 */
import { createElement as h, useState } from 'react';
import type { AbilityInput } from '@mtg/dsl';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { AutoPassSettings, Choice, GameSession, SessionOptions, Step } from '@mtg/kernel';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  pendingDecision,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import type { IgnoredCards } from '../../src/routes/play/ignored-cards';
import {
  NO_IGNORED_CARDS,
  settlePlay,
  toggleIgnoredCard,
  withoutIgnoredCard,
} from '../../src/routes/play/ignored-cards';
import { passStopLabel, passStopOf } from '../../src/routes/play/pass-stop';
import { PlayView } from '../../src/routes/play/PlayView';
import { NO_TRIGGER_YIELDS } from '../../src/routes/play/trigger-yields';

const MOUNTAIN = exampleCard('slc-mountain');
const PING: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 1 }, tapSelf: true },
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
};
/** Invented here: the example set prints no permanent with a cheap activation. */
const LANTERN = parseCard({
  kind: 'artifact',
  id: 'test-copperwick-lantern',
  name: 'Copperwick Lantern',
  rarity: 'uncommon',
  set: { code: 'SLC', collectorNumber: 901 },
  manaCost: { generic: 2 },
  abilities: [PING],
});

const STOPS: AutoPassSettings = {
  ...DEFAULT_AUTO_PASS,
  stops: {
    ...DEFAULT_AUTO_PASS.stops,
    yourTurn: new Set<Step>(['precombatMain', 'beginCombat', 'postcombatMain']),
  },
};
const OPTIONS: SessionOptions = { autoPass: STOPS };

function opening(): GameSession {
  const state = scenario({
    seed: 'ui/ignore-stops',
    battlefield: [
      { card: LANTERN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
    ],
    hands: [[MOUNTAIN], []],
    active: 0,
    turn: 3,
  }).state;
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: [],
    result: null,
    pending: pendingDecision(state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

export interface IgnoreStopsPage {
  /** The Lantern's slot key. */
  mtgLantern?: string | undefined;
  /** The step the game is standing in, after the last press. */
  mtgStep?: string;
}

const page = globalThis as unknown as IgnoreStopsPage;

function Table(): ReturnType<typeof h> {
  const [session, setSession] = useState(opening);
  const [ignored, setIgnored] = useState<IgnoredCards>(NO_IGNORED_CARDS);
  page.mtgLantern = session.state.battlefield[0];
  page.mtgStep = session.state.turn.step;
  const stop = passStopOf(session, 0, OPTIONS, (moved, onIgnored) =>
    settlePlay(moved, OPTIONS, NO_TRIGGER_YIELDS, ignored, onIgnored),
  );
  return h(PlayView, {
    session,
    viewer: 0,
    names: ['You', 'Bot'],
    onChoose: (choice: Choice): void => {
      setSession(settlePlay(choose(session, choice, OPTIONS), OPTIONS, NO_TRIGGER_YIELDS, ignored));
    },
    autoPass: STOPS,
    onAutoPass: () => undefined,
    onYield: () => undefined,
    passStop: stop === null ? null : passStopLabel(stop),
    ignoredCards: [...ignored.values()].filter((card) => session.state.battlefield.includes(card.key)),
    onToggleIgnoredCard: (card): void => {
      setIgnored((current) => toggleIgnoredCard(current, card));
    },
    onClearIgnoredCard: (key): void => {
      setIgnored((current) => withoutIgnoredCard(current, key));
    },
  });
}

mount('root', h(Shell, { mode: 'play', onSelectMode: () => undefined, children: h(Table) }));
