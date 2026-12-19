import type { EffectExecution } from '../effects';
import { withState } from '../trace';

export const mustBeBlockedByAllThisTurnExecution = {
  mustBeBlockedByAllThisTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'mustBeBlockedByAllThisTurn', sourceOid: ctx.sourceOid, subject: ctx.target.oid },
        ],
      });
    },
  },
} satisfies { readonly mustBeBlockedByAllThisTurn: EffectExecution<'mustBeBlockedByAllThisTurn'> };
