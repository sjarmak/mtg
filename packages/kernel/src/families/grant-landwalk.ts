import { onlyObject } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { withState } from '../trace';
import { tryObject } from '../zones';

/** CR 702.14 / Layer 6: grants a basic landwalk keyword ability until end of turn. */
export const grantLandwalkExecution = {
  grantLandwalkUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const isSelf =
        effect.target.kind === 'selfCreature' ||
        effect.target.kind === 'selfPermanent' ||
        effect.target.kind === 'noTarget';
      const targetOid = isSelf
        ? ctx.sourceOid
        : ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : undefined;
      if (targetOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (
        (effect.target.kind === 'selfCreature' || effect.target.kind === 'selfPermanent') &&
        ctx.sourceBattlefieldIncarnation !== undefined &&
        (obj.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation
      ) {
        return ctx.trace;
      }
      let state = ctx.trace.state;
      let nextId = state.nextId;
      const added = [...state.continuous];
      if (effect.power !== undefined && effect.toughness !== undefined) {
        const ptTs = nextId++;
        added.push({
          id: continuousEffectId(ptTs),
          timestamp: ptTs,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          kind: 'ptMod',
          layer: '7c',
          power: effect.power,
          toughness: effect.toughness,
        });
      }
      const timestamp = nextId++;
      added.push({
        id: continuousEffectId(timestamp),
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'landwalk', landType: effect.landType }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
      state = { ...state, nextId, continuous: added };
      return withState(ctx.trace, state);
    },
  },
} satisfies {
  readonly grantLandwalkUntilEndOfTurn: EffectExecution<'grantLandwalkUntilEndOfTurn'>;
};
