import type { EffectExecution } from '../effects';
import { opponentOf } from '../ids';
import { drawCards, moveObject } from '../zones';

/** Rows for `EFFECT_EXECUTION`. */
export const wheelDiscardAndDrawGreatestExecution = {
  wheelDiscardAndDrawGreatest: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const order = [ctx.controller, opponentOf(ctx.controller)] as const;
      let current = ctx.trace;
      let maxDiscarded = 0;
      for (const player of order) {
        const hand = [...current.state.players[player].hand];
        if (hand.length > maxDiscarded) maxDiscarded = hand.length;
        for (const oid of hand) {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      if (maxDiscarded <= 0) return current;
      for (const player of order) {
        current = drawCards(current, player, maxDiscarded);
      }
      return current;
    },
  },
} satisfies { readonly wheelDiscardAndDrawGreatest: EffectExecution<'wheelDiscardAndDrawGreatest'> };
