import type { CounterKind } from '@mtg/dsl';
import { removeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { tryObject } from '../zones';

/** Rows for `EFFECT_EXECUTION`. */
export const removeCountersExecution = {
  removeCounters: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      if (effect.anyCounter === true) {
        const obj = tryObject(ctx.trace.state, targetOid);
        if (obj === undefined) return ctx.trace;
        const firstKind = (Object.entries(obj.counters) as [CounterKind, number][]).find(
          ([, count]) => count > 0,
        )?.[0];
        if (firstKind === undefined) return ctx.trace;
        return removeCounters(ctx.trace, targetOid, firstKind, ctx.number(effect.count)).trace;
      }
      return removeCounters(ctx.trace, targetOid, effect.counter!, ctx.number(effect.count)).trace;
    },
  },
} satisfies { readonly removeCounters: EffectExecution<'removeCounters'> };
