import { onlyObject } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { characteristicsOf, controllerOf } from '../layers';
import { withState } from '../trace';
import { tryObject } from '../zones';

/**
 * CR 301.7b / CR 702.122a: animate the source Vehicle/permanent, a targeted Vehicle,
 * or all Vehicles you control into artifact creatures until end of turn without
 * changing printed subtypes or setting P/T (layer 7a applies printed Vehicle P/T).
 */
export const becomeArtifactCreatureExecution = {
  becomeArtifactCreatureUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const targets: ReturnType<typeof onlyObject>[] = [];
      if (effect.allVehiclesYouControl === true) {
        for (const oid of state.battlefield) {
          if (
            controllerOf(state, oid) === ctx.controller &&
            characteristicsOf(state, oid).subtypes.includes('Vehicle')
          ) {
            targets.push(onlyObject(oid));
          }
        }
      } else if (effect.target !== undefined) {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const target = tryObject(state, ctx.target.oid);
        if (target?.zone !== 'battlefield') return ctx.trace;
        targets.push(onlyObject(ctx.target.oid));
      } else {
        const source = tryObject(state, ctx.sourceOid);
        if (
          source?.zone !== 'battlefield' ||
          (ctx.sourceBattlefieldIncarnation !== undefined &&
            (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation)
        ) {
          return ctx.trace;
        }
        targets.push(onlyObject(ctx.sourceOid));
      }
      if (targets.length === 0) return ctx.trace;
      let nextId = state.nextId;
      const added = targets.map((affects) => {
        const timestamp = nextId++;
        return {
          id: continuousEffectId(timestamp),
          timestamp,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn' as const,
          affects,
          enabledWhile: null,
          kind: 'typeChange' as const,
          layer: '4' as const,
          addTypes: ['artifact', 'creature'] as const,
          removeTypes: [] as const,
          addSubtypes: [] as const,
          removeAllSubtypes: false,
        };
      });
      return withState(ctx.trace, {
        ...state,
        nextId,
        continuous: [...state.continuous, ...added],
      });
    },
  },
} satisfies {
  readonly becomeArtifactCreatureUntilEndOfTurn: EffectExecution<'becomeArtifactCreatureUntilEndOfTurn'>;
};
