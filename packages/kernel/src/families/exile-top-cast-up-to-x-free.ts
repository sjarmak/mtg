import { cardManaValue, printedCardTypes } from '@mtg/dsl';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { getObject, moveObject } from '../zones';

/** CR 701.10 / 118.9: target opponent exiles top X cards; controller may cast spells with MV <= X free (Villainous Wealth). */
export const exileTopCastUpToXFreeExecution = {
  exileTopLibraryCastUpToXFree: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const top = ctx.trace.state.players[ctx.target.player].library.slice(0, x);
      let current = ctx.trace;
      const castable: typeof top = [];
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        const obj = getObject(current.state, oid);
        if (
          obj.zone === 'exile' &&
          !printedCardTypes(obj.card).includes('land') &&
          cardManaValue(obj.card) <= x
        ) {
          castable.push(oid);
        }
      }
      return castable.length === 0 ? current : grantExileCastsThisTurn(current, ctx.controller, castable);
    },
  },
} satisfies {
  readonly exileTopLibraryCastUpToXFree: EffectExecution<'exileTopLibraryCastUpToXFree'>;
};
