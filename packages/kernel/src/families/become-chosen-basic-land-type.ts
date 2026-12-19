import { BASIC_LAND_TYPES } from '@mtg/dsl';
import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { withTurn } from '../turn';
import { tryObject } from '../zones';
import type { ResolutionPause } from './pause';

/** Rows for `EFFECT_EXECUTION`. */
export const becomeChosenBasicLandTypeExecution = {
  becomeChosenBasicLandTypeUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'becomeChosenBasicLandTypeUntilEndOfTurn must be applied through the interruptible resolution runner',
      );
    },
  },
} satisfies {
  readonly becomeChosenBasicLandTypeUntilEndOfTurn: EffectExecution<'becomeChosenBasicLandTypeUntilEndOfTurn'>;
};

/** The stop `applyResolutionEffects` makes at this effect, for `familyResolutionPauses`. */
export const becomeChosenBasicLandTypePause = {
  becomeChosenBasicLandTypeUntilEndOfTurn: ({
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
    if (tryObject(current.state, step.target.oid)?.zone !== 'battlefield') return 'continue';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'basicLandType',
        awaitingPlayer: controller,
      }),
      pendingBasicLandTypeChoice: {
        player: controller,
        oid: step.target.oid,
        landTypes: BASIC_LAND_TYPES,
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
} satisfies { readonly becomeChosenBasicLandTypeUntilEndOfTurn: ResolutionPause };
