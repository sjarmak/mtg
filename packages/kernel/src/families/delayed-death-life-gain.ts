import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { tryObject } from '../zones';

/** CR 603.7: turn-scoped listener gaining life whenever a creature dies this turn (Death Frenzy). */
export const delayedDeathLifeGainExecution = {
  thisTurnOnCreatureDeathGainLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const existing = ctx.trace.state.turn.creatureDeathLifeGainListeners ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          creatureDeathLifeGainListeners: [
            ...existing,
            { player: ctx.controller, amount: effect.amount, sourceOid: ctx.sourceOid, sourceCard },
          ],
        },
      });
    },
  },
} satisfies { readonly thisTurnOnCreatureDeathGainLife: EffectExecution<'thisTurnOnCreatureDeathGainLife'> };
