import type { EffectExecution } from '../effects';
import { shuffleGraveyardIntoLibrary } from '../zones';

/** CR 701.22: target player shuffles their graveyard into their library (Cranial Archive). */
export const shuffleTargetGraveyardExecution = {
  shuffleTargetGraveyardIntoLibrary: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      return shuffleGraveyardIntoLibrary(ctx.trace, ctx.target.player, null);
    },
  },
} satisfies {
  readonly shuffleTargetGraveyardIntoLibrary: EffectExecution<'shuffleTargetGraveyardIntoLibrary'>;
};
