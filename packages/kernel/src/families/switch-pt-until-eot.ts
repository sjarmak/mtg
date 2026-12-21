import { onlyObject, type PtSwitchEffect } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { withState } from '../trace';
import { tryObject } from '../zones';

/** CR 613.4e: register a Layer 7e power/toughness switch continuous effect until end of turn. */
export const switchPtUntilEotExecution = {
  switchPowerToughnessUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid =
        effect.target.kind === 'selfCreature' || effect.target.kind === 'noTarget'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (oid === undefined) return ctx.trace;
      const target = tryObject(ctx.trace.state, oid);
      if (target?.zone !== 'battlefield') return ctx.trace;
      const state = ctx.trace.state;
      const timestamp = state.nextId;
      const switched: PtSwitchEffect = {
        id: continuousEffectId(timestamp),
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'ptSwitch',
        layer: '7e',
      };
      return withState(ctx.trace, {
        ...state,
        nextId: timestamp + 1,
        continuous: [...state.continuous, switched],
      });
    },
  },
} satisfies {
  readonly switchPowerToughnessUntilEndOfTurn: EffectExecution<'switchPowerToughnessUntilEndOfTurn'>;
};
