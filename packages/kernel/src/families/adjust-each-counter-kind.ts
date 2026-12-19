import { COUNTER_KINDS } from '@mtg/dsl';
import { counterCount } from '../continuous';
import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { withTurn } from '../turn';
import { tryObject } from '../zones';
import type { ResolutionPause } from './pause';

/** Rows for `EFFECT_EXECUTION`. */
export const adjustEachCounterKindExecution = {
  adjustEachCounterKind: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('adjustEachCounterKind must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly adjustEachCounterKind: EffectExecution<'adjustEachCounterKind'> };

/** Pause once per counter kind present on the resolving target permanent, or continue if none. */
export const adjustEachCounterKindPause = {
  adjustEachCounterKind: ({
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
    const target = tryObject(current.state, step.target.oid);
    if (target?.zone !== 'battlefield') return 'continue';
    const remainingKinds = COUNTER_KINDS.filter((kind) => counterCount(target.counters, kind) > 0);
    if (remainingKinds.length === 0) return 'continue';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'adjustCounterKind',
        awaitingPlayer: controller,
      }),
      pendingCounterKindAdjustment: {
        oid: step.target.oid,
        targetIncarnation: target.incarnation ?? 0,
        remainingKinds,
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
} satisfies { readonly adjustEachCounterKind: ResolutionPause };
