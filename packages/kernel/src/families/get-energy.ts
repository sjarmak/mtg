import type { EffectExecution } from '../effects';
import { givePlayerCounters } from '../player-counters';

export const getEnergyExecution = {
  getEnergy: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const amount = ctx.number(effect.amount);
      if (amount <= 0) return ctx.trace;
      return givePlayerCounters(ctx.trace, ctx.controller, 'energy', amount, ctx.sourceOid);
    },
  },
} satisfies { readonly getEnergy: EffectExecution<'getEnergy'> };
