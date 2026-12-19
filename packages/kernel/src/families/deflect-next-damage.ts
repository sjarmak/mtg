import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { tryObject } from '../zones';

/** CR 615.1 / 615.7: register turn-scoped deflect-next-damage shield (Deflecting Palm). */
export const deflectNextDamageExecution = {
  preventNextDamageFromChosenSourceToYouAndRetaliate: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const existing = ctx.trace.state.turn.deflectNextDamageShields ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          deflectNextDamageShields: [
            ...existing,
            { player: ctx.controller, sourceOid: ctx.sourceOid, sourceCard },
          ],
        },
      });
    },
  },
} satisfies {
  readonly preventNextDamageFromChosenSourceToYouAndRetaliate: EffectExecution<'preventNextDamageFromChosenSourceToYouAndRetaliate'>;
};
