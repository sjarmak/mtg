import { playersInSweep } from '../player-sweep';
import { exileHandsAndGraveyards } from '../zones';
import type { EffectExecution } from '../effects';

export const exileHandsAndGraveyardsExecution = {
  exileHandsAndGraveyards: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      exileHandsAndGraveyards(
        ctx.trace,
        playersInSweep(
          ctx.trace.state,
          effect.opponentsOnly === true ? 'eachOpponent' : 'eachPlayer',
          ctx.controller,
        ),
      ),
  },
} satisfies { readonly exileHandsAndGraveyards: EffectExecution<'exileHandsAndGraveyards'> };
