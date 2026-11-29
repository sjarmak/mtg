/**
 * A card ignored for stops never holds one, and the pass says so (issue 333).
 *
 * The position: Copperwick Lantern (`{1}, {T}: 1 damage to any target`), two
 * Mountains and a Mountain in hand, main phase, with stops on Main 1, Begin
 * combat and Main 2. The Lantern can be activated at Begin combat, so that stop
 * asks. Ignored, Begin combat holds only the Lantern, so the press goes on to
 * Main 2, where the land drop still asks.
 *
 * Each case fails without the change: there is no `settlePlay`, and the
 * look-ahead's label has no reason but "nothing to play".
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card } from '@mtg/dsl';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { AutoPassSettings, GameSession, SessionOptions, Step } from '@mtg/kernel';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  passIndex,
  pendingDecision,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import type { IgnoredCards } from '../../src/routes/play/ignored-cards';
import {
  ignoredPassChoice,
  NO_IGNORED_CARDS,
  settlePlay,
  toggleIgnoredCard,
} from '../../src/routes/play/ignored-cards';
import { passStopLabel, passStopOf } from '../../src/routes/play/pass-stop';
import { NO_TRIGGER_YIELDS } from '../../src/routes/play/trigger-yields';

const MOUNTAIN = exampleCard('slc-mountain');

const PING: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 1 }, tapSelf: true },
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
};

const LANTERN: Card = parseCard({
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

function mainPhase(lanterns = 1): { session: GameSession; lantern: string; second?: string | undefined } {
  const state = scenario({
    seed: 'ui/ignored-cards',
    battlefield: [
      ...Array.from({ length: lanterns }, () => ({ card: LANTERN, controller: 0 as const })),
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
    ],
    hands: [[MOUNTAIN], []],
    active: 0,
    turn: 3,
  }).state;
  const lantern = state.battlefield[0];
  if (lantern === undefined) throw new Error('premise: the Lantern is on the battlefield');
  return {
    lantern,
    second: lanterns > 1 ? state.battlefield[1] : undefined,
    session: {
      seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
      state,
      events: [],
      result: null,
      pending: pendingDecision(state),
      choices: [],
      decisions: 0,
      beat: null,
      committed: null,
    },
  };
}

function ignoring(key: string): IgnoredCards {
  return toggleIgnoredCard(NO_IGNORED_CARDS, { key, label: 'Copperwick Lantern' });
}

function label(session: GameSession, ignored: IgnoredCards, options: SessionOptions = OPTIONS) {
  const stop = passStopOf(session, 0, options, (moved, onIgnored) =>
    settlePlay(moved, options, NO_TRIGGER_YIELDS, ignored, onIgnored),
  );
  return stop === null ? null : passStopLabel(stop);
}

function press(session: GameSession, ignored: IgnoredCards, options: SessionOptions = OPTIONS): GameSession {
  const at = session.pending === null ? null : passIndex(session.pending);
  if (at === null) throw new Error('premise: a pass to press');
  return settlePlay(choose(session, at, options), options, NO_TRIGGER_YIELDS, ignored);
}

describe('a card ignored for stops', () => {
  it('still makes Begin combat a stop while it is not ignored', () => {
    const { session } = mainPhase();
    expect(label(session, NO_IGNORED_CARDS)?.text).toBe('Go to Begin combat');
    const pressed = press(session, NO_IGNORED_CARDS);
    expect(pressed.state.turn.step).toBe('beginCombat');
    expect(pressed.pending?.player).toBe(0);
  });

  it('is passed over at Begin combat, and the label names the skip and its reason', () => {
    const { session, lantern } = mainPhase();
    const ignored = ignoring(lantern);
    expect(label(session, ignored)).toEqual({
      where: 'Go to Main 2',
      skips: 'skips Begin combat',
      text: 'Go to Main 2 · skips Begin combat',
      name: 'Go to Main 2, skips Begin combat: only ignored cards to play there',
    });
    const pressed = press(session, ignored);
    expect(pressed.state.turn.step, 'the press lands where the label says').toBe('postcombatMain');
    expect(pressed.pending?.player).toBe(0);
  });

  it('still stops for the stack, and stays playable: its own ability on the stack is asked about', () => {
    // Two ignored Lanterns. One is activated, and the other could answer it,
    // so the stack wants an answer that only an ignored card can give.
    const { session, lantern, second } = mainPhase(2);
    if (second === undefined) throw new Error('premise: two Lanterns');
    const ignored = toggleIgnoredCard(ignoring(lantern), { key: second, label: 'Copperwick Lantern' });
    const activation = session.pending?.options.findIndex(
      (option) => option.type === 'activateAbility' && option.oid === lantern,
    );
    expect(activation, 'premise: the Lantern can be activated').toBeGreaterThanOrEqual(0);
    const activated = choose(session, activation ?? -1, OPTIONS);
    expect(activated.state.stack.length, 'the ignored card was activated').toBe(1);
    expect(
      activated.pending?.options.some((option) => option.type === 'activateAbility' && option.oid === second),
      'premise: the second Lantern can answer',
    ).toBe(true);
    expect(ignoredPassChoice(activated, OPTIONS, ignored)).toBeNull();
    expect(settlePlay(activated, OPTIONS, NO_TRIGGER_YIELDS, ignored)).toBe(activated);
  });

  it('changes nothing under full control', () => {
    const { session, lantern } = mainPhase();
    const full: SessionOptions = { autoPass: { ...STOPS, enabled: false } };
    const atCombat = press(session, NO_IGNORED_CARDS, full);
    expect(ignoredPassChoice(atCombat, full, ignoring(lantern))).toBeNull();
  });
});

describe('the reason a skipped stop is given', () => {
  it('splits by step when one press passes both kinds', () => {
    expect(
      passStopLabel({
        kind: 'endTurn',
        skips: ['beginCombat', 'postcombatMain'],
        ignored: ['postcombatMain'],
      }).name,
    ).toBe(
      'End turn, skips Begin combat, Main 2: nothing to play at Begin combat, only ignored cards at Main 2',
    );
  });
});
