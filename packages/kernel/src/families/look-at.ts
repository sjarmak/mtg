import type { EffectExecution } from '../effects';
import { emit } from '../trace';

export const lookAtExecution = {
  lookAt: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (effect.aspect === 'hand') {
        if (ctx.target?.kind !== 'player') return ctx.trace;
        return emit(ctx.trace, {
          type: 'lookedAt',
          player: ctx.controller,
          aspect: 'hand',
          target: ctx.target.player,
        });
      }
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      return emit(ctx.trace, {
        type: 'lookedAt',
        player: ctx.controller,
        aspect: 'faceDownPermanent',
        target: ctx.target.oid,
      });
    },
  },
} satisfies { readonly lookAt: EffectExecution<'lookAt'> };
