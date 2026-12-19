/**
 * CR 724: The Monarch designation.
 *
 * Pure leaf helpers for querying and transferring the monarch designation.
 * Kept in its own leaf module so both `damage.ts` (combat-damage stealing) and
 * `families/pareto23c-tokens-monarch.ts` (effect execution + end-step draw hook)
 * share one owner without forming a module cycle.
 */
import type { PlayerId } from './ids';
import type { GameState, PlayerState } from './state';
import { emit, withState, type Trace } from './trace';
import { moveObject, tryObject } from './zones';

/** CR 724.1: Returns the seat that is currently the monarch, or `null` if nobody is. */
export function monarchOf(state: GameState): PlayerId | null {
  return state.monarch ?? null;
}

/** CR 724.1: True iff `player` is currently the monarch. */
export function isMonarch(state: GameState, player: PlayerId): boolean {
  return state.monarch === player;
}

function withMonarchOnPlayers(
  players: readonly [PlayerState, PlayerState],
  monarch: PlayerId,
): readonly [PlayerState, PlayerState] {
  const update = (seat: PlayerState): PlayerState => {
    if (seat.id === monarch) {
      return seat.isMonarch === true ? seat : { ...seat, isMonarch: true };
    }
    if (seat.isMonarch === undefined) return seat;
    const { isMonarch: _cleared, ...rest } = seat;
    return rest;
  };
  return [update(players[0]), update(players[1])];
}

/**
 * CR 724.1 / CR 724.3: Makes `player` the monarch.
 *
 * - If `player` is already the monarch, nothing happens (CR 724.3).
 * - Otherwise updates `state.monarch` and `PlayerState.isMonarch`, emits
 *   `monarchChanged`, and returns any permanents exiled "until an opponent
 *   becomes the monarch" whose exiling controller is not `player` (Palace Jailer).
 */
export function becomeMonarch(trace: Trace, player: PlayerId): Trace {
  const previous = trace.state.monarch ?? null;
  if (previous === player) return trace;
  const nextPlayers = withMonarchOnPlayers(trace.state.players, player);
  let current = emit(
    withState(trace, {
      ...trace.state,
      players: nextPlayers,
      monarch: player,
    }),
    { type: 'monarchChanged', player, previous },
  );

  const pendingReturns = current.state.exiledUntilOpponentBecomesMonarch;
  if (pendingReturns !== undefined && pendingReturns.length > 0) {
    const returning = pendingReturns.filter((entry) => entry.controller !== player);
    if (returning.length > 0) {
      const remaining = pendingReturns.filter((entry) => entry.controller === player);
      if (remaining.length > 0) {
        current = withState(current, {
          ...current.state,
          exiledUntilOpponentBecomesMonarch: remaining,
        });
      } else {
        const { exiledUntilOpponentBecomesMonarch: _cleared, ...restState } = current.state;
        current = withState(current, restState);
      }
      for (const entry of returning) {
        const obj = tryObject(current.state, entry.oid);
        if (obj?.zone === 'exile' && (obj.incarnation ?? 0) === entry.incarnation) {
          current = moveObject(current, entry.oid, 'battlefield', { controller: obj.owner });
        }
      }
    }
  }
  return current;
}
