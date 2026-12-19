import type { EffectExecution } from '../effects';
import { planPayment } from '../mana';
import { withState } from '../trace';
import { withTurn } from '../turn';
import type { ResolutionPause } from './pause';

const MAX_REVEAL_X = 20;

export const payXRevealMatchingExecution = {
  payXRevealMatchingToHand: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('payXRevealMatchingToHand must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly payXRevealMatchingToHand: EffectExecution<'payXRevealMatchingToHand'> };

export const payXRevealMatchingPause = {
  payXRevealMatchingToHand: ({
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
    const effect = step.effect;
    if (effect.kind !== 'payXRevealMatchingToHand') return 'continue';
    const limit = Math.min(current.state.players[controller].library.length, MAX_REVEAL_X);
    let maxX = 0;
    for (let candidate = 1; candidate <= limit; candidate += 1) {
      const plan = planPayment(current.state, controller, {
        generic: candidate,
        W: 0,
        U: 0,
        B: 0,
        R: 0,
        G: 0,
        hasX: false,
      });
      if (plan === null) break;
      maxX = candidate;
    }
    if (maxX === 0) return 'continue';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'payXReveal',
        awaitingPlayer: controller,
      }),
      pendingPayXReveal: {
        maxX,
        subtypes: effect.subtypes,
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
} satisfies { readonly payXRevealMatchingToHand: ResolutionPause };
