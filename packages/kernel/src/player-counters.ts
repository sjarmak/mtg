/**
 * Immutable player counter gains/spends (poison and energy counters, CR 122.1)
 * routed through CR 614 player-counter replacement effects (e.g., Winding Constrictor).
 */
import type { ObjectId, PlayerId } from './ids';
import { applyReplacements } from './replacement';
import { staticPlayerRuleApplies } from './player-rules';
import type { GameState } from './state';
import type { Trace } from './trace';
import { emit, updatePlayer, withState } from './trace';

export type PlayerCounterKind = 'poison' | 'energy';

/**
 * Give `count` poison or energy counters to `player`, running CR 614
 * `playerCounterPlacement` replacements first. Absent means 0 so non-counter
 * games keep byte-identical state fingerprints.
 */
export function givePlayerCounters(
  trace: Trace,
  player: PlayerId,
  counter: PlayerCounterKind,
  count: number,
  _by?: ObjectId,
): Trace {
  if (!Number.isInteger(count) || count <= 0) return trace;
  if (staticPlayerRuleApplies(trace.state, player, 'playersCantGetCounters')) return trace;
  if (counter === 'poison' && staticPlayerRuleApplies(trace.state, player, 'cantGetPoisonCounters')) {
    return trace;
  }
  const replacement = applyReplacements(trace.state, {
    kind: 'playerCounterPlacement',
    player,
    counter,
    count,
  });
  const event = replacement.event;
  if (event === null || event.kind !== 'playerCounterPlacement' || event.count <= 0) {
    return withState(trace, { ...trace.state, replacements: replacement.replacements });
  }
  const baseState: GameState = { ...trace.state, replacements: replacement.replacements };
  if (counter === 'poison') {
    return withState(
      trace,
      updatePlayer(baseState, player, (seat) => ({
        ...seat,
        poison: (seat.poison ?? 0) + event.count,
      })),
    );
  }
  const total = (baseState.players[player].energy ?? 0) + event.count;
  const updated = withState(
    trace,
    updatePlayer(baseState, player, (seat) => ({ ...seat, energy: total })),
  );
  return emit(updated, { type: 'energyChanged', player, delta: event.count, total });
}

/** Spend `count` energy counters from `player`, omitting `energy` when it drops to 0. */
export function spendEnergy(trace: Trace, player: PlayerId, count: number): Trace {
  if (!Number.isInteger(count) || count <= 0) return trace;
  if (staticPlayerRuleApplies(trace.state, player, 'playersCantGetCounters')) return trace;
  const available = trace.state.players[player].energy ?? 0;
  if (available < count) {
    throw new Error(
      `spendEnergy: player ${String(player)} has ${String(available)} energy, needs ${String(count)}`,
    );
  }
  const total = available - count;
  const updated = withState(
    trace,
    updatePlayer(trace.state, player, (seat) => {
      if (total > 0) return { ...seat, energy: total };
      const { energy: _spent, ...rest } = seat;
      return rest;
    }),
  );
  return emit(updated, { type: 'energyChanged', player, delta: -count, total });
}
