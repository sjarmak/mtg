import { assertNever } from '@mtg/dsl';
import type { PlayerScope } from '@mtg/dsl';
import type { PlayerId } from './ids';
import type { GameState } from './state';
import { apnapOrder } from './state';

/**
 * The seats a player sweep names, in the order they act.
 *
 * A `switch` over the vocabulary rather than a direct call, for the reason
 * every other table in this file is total: `PLAYER_SCOPES` grew its second
 * member the day a card said "each opponent" (Liliana's Specter, M11 104), and
 * this stopped compiling then rather than silently dealing that card every
 * player's cards.
 *
 * Both arms walk APNAP (CR 101.4) rather than seat order, and `eachOpponent`
 * filters that order rather than calling `opponentOf`: the two agree at two
 * seats and only one of them keeps agreeing at three, and the order is what a
 * replay depends on — two players drawing off their own libraries is two draws
 * against one RNG stream.
 *
 * Exported because the two discards are performed by the interruptible
 * resolution runner rather than by `EFFECT_EXECUTION.apply` (`scry.ts`), and a
 * second derivation of "which seats" there would be a second chance for the
 * printed line and the performed one to disagree.
 *
 * Exported from this module and not from the package, unlike `opponentOf`
 * beside it, on purpose (mtg-lab issue 228): a caller outside the kernel names
 * a `PlayerScope` and the kernel decides which seats that is, so no consumer
 * has a reason to derive the seats itself. `opponentOf` answers a question
 * about the table that the UI and the bots ask on their own.
 */
export function playersInSweep(
  state: GameState,
  scope: PlayerScope,
  controller: PlayerId,
): readonly PlayerId[] {
  switch (scope) {
    case 'eachPlayer':
      return apnapOrder(state);
    case 'eachOpponent':
      return apnapOrder(state).filter((player) => player !== controller);
    default:
      return assertNever(scope, 'playersInSweep');
  }
}
