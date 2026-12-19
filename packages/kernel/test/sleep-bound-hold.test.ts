import { describe, expect, it } from 'vitest';
import {
  controllerOf,
  lookupObject,
  pendingDecision,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type Target,
} from '@mtg/kernel';
import { creature, PLAINS, sorcery } from './cards';
import { oidOf } from './helpers';

const SLEEP = (binding: boolean) =>
  sorcery(
    binding ? 'Bound Sleep' : 'Controller Sleep',
    [
      {
        kind: 'tapPermanent',
        target: { kind: 'targetPlayer' },
        scope: 'creaturesThatPlayerControls',
        doesNotUntap: true,
        ...(binding ? { printedStasisController: 'thatPlayer' as const } : {}),
      },
    ],
    { W: 1 },
  );
const STEAL = sorcery('Permanent Steal', [{ kind: 'gainControl', target: { kind: 'targetCreature' } }], {
  generic: 1,
  W: 1,
});

function castAndResolve(state: GameState, target: Target): GameState {
  const cast = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: playerOf(state, 0).hand[0] ?? '',
    targets: [target],
  });
  return reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
}

function advanceUntil(start: GameState, done: (state: GameState) => boolean): GameState {
  let state = start;
  for (let guard = 0; guard < 600 && !done(state); guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) throw new Error('the game stopped asking before the turn arrived');
    const action = decision.options.find((option) => option.type === 'passPriority') ?? decision.options[0];
    if (action === undefined) throw new Error('a decision offered nothing');
    state = reduce(state, action).state;
  }
  return state;
}

function afterSleepAndSteal(binding: boolean): { state: GameState; victim: string } {
  const start = scenario({
    battlefield: [
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: creature('Napping Bear', 2, 2), controller: 1 },
    ],
    hands: [[SLEEP(binding), STEAL], []],
  }).state;
  const victim = oidOf(start, 'Napping Bear');
  const slept = castAndResolve(start, { kind: 'player', player: 1 });
  expect(lookupObject(slept.objects, victim)?.tapped).toBe(true);
  const stolen = castAndResolve(slept, { kind: 'permanent', oid: victim });
  expect(controllerOf(stolen, victim)).toBe(0);
  const turn = stolen.turn.number;
  const upkeep = advanceUntil(
    stolen,
    (state) => state.turn.number > turn + 1 && state.turn.active === 0 && state.turn.step === 'upkeep',
  );
  return { state: upkeep, victim };
}

describe('"don\'t untap during that player\'s next untap step" on a creature that changes controller', () => {
  it("is spent by the targeted player's step, so the new controller untaps it normally (CR 502.3, 611.2c)", () => {
    const { state, victim } = afterSleepAndSteal(true);
    expect(lookupObject(state.objects, victim)?.tapped).toBe(false);
  });

  it("keeps holding for its controller's next untap step when printed that way", () => {
    const { state, victim } = afterSleepAndSteal(false);
    expect(lookupObject(state.objects, victim)?.tapped).toBe(true);
  });
});
