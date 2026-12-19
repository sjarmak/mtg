// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BASIC_LANDS, parseCard } from '@mtg/dsl';
import {
  beginTrace,
  humanSeat,
  moveObject,
  onlyObject,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import type { GameSession, GameState } from '@mtg/kernel';
import { describeAction, describeDecision } from '../../src/log/narrate';
import { buildPrompt } from '../../src/routes/play/prompt';
import { PlayView } from '../../src/routes/play/PlayView';
import { stepLabel } from '../../src/routes/play/step-panel';
import { ActionSchema } from '../../src/routes/replay/log-schema';
import { clearPreferences } from '../support/preferences';

afterEach(cleanup);
afterEach(clearPreferences);

const LAND = parseCard({
  id: 'test-entry-land',
  name: 'Hidden Basin',
  kind: 'land',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  producesMana: ['U'],
  entryReplacement: { kind: 'sacrificeTwoUntappedLandsOrGraveyard' },
});
const NAMES = ['You', 'Bot'] as const;

function stopped(count = 3): GameState {
  const start = scenario({
    hands: [[LAND], []],
    battlefield: BASIC_LANDS.slice(0, count).map((card) => ({ card, controller: 0 as const })),
  }).state;
  return reduce(start, { type: 'playLand', player: 0, oid: start.players[0].hand[0]! }).state;
}

function decision(state: GameState) {
  const next = pendingDecision(state);
  if (next?.kind !== 'entryLandSacrifice') throw new Error('No entry payment');
  return next;
}

function played(state: GameState) {
  const pending = decision(state);
  const session: GameSession = {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    pending,
    events: [],
    choices: [],
    result: null,
    decisions: 0,
    beat: null,
    committed: null,
  };
  const onChoose = vi.fn();
  const { container } = render(h(PlayView, { session, viewer: pending.player, names: NAMES, onChoose }));
  return { pending, onChoose, container };
}

describe('a land asks for payment before entering', () => {
  it('names each distinct payer pair and the direct-to-graveyard alternative', () => {
    const state = stopped();
    const pending = decision(state);
    const prompt = buildPrompt(state, pending, NAMES);
    expect(prompt.headline).toBe('Sacrifice two untapped lands or decline');
    const labels = prompt.choices.map((choice) => choice.label);
    expect(labels).toContain(
      'Sacrifice your Plains and your Island to put Hidden Basin onto the battlefield',
    );
    expect(labels).toContain('Sacrifice your Plains and your Swamp to put Hidden Basin onto the battlefield');
    expect(labels).toContain("Put Hidden Basin into its owner's graveyard without entering");
    expect(new Set(labels).size).toBe(labels.length);
    const action = pending.options.find(
      (one) => one.type === 'chooseEntryLandSacrifice' && one.sacrifices !== null,
    )!;
    const names = {
      player: (id: 0 | 1) => NAMES[id],
      card: () => LAND.name,
      target: (oid: string) => `payer ${oid}`,
    };
    expect(describeAction(action, names)).toContain(
      `sacrifice payer ${state.battlefield[0]} and payer ${state.battlefield[1]}`,
    );
    expect(describeDecision(pending, names)).toContain('before a land enters');
  });

  it('walks two payers without submitting before explicit confirmation', () => {
    const state = stopped();
    const { pending, onChoose, container } = played(state);
    const panel = () => within(screen.getByRole('group', { name: stepLabel('Choose entry payment') }));
    const face = (index: number) =>
      (
        container as unknown as { querySelector(selector: string): Parameters<typeof fireEvent.click>[0] }
      ).querySelector(`[data-permanent-key="${state.battlefield[index]}"] button.mtg-card`);
    fireEvent.click(panel().getByRole('button', { name: 'Sacrifice two untapped lands' }));
    fireEvent.click(face(0));
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.click(face(2));
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.click(panel().getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledTimes(1);
    const action = pending.options[onChoose.mock.calls[0]?.[0] as number]!;
    expect(action).toMatchObject({ sacrifices: [state.battlefield[0], state.battlefield[2]] });
    expect(validateAction(state, action)).toBeNull();
    const paid = reduce(state, action);
    expect(paid.state.battlefield).toContain(pending.oid);
    expect(paid.state.players[0].graveyard).toEqual([state.battlefield[0], state.battlefield[2]]);
    expect(validateAction(paid.state, action)).not.toBeNull();
  });

  it.each([1, 3])('can decline with %s eligible lands without ever entering', (count) => {
    const state = stopped(count);
    const pending = decision(state);
    const decline = pending.options.find(
      (one) => one.type === 'chooseEntryLandSacrifice' && one.sacrifices === null,
    )!;
    expect(buildPrompt(state, pending, NAMES).choices.map((one) => one.label)).toContain(
      "Put Hidden Basin into its owner's graveyard without entering",
    );
    const result = reduce(state, decline);
    expect(result.state.battlefield).toEqual(state.battlefield);
    expect(result.state.players[0].graveyard).toContain(pending.oid);
    expect(
      result.events.some((event) => event.type === 'permanentEntered' && event.oid === pending.oid),
    ).toBe(false);
  });

  it('names borrowed payers by current control, not ownership, and pays their owners', () => {
    const start = scenario({ active: 1, hands: [[LAND, ...BASIC_LANDS.slice(0, 2)], []] }).state;
    const [incoming, ...lands] = start.players[0].hand;
    let trace = beginTrace(start);
    for (const oid of lands) trace = moveObject(trace, oid, 'battlefield');
    const controlled: GameState = {
      ...trace.state,
      continuous: lands.map((oid, index) => ({
        id: `borrow-${index}`,
        timestamp: index + 1,
        sourceOid: oid,
        duration: 'permanent',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: 1,
      })),
    };
    const state = moveObject(beginTrace(controlled), incoming!, 'battlefield', { controller: 1 }).state;
    const pending = decision(state);
    const labels = buildPrompt(state, pending, NAMES).choices.map((one) => one.label);
    expect(labels).toContain(
      "Sacrifice Bot's Plains and Bot's Island to put Hidden Basin onto the battlefield",
    );
    const pay = pending.options.find(
      (one) => one.type === 'chooseEntryLandSacrifice' && one.sacrifices !== null,
    )!;
    const paid = reduce(state, pay);
    expect(paid.state.players[0].graveyard).toEqual(lands);
    expect(paid.state.players[1].graveyard).toEqual([]);
  });

  it('round-trips the exact replay action and refuses malformed or duplicate pairs', () => {
    const pending = decision(stopped());
    for (const action of pending.options) expect(ActionSchema.parse(action)).toEqual(action);
    const action = pending.options.find((one) => one.type === 'chooseEntryLandSacrifice')!;
    for (const sacrifices of [[], ['o1'], ['o1', 'o1'], ['o1', 'o2', 'o3'], [1, 2]]) {
      expect(ActionSchema.safeParse({ ...action, sacrifices }).success).toBe(false);
    }
  });
});
