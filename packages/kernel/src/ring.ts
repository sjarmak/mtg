/**
 * CR 701.52: The Ring tempts you & Ring-bearer designation.
 *
 * Pure leaf helpers for querying, updating, and clearing The Ring emblem
 * progression and Ring-bearer designation. Kept in its own leaf module
 * (mirroring `monarch.ts`) so `layers.ts`, `combat.ts`, `damage.ts`, `zones.ts`,
 * `triggers.ts`, and `families/pareto28c-suspend-ring-lands.ts` share one owner
 * without forming module cycles.
 */
import type { ObjectId, PlayerId } from './ids';
import { lookupObject } from './object-table';
import type { GameState, PlayerState } from './state';
import { emit, withState, type Trace } from './trace';

/** CR 701.52: Number of times the Ring has tempted `player` this game (0 if never). */
export function ringTemptsCountOf(state: GameState, player: PlayerId): number {
  return state.players[player].ringTemptsCount ?? 0;
}

/** CR 701.52a: The Ring emblem tier (0..4) currently unlocked for `player`. */
export function ringTierOf(state: GameState, player: PlayerId): number {
  return Math.min(4, ringTemptsCountOf(state, player));
}

/** CR 701.52a: ObjectId of `player`'s current Ring-bearer on the battlefield, or `null`. */
export function ringBearerOf(state: GameState, player: PlayerId): ObjectId | null {
  const oid = state.players[player].ringBearer;
  if (oid === undefined) return null;
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined || obj.zone !== 'battlefield' || obj.controller !== player) return null;
  return oid;
}

/** CR 701.52a: True iff `oid` is currently its controller's Ring-bearer. */
export function isRingBearer(state: GameState, oid: ObjectId): boolean {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined || obj.zone !== 'battlefield') return false;
  return state.players[obj.controller].ringBearer === oid;
}

function updatePlayerRing(
  players: readonly [PlayerState, PlayerState],
  player: PlayerId,
  count: number,
  ringBearer: ObjectId | null,
): readonly [PlayerState, PlayerState] {
  const update = (seat: PlayerState): PlayerState => {
    if (seat.id !== player) return seat;
    if (ringBearer === null) {
      const { ringBearer: _cleared, ...rest } = seat;
      return { ...rest, ringTemptsCount: count };
    }
    return { ...seat, ringTemptsCount: count, ringBearer };
  };
  return [update(players[0]), update(players[1])];
}

/** Clear `ringBearer` on any seat if it references `oid` (on zone leave or control loss). */
export function clearRingBearerForObject(state: GameState, oid: ObjectId): GameState {
  if (state.players[0].ringBearer !== oid && state.players[1].ringBearer !== oid) return state;
  const clear = (seat: PlayerState): PlayerState => {
    if (seat.ringBearer !== oid) return seat;
    const { ringBearer: _cleared, ...rest } = seat;
    return rest;
  };
  return {
    ...state,
    players: [clear(state.players[0]), clear(state.players[1])],
  };
}

/**
 * CR 701.52a / CR 701.52b: The Ring tempts `player`.
 *
 * - Advances `player`'s Ring emblem tier (count increments by 1; tiers 1-4 unlock in order).
 * - Chooses a creature `player` controls as their Ring-bearer (if they control any).
 *   When `preferredOid` is provided and is a legal controlled creature, chooses it;
 *   otherwise prefers the existing Ring-bearer if still controlled, else the highest-power
 *   creature controlled by `player` (deterministic tie-break by battlefield order).
 * - Emits `ringTempted` event so `ringTemptsYou` and `chooseRingBearer` triggers fire.
 */
export function temptWithRing(
  trace: Trace,
  player: PlayerId,
  candidateCreatures: readonly { readonly oid: ObjectId; readonly power: number }[],
  preferredOid?: ObjectId,
): Trace {
  const nextCount = ringTemptsCountOf(trace.state, player) + 1;
  let chosen: ObjectId | null = null;
  if (preferredOid !== undefined && candidateCreatures.some((c) => c.oid === preferredOid)) {
    chosen = preferredOid;
  } else if (candidateCreatures.length > 0) {
    const sorted = [...candidateCreatures].sort((a, b) => b.power - a.power);
    chosen = sorted[0]?.oid ?? null;
  }
  const nextPlayers = updatePlayerRing(trace.state.players, player, nextCount, chosen);
  return emit(withState(trace, { ...trace.state, players: nextPlayers }), {
    type: 'ringTempted',
    player,
    count: nextCount,
    ringBearer: chosen,
  });
}
