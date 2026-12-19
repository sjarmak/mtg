import type { EffectExecution } from '../effects';
import { destroyPermanent } from '../destruction';
import { createToken, tryObject } from '../zones';

export const destroyIfCounterCreateTokenExecution = {
  destroyTargetIfCounterCreateToken: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const before = tryObject(ctx.trace.state, ctx.target.oid);
      if (before === undefined || before.zone !== 'battlefield') return ctx.trace;
      const hadCounter = (before.counters[effect.counter] ?? 0) > 0;
      const destroyed = destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      if (!hadCounter) return destroyed;
      return createToken(destroyed, ctx.controller, effect.token);
    },
  },
} satisfies {
  readonly destroyTargetIfCounterCreateToken: EffectExecution<'destroyTargetIfCounterCreateToken'>;
};
