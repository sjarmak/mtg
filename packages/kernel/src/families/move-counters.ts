import { counterCount } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { controllerOf } from '../layers';
import { creaturesControlledBy, tryObject } from '../zones';

/** Rows for `EFFECT_EXECUTION`. */
export const moveCountersExecution = {
  moveCounters: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      if (effect.from === 'selfCreature') {
        const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
        if (sourceObj?.zone !== 'battlefield') return ctx.trace;
        const available = counterCount(sourceObj.counters, effect.counter);
        const amount = effect.count === 'anyNumber' ? available : Math.min(available, effect.count);
        if (amount <= 0) return ctx.trace;
        const removed = removeCounters(ctx.trace, ctx.sourceOid, effect.counter, amount);
        return placeCounters(removed.trace, targetOid, effect.counter, removed.removed);
      }
      // Bioshift: move counters from target creature onto another controlled creature of same controller.
      const sourceObj = tryObject(ctx.trace.state, targetOid);
      if (sourceObj?.zone !== 'battlefield') return ctx.trace;
      const available = counterCount(sourceObj.counters, effect.counter);
      if (available <= 0) return ctx.trace;
      const hostController = controllerOf(ctx.trace.state, targetOid);
      const recipient = creaturesControlledBy(ctx.trace.state, hostController).find(
        (c) => c.oid !== targetOid,
      );
      if (recipient === undefined) return ctx.trace;
      const amount = effect.count === 'anyNumber' ? available : Math.min(available, effect.count);
      const removed = removeCounters(ctx.trace, targetOid, effect.counter, amount);
      return placeCounters(removed.trace, recipient.oid, effect.counter, removed.removed);
    },
  },
} satisfies { readonly moveCounters: EffectExecution<'moveCounters'> };
