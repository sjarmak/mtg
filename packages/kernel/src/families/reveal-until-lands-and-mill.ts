import { printedCardTypes } from '@mtg/dsl';
import type { EffectExecution } from '../effects';
import { opponentOf, type PlayerId } from '../ids';
import { emit } from '../trace';
import { moveObject, tryObject } from '../zones';

function revealUntilLandsAndMillForPlayer(
  trace: Parameters<EffectExecution<'revealUntilLandsAndMill'>['apply']>[1]['trace'],
  player: PlayerId,
  targetLands: number,
) {
  if (targetLands <= 0) return trace;
  let current = trace;
  let landsFound = 0;
  const revealedOids: string[] = [];
  const library = [...current.state.players[player].library];
  for (const oid of library) {
    const obj = tryObject(current.state, oid);
    if (obj === undefined) continue;
    revealedOids.push(oid);
    if (printedCardTypes(obj.card).includes('land')) {
      landsFound += 1;
      if (landsFound >= targetLands) break;
    }
  }
  if (revealedOids.length > 0) {
    current = emit(current, { type: 'libraryTopRevealed', player, oids: revealedOids });
  }
  for (const oid of revealedOids) {
    current = moveObject(current, oid, 'graveyard');
  }
  return current;
}

/** Rows for `EFFECT_EXECUTION`. */
export const revealUntilLandsAndMillExecution = {
  revealUntilLandsAndMill: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetLands =
        typeof effect.landCount === 'number' ? effect.landCount : Math.max(0, ctx.number(effect.landCount));
      if (effect.eachOpponent === true) {
        return revealUntilLandsAndMillForPlayer(ctx.trace, opponentOf(ctx.controller), targetLands);
      }
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (targetPlayer === null) return ctx.trace;
      return revealUntilLandsAndMillForPlayer(ctx.trace, targetPlayer, targetLands);
    },
  },
} satisfies { readonly revealUntilLandsAndMill: EffectExecution<'revealUntilLandsAndMill'> };
