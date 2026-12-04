/**
 * The reduction accumulator: a state plus the events produced getting there.
 *
 * Every internal kernel step has the shape `(Trace, ...args) => Trace`, which
 * keeps the whole engine composable and free of hidden mutation. The public
 * reducer is just `trace -> apply -> settle -> { state, events }`.
 */
import type { GameEvent } from './events';
import type { PlayerId } from './ids';
import type { GameObject, GameState, PlayerState } from './state';
import { withObjects } from './object-table';

export interface Trace {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly commanderRedirectAnswers?: readonly boolean[];
  /**
   * The immutable state at each event's emission, used only while one reduction
   * is settling. Optional so test probes that state a raw trace retain their
   * historical final-state fallback.
   */
  readonly eventStates?: readonly GameState[];
  /** Actual damage events grouped within one damage application, keyed by the first event index. */
  readonly damageBatches?: Readonly<Record<number, readonly Extract<GameEvent, { type: 'damageDealt' }>[]>>;
  /** Before-state for a battlefield departure, keyed by its event index. */
  readonly beforeDepartures?: Readonly<Record<number, GameState>>;
  /**
   * Event index ranges `[from, to)` whose battlefield departures are one
   * simultaneous event: a sweep, the state-based death pass, an edict over
   * several players, a cost that sacrifices several permanents. The kernel
   * moves the members one at a time, so this is how the trigger scan learns
   * that a source leaving inside the range still sees the others leave
   * (CR 603.10a, #365). Like `eventStates`, it lives only while one reduction
   * settles.
   */
  readonly departureCohorts?: readonly (readonly [number, number])[];
  /** Present during a simultaneous departure; returns wait until its last move. */
  readonly departureReturns?: NonNullable<GameObject['returnFromExileOnDeparture']>;
}

export function beginTrace(state: GameState): Trace {
  return { state, events: [], eventStates: [] };
}

export function emit(trace: Trace, ...events: readonly GameEvent[]): Trace {
  if (events.length === 0) return trace;
  const priorStates = trace.eventStates ?? trace.events.map(() => trace.state);
  return {
    ...trace,
    events: [...trace.events, ...events],
    eventStates: [...priorStates, ...events.map(() => trace.state)],
  };
}

export function withState(trace: Trace, state: GameState): Trace {
  return state === trace.state ? trace : { ...trace, state };
}

export function mapState(trace: Trace, fn: (state: GameState) => GameState): Trace {
  return withState(trace, fn(trace.state));
}

export function playerOf(state: GameState, player: PlayerId): PlayerState {
  return state.players[player];
}

export function updatePlayer(
  state: GameState,
  player: PlayerId,
  fn: (current: PlayerState) => PlayerState,
): GameState {
  const updated = fn(state.players[player]);
  const players: readonly [PlayerState, PlayerState] =
    player === 0 ? [updated, state.players[1]] : [state.players[0], updated];
  return { ...state, players };
}

export function putObject(state: GameState, object: GameObject): GameState {
  return { ...state, objects: withObjects(state.objects, { [object.oid]: object }) };
}
