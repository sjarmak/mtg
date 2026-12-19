import type { Card } from '@mtg/dsl';
import { eventsOfType, reduce, scenario, type GameState, type PlayerId } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { sorcery } from './cards';
import { handOidOf } from './helpers';

function setter(amount: number): Card {
  return sorcery(
    `Set To ${String(amount)}`,
    [{ kind: 'setPlayerLifeTotal', amount, target: { kind: 'targetPlayer' } }],
    {},
  );
}

function cast(state: GameState, name: string, target: PlayerId) {
  const spell = handOidOf(state, 0, name);
  const put = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: spell,
    targets: [{ kind: 'player', player: target }],
  });
  const first = reduce(put.state, { type: 'passPriority', player: 0 });
  const second = reduce(first.state, { type: 'passPriority', player: 1 });
  return { state: second.state, events: [...put.events, ...first.events, ...second.events] };
}

function withLife(state: GameState, player: PlayerId, life: number): GameState {
  return {
    ...state,
    players: state.players.map((p, index) =>
      index === player ? { ...p, life } : p,
    ) as unknown as GameState['players'],
  };
}

describe('a targeted life total becomes N (CR 118.5)', () => {
  it('takes the targeted player down to the number by losing the difference, and leaves the other player alone', () => {
    const start = scenario({ hands: [[setter(1)], []] }).state;
    const done = cast(start, 'Set To 1', 1);
    expect(done.state.players.map((p) => p.life)).toEqual([20, 1]);
    expect(eventsOfType(done.events, 'lifeChanged')).toEqual([
      expect.objectContaining({ player: 1, delta: -19, life: 1, reason: 'lifeLoss' }),
    ]);
  });

  it('raises a lower total by gaining the difference', () => {
    const start = withLife(scenario({ hands: [[setter(10)], []] }).state, 1, 4);
    const done = cast(start, 'Set To 10', 1);
    expect(done.state.players[1].life).toBe(10);
    expect(eventsOfType(done.events, 'lifeChanged')).toEqual([
      expect.objectContaining({ player: 1, delta: 6, reason: 'gainLife' }),
    ]);
  });

  it('changes nothing when the total already is the number', () => {
    const start = withLife(scenario({ hands: [[setter(1)], []] }).state, 1, 1);
    const done = cast(start, 'Set To 1', 1);
    expect(done.state.players[1].life).toBe(1);
    expect(eventsOfType(done.events, 'lifeChanged')).toEqual([]);
  });

  it('can target its own controller', () => {
    const done = cast(scenario({ hands: [[setter(7)], []] }).state, 'Set To 7', 0);
    expect(done.state.players.map((p) => p.life)).toEqual([7, 20]);
  });
});
