import type { EffectExecution } from '../effects';
import { withState } from '../trace';

export const mustBeBlockedByAllThisTurnExecution = {
  mustBeBlockedByAllThisTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const subject =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (subject === undefined) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'mustBeBlockedByAllThisTurn', sourceOid: ctx.sourceOid, subject },
        ],
      });
    },
  },
} satisfies { readonly mustBeBlockedByAllThisTurn: EffectExecution<'mustBeBlockedByAllThisTurn'> };
