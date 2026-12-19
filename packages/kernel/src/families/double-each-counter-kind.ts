import { COUNTER_KINDS } from '@mtg/dsl';
import { counterCount } from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { tryObject } from '../zones';

/**
 * CR 122.1 / 701.9e: double the number of each kind of counter on a target
 * permanent by placing that many additional counters of each kind present,
 * routing through `placeCounters` so CR 614 replacements and `countersPlaced`
 * triggers apply faithfully.
 */
export const doubleEachCounterKindExecution = {
  doubleEachCounterKind: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const members = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      let current = ctx.trace;
      for (const member of members) {
        if (member.kind !== 'permanent') continue;
        const oid = member.oid;
        const target = tryObject(current.state, oid);
        if (target?.zone !== 'battlefield') continue;
        const kinds = effect.counter !== undefined ? [effect.counter] : COUNTER_KINDS;
        const snapshot = kinds
          .map((kind) => [kind, counterCount(target.counters, kind)] as const)
          .filter(([, count]) => count > 0);
        for (const [kind, count] of snapshot) {
          current = placeCounters(current, oid, kind, count, ctx.controller);
        }
      }
      return current;
    },
  },
} satisfies { readonly doubleEachCounterKind: EffectExecution<'doubleEachCounterKind'> };
