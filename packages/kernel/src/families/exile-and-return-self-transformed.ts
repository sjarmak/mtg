import { hasTransformBackFace } from '@mtg/dsl';
import type { EffectExecution } from '../effects';
import { liveStaticConditionHolds } from '../live-static';
import { createToken, moveObject, tryObject } from '../zones';

/**
 * CR 712.14 / Magic Origins flip-walker resolution: exile the source
 * permanent if it is still the battlefield incarnation that triggered this
 * ability, then return it to the battlefield transformed under its owner's
 * control. Supports optional `onlyIf` gate and optional `ifYouDoCreateToken`.
 */
export const exileAndReturnSelfTransformedExecution = {
  exileAndReturnSelfTransformed: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        source?.zone !== 'battlefield' ||
        (ctx.sourceBattlefieldIncarnation !== undefined &&
          (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation)
      ) {
        return ctx.trace;
      }
      if (
        effect.onlyIf !== undefined &&
        !liveStaticConditionHolds(ctx.trace.state, effect.onlyIf.condition, ctx.sourceOid)
      ) {
        return ctx.trace;
      }
      if (!hasTransformBackFace(source.card)) return ctx.trace;
      const targetController = effect.underYourControl === true ? ctx.controller : source.owner;
      const exiled = moveObject(ctx.trace, ctx.sourceOid, 'exile');
      if (tryObject(exiled.state, ctx.sourceOid)?.zone !== 'exile') return exiled;
      const returned = moveObject(exiled, ctx.sourceOid, 'battlefield', {
        controller: targetController,
        transformed: true,
      });
      if (
        effect.ifYouDoCreateToken !== undefined &&
        tryObject(returned.state, ctx.sourceOid)?.zone === 'battlefield'
      ) {
        return createToken(returned, ctx.controller, effect.ifYouDoCreateToken);
      }
      return returned;
    },
  },
} satisfies { readonly exileAndReturnSelfTransformed: EffectExecution<'exileAndReturnSelfTransformed'> };
