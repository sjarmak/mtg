import type { EffectExecution } from '../effects';
import { destroyPermanent } from '../destruction';
import { hasCardType } from '../layers';
import { tryObject } from '../zones';

/** CR 701.7 / 301.5 / 303.4: destroy all creatures and all permanents attached to creatures (End Hostilities). */
export const destroyCreaturesAndAttachedExecution = {
  destroyAllCreaturesAndAttached: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const state = ctx.trace.state;
      const creatures = new Set(
        state.battlefield.filter((oid) => hasCardType(state, oid, 'creature')),
      );
      const attached = state.battlefield.filter((oid) => {
        const host = tryObject(state, oid)?.attachedTo;
        return host !== undefined && creatures.has(host);
      });
      const toDestroy = [...creatures, ...attached];
      return toDestroy.reduce(
        (current, oid) => destroyPermanent(current, oid, 'destroyEffect'),
        ctx.trace,
      );
    },
  },
} satisfies { readonly destroyAllCreaturesAndAttached: EffectExecution<'destroyAllCreaturesAndAttached'> };
