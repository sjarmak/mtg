import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { moveObject, tryObject } from '../zones';

/** CR 508.4 / 603.7: exile source and schedule tapped-and-attacking return at controller's next declare attackers step (Meandering Towershell). */
export const exileSelfReturnAttackingExecution = {
  exileSelfReturnAttackingNextTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const exiled = moveObject(ctx.trace, ctx.sourceOid, 'exile');
      const after = tryObject(exiled.state, ctx.sourceOid);
      if (after === undefined || after.zone !== 'exile') return exiled;
      return withState(exiled, {
        ...exiled.state,
        delayedAttackReturns: [
          ...(exiled.state.delayedAttackReturns ?? []),
          {
            oid: ctx.sourceOid,
            incarnation: after.incarnation ?? 0,
            controller: ctx.controller,
            afterTurn: exiled.state.turn.number,
          },
        ],
      });
    },
  },
} satisfies {
  readonly exileSelfReturnAttackingNextTurn: EffectExecution<'exileSelfReturnAttackingNextTurn'>;
};
