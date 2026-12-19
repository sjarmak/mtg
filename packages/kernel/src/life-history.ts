/** Turn-scoped facts derived at the authoritative life-total mutation seams. */
import type { PlayerId } from './ids';
import type { GameState } from './state';

export function recordLifeLostThisTurn(state: GameState, player: PlayerId, amount: number): GameState {
  if (amount <= 0) return state;
  const current = state.turn.lifeLostThisTurn;
  const lifeLostThisTurn =
    player === 0
      ? ([current[0] + amount, current[1]] as const)
      : ([current[0], current[1] + amount] as const);
  const nextTurn = { ...state.turn, lifeLostThisTurn };
  // CR 724.3: once during each of your turns, whenever an opponent loses life, if your speed is 1..3, increase it by 1.
  const active = state.turn.active;
  const activeSpeed = state.speed?.[active] ?? 0;
  if (
    player !== active &&
    activeSpeed >= 1 &&
    activeSpeed < 4 &&
    state.turn.speedIncreasedThisTurn?.[active] !== true
  ) {
    const prevSpeed = state.speed ?? ([0, 0] as const);
    const speed =
      active === 0
        ? ([Math.min(4, prevSpeed[0] + 1), prevSpeed[1]] as const)
        : ([prevSpeed[0], Math.min(4, prevSpeed[1] + 1)] as const);
    const prevInc = state.turn.speedIncreasedThisTurn ?? ([false, false] as const);
    const speedIncreasedThisTurn =
      active === 0 ? ([true, prevInc[1]] as const) : ([prevInc[0], true] as const);
    return { ...state, speed, turn: { ...nextTurn, speedIncreasedThisTurn } };
  }
  return { ...state, turn: nextTurn };
}

export function lifeLostByOpponentsThisTurn(state: GameState, controller: PlayerId): number {
  return state.turn.lifeLostThisTurn[controller === 0 ? 1 : 0];
}

export function recordLifeGainedThisTurn(state: GameState, player: PlayerId, amount: number): GameState {
  if (amount <= 0) return state;
  const current = state.turn.lifeGainedThisTurn ?? ([0, 0] as const);
  const lifeGainedThisTurn =
    player === 0
      ? ([current[0] + amount, current[1]] as const)
      : ([current[0], current[1] + amount] as const);
  return { ...state, turn: { ...state.turn, lifeGainedThisTurn } };
}

export function lifeGainedThisTurn(state: GameState, player: PlayerId): number {
  return (state.turn.lifeGainedThisTurn ?? [0, 0])[player];
}
