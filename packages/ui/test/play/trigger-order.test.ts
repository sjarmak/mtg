// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import { humanSeat, ownedDecision, pendingDecision, reduce, scenario } from '@mtg/kernel';
import type { Action, GameSession, GameState } from '@mtg/kernel';
import { PlayView } from '../../src/routes/play/PlayView';

afterEach(cleanup);

const ISLE = parseCard({
  kind: 'land',
  id: 'order-isle',
  name: 'Order Isle',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  subtypes: ['Island'],
  abilities: [],
} as never);

const DRIFTER: Card = parseCard({
  kind: 'creature',
  id: 'order-drifter',
  name: 'Order Drifter',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 4, U: 1 },
  colors: ['U'],
  subtypes: ['Elemental'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    },
  ],
  keywordAbilities: [{ kind: 'evoke', cost: { generic: 2, U: 1 } }],
} as never);

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

function orderingState(): GameState {
  let state = scenario({
    triggerOrderStops: [true, false],
    battlefield: Array.from({ length: 4 }, () => ({ card: ISLE, controller: 0 as const })),
    hands: [[DRIFTER], []],
  }).state;
  for (const oid of [...state.battlefield])
    state = step(state, { type: 'activateManaAbility', player: 0, oid, color: 'U' });
  const hand = state.players[0].hand[0];
  if (hand === undefined) throw new Error('no drifter in hand');
  state = step(state, { type: 'castSpell', player: 0, oid: hand, targets: [], castingCost: 'evoke' });
  state = step(state, { type: 'passPriority', player: 0 });
  state = step(state, { type: 'passPriority', player: 1 });
  if (pendingDecision(state)?.kind !== 'triggerOrder') throw new Error('no trigger order reached');
  return state;
}

function session(state: GameState): GameSession {
  const pending = ownedDecision(state);
  if (pending === null) throw new Error('nobody to ask');
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    events: [],
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

describe('a human answers the trigger order', () => {
  it('offers both triggers and answers with the one tapped', () => {
    const chosen: unknown[] = [];
    render(
      h(PlayView, {
        session: session(orderingState()),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: (choice: unknown) => chosen.push(choice),
      } as never),
    );
    const buttons = screen.getAllByRole('button', { name: /on the stack next/u });
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(buttons[1] as never);
    expect(chosen).toEqual([1]);
  });

  it('reaches the options by tapping the card that owns both triggers', () => {
    const chosen: unknown[] = [];
    render(
      h(PlayView, {
        session: session(orderingState()),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: (choice: unknown) => chosen.push(choice),
      } as never),
    );
    const card = screen.getAllByRole('button', {
      name: (name) => /Order Drifter/u.test(name) && !/on the stack next/u.test(name),
    })[0];
    expect(card).toBeDefined();
    fireEvent.click(card as never);
    const picker = screen.getByRole('group', { name: /^Moves for Order Drifter/u });
    expect(picker).not.toBeNull();
  });
});
