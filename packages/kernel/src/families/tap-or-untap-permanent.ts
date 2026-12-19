import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { withTurn } from '../turn';
import type { ResolutionPause } from './pause';

/** Rows for `EFFECT_EXECUTION`. */
export const tapOrUntapPermanentExecution = {
  tapOrUntapPermanent: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('tapOrUntapPermanent must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly tapOrUntapPermanent: EffectExecution<'tapOrUntapPermanent'> };

/** The stop `applyResolutionEffects` makes at this effect, for `familyResolutionPauses`. */
export const tapOrUntapPermanentPause = {
  tapOrUntapPermanent: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    if (step.target?.kind !== 'permanent') return 'continue';
    return withState(current, {
      ...withTurn(current.state, { priority: null, awaiting: 'tapOrUntap', awaitingPlayer: controller }),
      pendingTapOrUntap: {
        oid: step.target.oid,
        sourceOid,
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
        ...(sourceCard === undefined ? {} : { sourceCard }),
      },
    });
  },
} satisfies { readonly tapOrUntapPermanent: ResolutionPause };
