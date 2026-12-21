import type { EffectExecution } from '../effects';
import { hasCardType } from '../layers';
import { pauseChooseFromRevealedZone, uninterruptibleResolutionError } from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

/** CR 608.2d: choose up to one creature and destroy the rest (Duneblast). */
export const chooseUpToOneDestroyRestExecution = {
  chooseUpToOneCreatureDestroyRest: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('chooseUpToOneCreatureDestroyRest'),
  },
} satisfies {
  readonly chooseUpToOneCreatureDestroyRest: EffectExecution<'chooseUpToOneCreatureDestroyRest'>;
};

export const chooseUpToOneDestroyRestPause = {
  chooseUpToOneCreatureDestroyRest: (ctx) => {
    const creatures = ctx.current.state.battlefield.filter((oid) =>
      hasCardType(ctx.current.state, oid, 'creature'),
    );
    return pauseChooseFromRevealedZone(ctx, ctx.current, {
      player: ctx.controller,
      prompt: 'Choose up to one creature to spare (the rest are destroyed)',
      action: 'keepOneDestroyRest',
      prefix: 'keep',
      candidates: creatures,
      optional: true,
    });
  },
} satisfies { readonly chooseUpToOneCreatureDestroyRest: ResolutionPause };
