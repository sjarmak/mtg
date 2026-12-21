import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { creature, lands, PLAINS } from './cards';

const MENTOR = parseCard({
  kind: 'creature',
  id: 'tst-mentor-of-the-meek',
  name: 'Mentor of the Meek',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 32 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  subtypes: ['Human', 'Soldier'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'enters',
        subject: { controller: 'you', other: true, filter: { cardTypes: ['creature'], maxPower: 2 } },
      },
      optional: true,
      optionalControllerPayment: { cost: { generic: 1 } },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
} as unknown as CardInput);

function castCreature(power: number, caster: PlayerId, answer: boolean): GameState {
  const bear = creature('Entering Creature', power, power);
  const start = scenario({
    active: caster,
    battlefield: [
      ...lands(PLAINS, 3).map((card) => ({ card, controller: caster })),
      { card: MENTOR, controller: 0 },
    ],
    hands: caster === 0 ? [[bear], []] : [[], [bear]],
  }).state;
  let state = reduce(
    start,
    legalActions(start).find((action) => action.type === 'castSpell')!,
  ).state;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) break;
    if (decision.kind === 'optionalTrigger') {
      state = reduce(
        state,
        legalActions(state).find((action) => 'accept' in action && action.accept === answer)!,
      ).state;
    } else if (decision.kind === 'priority') {
      state = reduceAll(state, [{ type: 'passPriority', player: decision.player }]).state;
      if (state.stack.length === 0) break;
    } else break;
  }
  return state;
}

describe('Mentor of the Meek', () => {
  it('draws a card when a power 2 creature enters under its controller and the {1} is paid', () => {
    const state = castCreature(2, 0, true);
    expect(state.players[0].hand).toHaveLength(1);
    expect(state.players[0].library.length).toBe(castCreature(2, 0, false).players[0].library.length - 1);
  });

  it('draws nothing when the controller declines to pay', () => {
    expect(castCreature(2, 0, false).players[0].hand).toHaveLength(0);
  });

  it('does not trigger for a power 3 creature', () => {
    const state = castCreature(3, 0, true);
    expect(state.players[0].hand).toHaveLength(0);
    expect(state.players[0].library.length).toBe(castCreature(2, 0, false).players[0].library.length);
  });

  it("does not trigger for a power 1 creature entering under an opponent's control", () => {
    const state = castCreature(1, 1, true);
    expect(state.players[0].hand).toHaveLength(0);
    expect(state.players[0].library.length).toBe(castCreature(2, 0, false).players[0].library.length);
  });
});
