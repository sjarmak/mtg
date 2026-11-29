/**
 * The loot box roll: a d20 plus a printed bonus picks the box an achievement
 * pays, and a natural 1 pays popularity instead of a box.
 *
 * The playtester's rule (2026-11-25): roll when the box is earned. A total of 1–9 is
 * a Bronze Box, 10–19 a Silver Box and 20 or more a Gold Box. A natural 1 gives
 * no box and 1 popularity, whatever the bonus.
 *
 * The roll draws from `state.rng` only when it happens, and popularity is
 * written only when it is gained, so games that never roll replay exactly as
 * they did before this file existed. Creating the box token is the caller's
 * job: the printed trigger lives in the card language.
 */
import type { ObjectId, PlayerId } from './ids';
import { nextBelow } from './rng';
import type { PlayerState } from './state';
import { emit, updatePlayer, withState, type Trace } from './trace';

export type LootBoxTier = 'bronze' | 'silver' | 'gold';

const LOOT_BOX_DIE = 20;

/** Popularity this seat has, where an absent field means none. */
export function popularityOf(player: PlayerState): number {
  return player.popularity ?? 0;
}

/** The box a roll pays, or null for a natural 1. */
export function lootBoxTier(natural: number, bonus: number): LootBoxTier | null {
  if (natural === 1) return null;
  const total = natural + bonus;
  if (total >= 20) return 'gold';
  if (total >= 10) return 'silver';
  return 'bronze';
}

/** Raises a seat's popularity and records it. */
export function gainPopularity(trace: Trace, player: PlayerId, amount: number): Trace {
  const total = popularityOf(trace.state.players[player]) + amount;
  const state = updatePlayer(trace.state, player, (seat) => ({ ...seat, popularity: total }));
  return emit(withState(trace, state), { type: 'popularityGained', player, amount, total });
}

/** Rolls for the box `sourceOid`'s achievement earned, paying popularity on a natural 1. */
export function rollForLootBox(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  bonus: number,
): { readonly trace: Trace; readonly tier: LootBoxTier | null } {
  const [face, rng] = nextBelow(trace.state.rng, LOOT_BOX_DIE);
  const natural = face + 1;
  const rolled = emit(withState(trace, { ...trace.state, rng }), {
    type: 'dieRolled',
    player,
    sourceOid,
    sides: LOOT_BOX_DIE,
    natural,
    total: natural + bonus,
  });
  const tier = lootBoxTier(natural, bonus);
  return { trace: tier === null ? gainPopularity(rolled, player, 1) : rolled, tier };
}
