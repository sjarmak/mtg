import { tryObject } from '../zones';
import type { EffectExecution } from '../effects';
import { withState } from '../trace';

/** CR 603.7a/c: registers a turn-scoped life-gain -> opponent-life-loss delayed trigger (Vizkopa Guildmage). */
export const delayedLifeGainLossExecution = {
  thisTurnOnLifeGainOpponentsLose: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const existing = ctx.trace.state.turn.lifeGainLossListeners ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          lifeGainLossListeners: [
            ...existing,
            { player: ctx.controller, sourceOid: ctx.sourceOid, sourceCard },
          ],
        },
      });
    },
  },
} satisfies { readonly thisTurnOnLifeGainOpponentsLose: EffectExecution<'thisTurnOnLifeGainOpponentsLose'> };
