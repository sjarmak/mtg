import type { EffectExecution } from '../effects';
import { destroyPermanent } from '../destruction';
import { controllerOf, hasCardType, powerOf, toughnessOf } from '../layers';

/** CR 608.2d: choose up to one creature (best controlled creature if any) and destroy the rest (Duneblast). */
export const chooseUpToOneDestroyRestExecution = {
  chooseUpToOneCreatureDestroyRest: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const state = ctx.trace.state;
      const creatures = state.battlefield.filter((oid) => hasCardType(state, oid, 'creature'));
      const own = creatures
        .filter((oid) => controllerOf(state, oid) === ctx.controller)
        .sort(
          (a, b) =>
            ((powerOf(state, b) ?? 0) + (toughnessOf(state, b) ?? 0)) -
            ((powerOf(state, a) ?? 0) + (toughnessOf(state, a) ?? 0)),
        );
      const kept = own[0];
      return creatures
        .filter((oid) => oid !== kept)
        .reduce((current, oid) => destroyPermanent(current, oid, 'destroyEffect'), ctx.trace);
    },
  },
} satisfies { readonly chooseUpToOneCreatureDestroyRest: EffectExecution<'chooseUpToOneCreatureDestroyRest'> };
