/**
 * Mana that the pass would throw away.
 *
 * The seat's pool is drawn beside its life (`../../board/PlayerStatus.ts`), and
 * nothing said that pressing the pass would empty it. Mana leaves the pool when
 * a step ends (the kernel's `enterStep` empties every pool), so a player who
 * tapped a land for a spell they then decided against, or floated mana for an
 * ability and forgot it, loses that mana on the press with no sign that it was
 * about to happen.
 *
 * `./land-drop.ts` set the rule for this kind of mark and this file keeps it: a
 * sentence and a keyline on the pass, never a confirm and never a disabled
 * pass. Holding mana open to the end of a step is usually a mistake and
 * sometimes not, and the surface does not know which.
 *
 * # When the press ends the step
 *
 * A pass over an empty stack moves the step on once every seat has passed; a
 * pass over an object resolves the top of the stack instead and the step, and
 * the pool, carry on. So the mark is drawn only over an empty stack, at a
 * priority whose enumeration holds a pass, for the seat being asked. The pool
 * is read off `GameState`, never recounted from anything the board drew.
 */
import type { Decision, GameState } from '@mtg/kernel';
import { passIndex } from '@mtg/kernel';

/** The accessible name of the region the note is announced in. */
export const FLOATING_MANA_LABEL = 'Floating mana';

/** How much mana the asked seat would lose if the pass ended the step now; zero otherwise. */
export function manaThePassEmpties(state: GameState, decision: Decision | null): number {
  if (decision === null || decision.kind !== 'priority') return 0;
  if (passIndex(decision) === null || state.stack.length > 0) return 0;
  const pool = state.players[decision.player].pool;
  return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
}

/**
 * What the foot says about the floating pool, or null when the pass would empty
 * nothing. A statement about the position, worded like the land-drop note.
 */
export function floatingManaNote(state: GameState, decision: Decision | null): string | null {
  const count = manaThePassEmpties(state, decision);
  if (count === 0) return null;
  return `${String(count)} mana floating, and passing empties the pool`;
}
