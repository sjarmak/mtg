import { objectFilter } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { controllerOf, isCreatureObject } from '../layers';
import { withState } from '../trace';

/**
 * CR 611.2c / Layer 4 + Layer 7b: locks in the creatures controlled by the
 * resolving controller at resolution; until end of turn they have base power
 * and toughness P/T and gain all creature types.
 */
export const setControlledCreaturesBasePtAndAllTypesExecution = {
  setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const power = ctx.number(effect.power);
      const toughness = ctx.number(effect.toughness);
      const locked = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && isCreatureObject(state, oid),
      );
      if (locked.length === 0) return ctx.trace;
      const affects = objectFilter({ oids: locked });
      const ts1 = state.nextId;
      const ts2 = ts1 + 1;
      return withState(ctx.trace, {
        ...state,
        nextId: ts2 + 1,
        continuous: [
          ...state.continuous,
          {
            id: continuousEffectId(ts1),
            timestamp: ts1,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects,
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: [],
            removeTypes: [],
            addSubtypes: [],
            addAllCreatureTypes: true,
            removeAllSubtypes: false,
          },
          {
            id: continuousEffectId(ts2),
            timestamp: ts2,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects,
            enabledWhile: null,
            kind: 'ptSet',
            layer: '7b',
            power,
            toughness,
          },
        ],
      });
    },
  },
} satisfies {
  readonly setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn: EffectExecution<'setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn'>;
};
