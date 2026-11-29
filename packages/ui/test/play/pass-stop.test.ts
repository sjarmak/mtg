/**
 * The pass names a stop it will go through without asking.
 *
 * The playtester, 2026-11-25, in the lab: with stops on Begin combat and Main 2 the
 * pass read `Go to Begin combat`, and after she tapped a land it read `Go to
 * Main 2`. That was true: the kernel passes a stopped step where the player can
 * do nothing but pass (`mtg-hmy`), and the land she tapped was the one the
 * instant needed, because floating mana empties when the step ends. The label
 * now says the stop is skipped as well as where the press lands.
 *
 * The position here is that one. Two Mountains, Lightning Lash (1R) and a
 * Mountain in hand, main phase. Untapped, Lash is castable at Begin combat, so
 * the stop asks there. With one Mountain tapped, Begin combat holds no play, and
 * Main 2 still holds the land drop, so the press lands there and skips Begin
 * combat on the way.
 */
import { describe, expect, it } from 'vitest';
import { exampleCard } from '@mtg/dsl';
import type { AutoPassSettings, GameSession, Step } from '@mtg/kernel';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  pendingDecision,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import { passStopLabel, passStopOf } from '../../src/routes/play/pass-stop';

const MOUNTAIN = exampleCard('slc-mountain');
const LASH = exampleCard('slc-lightning-lash');

const STOPS: AutoPassSettings = {
  ...DEFAULT_AUTO_PASS,
  stops: {
    ...DEFAULT_AUTO_PASS.stops,
    yourTurn: new Set<Step>(['precombatMain', 'beginCombat', 'postcombatMain']),
  },
};

function mainPhase(): GameSession {
  const state = scenario({
    seed: 'ui/pass-stop',
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
    ],
    hands: [[LASH, MOUNTAIN], []],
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

function label(
  session: GameSession,
  settings: AutoPassSettings = STOPS,
): ReturnType<typeof passStopLabel> | null {
  const stop = passStopOf(session, 0, { autoPass: settings }, (moved) => moved);
  return stop === null ? null : passStopLabel(stop);
}

function tapOneMountain(session: GameSession): GameSession {
  const at = session.pending?.options.findIndex((option) => option.type === 'activateManaAbility') ?? -1;
  expect(at, 'a Mountain to tap').toBeGreaterThanOrEqual(0);
  return choose(session, at, { autoPass: STOPS });
}

describe('the pass says which of your stops it will skip', () => {
  it('names no skip while the stop still holds a play', () => {
    expect(label(mainPhase())).toEqual({
      where: 'Go to Begin combat',
      skips: null,
      text: 'Go to Begin combat',
      name: 'Go to Begin combat',
    });
  });

  it('names the stop that tapping the land emptied, and lands where the press really stops', () => {
    const tapped = tapOneMountain(mainPhase());
    expect(tapped.state.players[0].pool.R, 'premise: the tapped Mountain floats one red').toBe(1);
    expect(label(tapped)).toEqual({
      where: 'Go to Main 2',
      skips: 'skips Begin combat',
      text: 'Go to Main 2 · skips Begin combat',
      name: 'Go to Main 2, skips Begin combat: nothing to play there',
    });
    // The label's destination is where the press itself next asks.
    const pass = tapped.pending?.options.findIndex((option) => option.type === 'passPriority') ?? -1;
    const pressed = choose(tapped, pass, { autoPass: STOPS });
    expect(pressed.pending?.player).toBe(0);
    expect(pressed.state.turn.step).toBe('postcombatMain');
  });

  it('skips nothing under full control, where every priority asks', () => {
    const tapped = tapOneMountain(mainPhase());
    const full: AutoPassSettings = { ...STOPS, enabled: false };
    expect(label(tapped, full)?.text).not.toContain('skips');
  });
});
